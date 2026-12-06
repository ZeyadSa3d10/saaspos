using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Money;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Services;

public sealed record OrderLineReq(Guid MenuItemId, decimal Quantity, string? Notes = null);

public sealed record CreateOrderReq(
    Guid BranchId,
    OrderSource Source,
    OrderType Type,
    List<OrderLineReq> Lines,
    Guid? TableId = null,
    Guid? CustomerId = null,
    string? CustomerName = null,
    string? Phone = null,
    string? Address = null,
    Guid? DeliveryZoneId = null,
    DiscountKind DiscountKind = DiscountKind.None,
    decimal DiscountValue = 0m,
    string? DiscountReason = null,
    string? SupervisorPin = null,
    string? Notes = null,
    List<AddPaymentReq>? Payments = null,
    Guid? PosStationId = null,
    string? CouponCode = null);

public sealed record AddPaymentReq(PaymentMethod Method, decimal Amount, string? Reference = null);
public sealed record AddOrderLinesReq(List<OrderLineReq> Lines);
public sealed record RefundReq(List<RefundItemReq> Lines, string Reason, PaymentMethod Method = PaymentMethod.Cash, bool Restock = false, string? SupervisorPin = null);
public sealed record RefundItemReq(Guid OrderLineId, decimal Quantity);

public sealed class OrderService(AppDbContext db, ICurrentContext current, ITenantStateService tenantStates)
{
    public async Task<Order> CreateOrderAsync(Tenant tenant, CreateOrderReq req, CancellationToken ct)
    {
        if (req.Lines is null || req.Lines.Count == 0)
            throw AppException.BadRequest("empty_order", "Order must contain at least one item.");

        var state = await tenantStates.GetAsync(tenant.Id, ct)
            ?? throw AppException.PaymentRequired();
        if (!state.CanOperate) throw AppException.PaymentRequired();

        // Feature gates by order source
        if (req.Source == OrderSource.Captain) state.Entitlements.Require(Features.Captain);
        if (req.Source == OrderSource.QrMenu) state.Entitlements.Require(Features.QrMenu);
        if (req.Source == OrderSource.OnlineWeb) state.Entitlements.Require(Features.OnlineStore);
        if (req.Type == OrderType.Delivery && req.Source == OrderSource.OnlineWeb) state.Entitlements.Require(Features.Delivery);

        var branch = await db.Branches.FirstOrDefaultAsync(b => b.Id == req.BranchId && b.IsActive, ct)
            ?? throw AppException.NotFound("Branch");

        if (req.Type == OrderType.DineIn && req.TableId is { } tid)
        {
            var tableOk = await db.Tables.AnyAsync(t => t.Id == tid && t.BranchId == branch.Id && t.IsActive, ct);
            if (!tableOk) throw AppException.NotFound("Table");
        }

        // Load menu items
        var itemIds = req.Lines.Select(l => l.MenuItemId).Distinct().ToList();
        var menuItems = await db.MenuItems.AsNoTracking()
            .Where(m => itemIds.Contains(m.Id) && m.IsActive && m.IsAvailable)
            .ToDictionaryAsync(m => m.Id, ct);

        if (menuItems.Count != itemIds.Count)
            throw AppException.BadRequest("item_unavailable", "One or more selected menu items are unavailable.");

        // Combine duplicate menu items if same item+notes or give unique line ids
        var lineEntities = new List<OrderLine>();
        var calcInputs = new List<OrderLineInput>();
        for (int i = 0; i < req.Lines.Count; i++)
        {
            var rl = req.Lines[i];
            var mi = menuItems[rl.MenuItemId];
            var id = Guid.CreateVersion7();
            calcInputs.Add(new OrderLineInput(id.ToString("N"), mi.Price, rl.Quantity));
            lineEntities.Add(new OrderLine
            {
                Id = id,
                TenantId = tenant.Id,
                MenuItemId = mi.Id,
                Name = mi.Name,
                Station = mi.Station,
                UnitPrice = mi.Price,
                Quantity = rl.Quantity,
                Notes = rl.Notes?.Trim()
            });
        }

        // Delivery fee & min order
        decimal deliveryFee = 0m;
        if (req.Type == OrderType.Delivery && req.DeliveryZoneId is { } dzId)
        {
            var zone = await db.DeliveryZones.AsNoTracking().FirstOrDefaultAsync(z => z.Id == dzId && z.IsActive, ct)
                ?? throw AppException.NotFound("Delivery zone");
            deliveryFee = zone.Fee;
            var rawSub = calcInputs.Sum(c => MoneyMath.Round(c.UnitPrice * c.Quantity));
            if (zone.MinOrder > 0 && rawSub < zone.MinOrder)
                throw AppException.BadRequest("below_min_order", $"Minimum order for {zone.Name} is {zone.MinOrder:0.00}.", new { minOrder = zone.MinOrder });
        }

        // Discount / Coupon authorization
        var effectiveDiscKind = req.DiscountKind;
        var effectiveDiscValue = req.DiscountValue;
        string? appliedCouponCode = null;
        Coupon? appliedCoupon = null;

        if (!string.IsNullOrWhiteSpace(req.CouponCode))
        {
            var code = req.CouponCode.Trim().ToUpperInvariant();
            appliedCoupon = await db.Coupons.FirstOrDefaultAsync(c => c.Code == code && c.IsActive, ct)
                ?? throw AppException.BadRequest("invalid_coupon", "Coupon code is invalid or inactive.");
            if (appliedCoupon.ExpiryUtc is { } exp && exp < DateTime.UtcNow)
                throw AppException.BadRequest("coupon_expired", "Coupon has expired.");
            if (appliedCoupon.MaxUses is { } maxU && appliedCoupon.UsedCount >= maxU)
                throw AppException.BadRequest("coupon_exhausted", "Coupon usage limit reached.");

            var rawSub = calcInputs.Sum(c => MoneyMath.Round(c.UnitPrice * c.Quantity));
            if (appliedCoupon.MinOrderValue is { } minV && rawSub < minV)
                throw AppException.BadRequest("below_coupon_min", $"Minimum order for coupon is {minV:0.00}.");

            appliedCouponCode = appliedCoupon.Code;
            if (appliedCoupon.DiscountKind == DiscountKind.Percent)
            {
                decimal pctAmt = MoneyMath.Round(rawSub * appliedCoupon.DiscountValue / 100m);
                if (appliedCoupon.MaxDiscountAmount is { } cap && pctAmt > cap)
                {
                    effectiveDiscKind = DiscountKind.Fixed;
                    effectiveDiscValue = cap;
                }
                else
                {
                    effectiveDiscKind = DiscountKind.Percent;
                    effectiveDiscValue = appliedCoupon.DiscountValue;
                }
            }
            else
            {
                effectiveDiscKind = DiscountKind.Fixed;
                effectiveDiscValue = appliedCoupon.DiscountValue;
            }
        }

        Guid? discountApprover = null;
        if (appliedCoupon is null && effectiveDiscKind != DiscountKind.None && effectiveDiscValue > 0)
        {
            if (req.Source is OrderSource.QrMenu or OrderSource.OnlineWeb)
                throw AppException.Forbidden("discount_not_allowed", "Public orders cannot specify discounts.");

            bool needsSupervisor = !current.Has(Permission.OrdersDiscount) ||
                (effectiveDiscKind == DiscountKind.Percent && effectiveDiscValue > tenant.MaxDiscountPercentWithoutSupervisor);

            if (needsSupervisor)
            {
                discountApprover = await SupervisorVerifier.AuthorizeSensitiveAsync(
                    db, current, Permission.OrdersDiscount, req.SupervisorPin, req.DiscountReason ?? "Discount", true, ct);
                if (discountApprover is null && string.IsNullOrWhiteSpace(req.DiscountReason))
                    throw AppException.BadRequest("reason_required", "A reason is required for large discounts.");
            }
        }

        decimal effectiveService = tenant.PricesIncludeTax ? 0m : (branch.ServicePercent ?? tenant.ServicePercent);
        decimal effectiveTax = branch.TaxPercent ?? tenant.TaxPercent;

        var pricing = new PricingRules(
            effectiveService,
            effectiveTax,
            tenant.TaxOnService,
            tenant.PricesIncludeTax);

        var discountInput = new DiscountInput(effectiveDiscKind, effectiveDiscValue);
        var totals = OrderCalculator.Calculate(calcInputs, pricing, discountInput, deliveryFee);

        for (int i = 0; i < lineEntities.Count; i++)
        {
            var la = totals.Lines[i];
            lineEntities[i].Gross = la.Gross;
            lineEntities[i].DiscountShare = la.DiscountShare;
            lineEntities[i].ServiceShare = la.ServiceShare;
            lineEntities[i].TaxShare = la.TaxShare;
            lineEntities[i].Value = la.Value;
        }

        // Resolve or link customer by phone if provided
        Guid? customerId = req.CustomerId;
        if (customerId is null && !string.IsNullOrWhiteSpace(req.Phone))
        {
            var cleanPhone = req.Phone.Trim();
            var existingCust = await db.Customers.FirstOrDefaultAsync(c => c.Phone == cleanPhone, ct);
            if (existingCust is not null) customerId = existingCust.Id;
            else if (!string.IsNullOrWhiteSpace(req.CustomerName))
            {
                var nc = new Customer { TenantId = tenant.Id, Name = req.CustomerName.Trim(), Phone = cleanPhone, Address = req.Address?.Trim() };
                db.Customers.Add(nc);
                customerId = nc.Id;
            }
        }

        var initialStatus = OrderStateMachine.InitialStatus(req.Source);
        if (initialStatus == OrderStatus.PendingApproval && tenant.AutoApproveOnlineOrders)
            initialStatus = OrderStatus.Confirmed;

        // Allocate sequential order number inside transaction
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var dayKey = DateTime.UtcNow.AddHours(2).ToString("yyyyMMdd");
        var counter = await db.OrderCounters.FirstOrDefaultAsync(c => c.BranchId == branch.Id && c.DayKey == dayKey, ct);
        if (counter is null)
        {
            counter = new OrderCounter { TenantId = tenant.Id, BranchId = branch.Id, DayKey = dayKey, Last = 1 };
            db.OrderCounters.Add(counter);
        }
        else counter.Last++;

        var orderNumber = $"{branch.Code}-{dayKey[^4..]}-{counter.Last:0000}";
        var trackingCode = Convert.ToHexString(RandomNumberGenerator.GetBytes(5));

        var order = new Order
        {
            TenantId = tenant.Id,
            BranchId = branch.Id,
            PosStationId = req.PosStationId,
            Number = orderNumber,
            CouponCode = appliedCouponCode,
            TrackingCode = trackingCode,
            Source = req.Source,
            Type = req.Type,
            Status = initialStatus,
            PaymentStatus = PaymentStatus.Unpaid,
            TableId = req.TableId,
            CustomerId = customerId,
            CustomerName = req.CustomerName?.Trim(),
            Phone = req.Phone?.Trim(),
            Address = req.Address?.Trim(),
            DeliveryZoneId = req.DeliveryZoneId,
            Notes = req.Notes?.Trim(),
            ServicePercent = pricing.ServicePercent,
            TaxPercent = pricing.TaxPercent,
            TaxOnService = pricing.TaxOnService,
            PricesIncludeTax = pricing.PricesIncludeTax,
            DiscountKind = effectiveDiscKind,
            DiscountValue = effectiveDiscValue,
            DiscountReason = appliedCouponCode is not null ? $"Coupon: {appliedCouponCode}" : req.DiscountReason?.Trim(),
            DiscountApprovedBy = discountApprover,
            Subtotal = totals.Subtotal,
            Discount = totals.Discount,
            Service = totals.Service,
            Tax = totals.Tax,
            DeliveryFee = totals.Delivery,
            Total = totals.Total,
            CreatedByUserId = current.UserId,
            ApprovedByUserId = initialStatus == OrderStatus.Confirmed ? current.UserId : null,
            ApprovedUtc = initialStatus == OrderStatus.Confirmed ? DateTime.UtcNow : null,
            Lines = lineEntities
        };

        if (appliedCoupon is not null) appliedCoupon.UsedCount++;
        db.Orders.Add(order);

        if (req.Payments is { Count: > 0 })
        {
            await ApplyPaymentsInternalAsync(order, req.Payments, req.Source is OrderSource.QrMenu or OrderSource.OnlineWeb, ct);
        }

        // POS Cashier & Captain orders with prep items go straight to the kitchen without manual approval in OrdersPage
        if (initialStatus == OrderStatus.Confirmed)
        {
            await DeductStockIfNeededAsync(order, ct);
            if (req.Source is OrderSource.Cashier or OrderSource.Captain &&
                lineEntities.Any(l => !string.Equals(l.Station, "none", StringComparison.OrdinalIgnoreCase)))
            {
                order.Status = OrderStatus.InKitchen;
                order.SentToKitchenUtc = DateTime.UtcNow;
            }
        }

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return order;
    }

    public async Task<Order> AddPaymentsAsync(Guid orderId, List<AddPaymentReq> payments, bool publicSubmission, CancellationToken ct)
    {
        var order = await db.Orders.Include(o => o.Lines).Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId, ct) ?? throw AppException.NotFound("Order");

        if (order.Status is OrderStatus.Cancelled or OrderStatus.Rejected)
            throw AppException.BadRequest("order_closed", "Cannot pay a cancelled or rejected order.");

        await ApplyPaymentsInternalAsync(order, payments, publicSubmission, ct);
        await AwardLoyaltyIfPaidAsync(order, ct);
        await db.SaveChangesAsync(ct);
        return order;
    }

    public async Task<Order> AddLinesAsync(Guid orderId, List<OrderLineReq> newLines, CancellationToken ct)
    {
        if (newLines is null || newLines.Count == 0)
            throw AppException.BadRequest("empty_lines", "At least one item is required.");

        var order = await db.Orders.Include(o => o.Lines).Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId, ct) ?? throw AppException.NotFound("Order");

        if (order.Status is OrderStatus.Completed or OrderStatus.Cancelled or OrderStatus.Rejected)
            throw AppException.BadRequest("order_closed", "Cannot modify a closed order.");

        var itemIds = newLines.Select(l => l.MenuItemId).Distinct().ToList();
        var menuItems = await db.MenuItems.AsNoTracking()
            .Where(m => itemIds.Contains(m.Id) && m.IsActive && m.IsAvailable)
            .ToDictionaryAsync(m => m.Id, ct);

        var addedEntities = new List<OrderLine>();
        foreach (var l in newLines)
        {
            if (l.Quantity <= 0) throw AppException.BadRequest("invalid_qty", "Quantity must be positive.");
            if (!menuItems.TryGetValue(l.MenuItemId, out var mi))
                throw AppException.BadRequest("item_unavailable", "One or more menu items are unavailable.");

            var ol = new OrderLine
            {
                Id = Guid.CreateVersion7(),
                TenantId = order.TenantId,
                OrderId = order.Id,
                MenuItemId = mi.Id,
                Name = mi.Name,
                Station = mi.Station,
                UnitPrice = mi.Price,
                Quantity = l.Quantity,
                Notes = l.Notes?.Trim()
            };
            db.OrderLines.Add(ol);
            if (!order.Lines.Contains(ol)) order.Lines.Add(ol);
            addedEntities.Add(ol);
        }

        var activeLines = order.Lines.Where(x => !x.IsVoided).ToList();
        var calcInputs = activeLines.Select(x => new OrderLineInput(x.Id.ToString("N"), x.UnitPrice, x.Quantity)).ToList();
        var pricing = new PricingRules(order.ServicePercent, order.TaxPercent, order.TaxOnService, order.PricesIncludeTax);
        var totals = OrderCalculator.Calculate(calcInputs, pricing, new DiscountInput(order.DiscountKind, order.DiscountValue), order.DeliveryFee);

        for (int i = 0; i < activeLines.Count; i++)
        {
            var la = totals.Lines[i];
            activeLines[i].Gross = la.Gross;
            activeLines[i].DiscountShare = la.DiscountShare;
            activeLines[i].ServiceShare = la.ServiceShare;
            activeLines[i].TaxShare = la.TaxShare;
            activeLines[i].Value = la.Value;
        }

        order.Subtotal = totals.Subtotal;
        order.Discount = totals.Discount;
        order.Service = totals.Service;
        order.Tax = totals.Tax;
        order.Total = totals.Total;
        order.PaymentStatus = order.PaidAmount >= order.Total ? PaymentStatus.Paid : PaymentStatus.Unpaid;

        if (newLines.Any(nl => menuItems.TryGetValue(nl.MenuItemId, out var mi) && !string.Equals(mi.Station, "none", StringComparison.OrdinalIgnoreCase)))
        {
            order.Status = OrderStatus.InKitchen;
            order.SentToKitchenUtc ??= DateTime.UtcNow;
        }

        if (order.StockDeducted && addedEntities.Count > 0)
        {
            var addedMenuIds = addedEntities.Select(l => l.MenuItemId).Distinct().ToList();
            var recipes = await db.RecipeLines.AsNoTracking().Where(r => addedMenuIds.Contains(r.MenuItemId)).ToListAsync(ct);
            if (recipes.Count > 0)
            {
                var stockIds = recipes.Select(r => r.StockItemId).Distinct().ToList();
                var stocks = await db.StockItems.Where(s => stockIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);
                foreach (var line in addedEntities)
                {
                    foreach (var rec in recipes.Where(r => r.MenuItemId == line.MenuItemId))
                    {
                        if (!stocks.TryGetValue(rec.StockItemId, out var st)) continue;
                        decimal delta = -Math.Round(rec.Quantity * line.Quantity, 3);
                        st.Quantity += delta;
                        db.StockMovements.Add(new StockMovement
                        {
                            TenantId = order.TenantId,
                            StockItemId = st.Id,
                            BranchId = order.BranchId,
                            Delta = delta,
                            Reason = StockReason.Sale,
                            OrderId = order.Id,
                            UserId = current.UserId,
                            Note = $"Added line on {order.Number}: {line.Name}"
                        });
                    }
                }
            }
        }

        await db.SaveChangesAsync(ct);
        return order;
    }

    private async Task ApplyPaymentsInternalAsync(Order order, List<AddPaymentReq> reqs, bool publicSubmission, CancellationToken ct)
    {
        if (reqs.Count == 0) return;

        decimal remainingBefore = Math.Max(0m, order.Total - order.PaidAmount);
        var openShift = current.UserId is { } uid
            ? await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.UserId == uid && s.Status == ShiftStatus.Open, ct)
            : null;

        // Public submissions or manual transfers (VodafoneCash/InstaPay submitted without immediate verify) enter AwaitingVerification
        bool hasManualPending = reqs.Any(r => r.Method is PaymentMethod.VodafoneCash or PaymentMethod.InstaPay &&
            (publicSubmission || !current.Has(Permission.PaymentsVerify)));

        if (publicSubmission)
        {
            // Public users can submit at most one transfer awaiting verification (cannot mark Cash as Paid themselves!)
            foreach (var r in reqs)
            {
                if (r.Method is PaymentMethod.VodafoneCash or PaymentMethod.InstaPay)
                {
                    if (string.IsNullOrWhiteSpace(r.Reference))
                        throw AppException.BadRequest("reference_required", "Transaction reference is required for wallet transfers.");
                    var rec = new Payment
                    {
                        TenantId = order.TenantId,
                        OrderId = order.Id,
                        Method = r.Method,
                        Amount = Math.Min(r.Amount, remainingBefore),
                        Reference = r.Reference.Trim(),
                        Status = PaymentRecordStatus.Pending,
                        CreatedByUserId = current.UserId
                    };
                    db.Payments.Add(rec);
                    if (!order.Payments.Contains(rec)) order.Payments.Add(rec);
                    order.PaymentStatus = PaymentStatus.AwaitingVerification;
                }
            }
            return;
        }

        // Staff payment via PaymentAllocator (enforces non-cash <= remaining, change from cash only)
        var alloc = PaymentAllocator.Allocate(remainingBefore, reqs.Select(r => new PaymentInput(r.Method, r.Amount)).ToList());
        decimal cashChange = alloc.Change;

        foreach (var p in alloc.Payments)
        {
            var rawReq = reqs.FirstOrDefault(r => r.Method == p.Method);
            bool isManualTransfer = p.Method is PaymentMethod.VodafoneCash or PaymentMethod.InstaPay;
            bool verifyNow = !isManualTransfer || (current.Has(Permission.PaymentsVerify) && !string.IsNullOrWhiteSpace(rawReq?.Reference));

            if (isManualTransfer && string.IsNullOrWhiteSpace(rawReq?.Reference))
                throw AppException.BadRequest("reference_required", "Transfer reference is required for Vodafone Cash / InstaPay.");

            var rec = new Payment
            {
                TenantId = order.TenantId,
                OrderId = order.Id,
                Method = p.Method,
                Amount = p.Amount,
                Reference = rawReq?.Reference?.Trim(),
                Status = verifyNow ? PaymentRecordStatus.Verified : PaymentRecordStatus.Pending,
                ShiftId = openShift?.Id,
                CreatedByUserId = current.UserId,
                VerifiedByUserId = verifyNow ? current.UserId : null,
                VerifiedUtc = verifyNow ? DateTime.UtcNow : null,
                ChangeGiven = p.Method == PaymentMethod.Cash ? cashChange : 0m
            };
            db.Payments.Add(rec);
            if (!order.Payments.Contains(rec)) order.Payments.Add(rec);
            if (verifyNow) order.PaidAmount += p.Amount;
        }

        if (order.PaidAmount >= order.Total)
            order.PaymentStatus = PaymentStatus.Paid;
        else if (order.Payments.Any(x => x.Status == PaymentRecordStatus.Pending) || hasManualPending)
            order.PaymentStatus = PaymentStatus.AwaitingVerification;
    }

    public async Task<Order> VerifyManualPaymentAsync(Guid orderId, Guid paymentId, bool approve, string? reason, CancellationToken ct)
    {
        if (!current.Has(Permission.PaymentsVerify))
            throw AppException.Forbidden("missing_permission", "payments.verify is required.");

        var order = await db.Orders.Include(o => o.Payments).Include(o => o.Lines)
            .FirstOrDefaultAsync(o => o.Id == orderId, ct) ?? throw AppException.NotFound("Order");
        var payment = order.Payments.FirstOrDefault(p => p.Id == paymentId) ?? throw AppException.NotFound("Payment");

        if (payment.Status != PaymentRecordStatus.Pending)
            throw AppException.BadRequest("already_processed", "Payment has already been verified or rejected.");

        if (approve)
        {
            if (!OrderStateMachine.CanVerifyManualPayment(order.PaymentStatus, current.Has(Permission.PaymentsVerify), payment.Reference))
                throw AppException.BadRequest("cannot_verify", "Cannot verify manual payment without a valid reference.");

            payment.Status = PaymentRecordStatus.Verified;
            payment.VerifiedByUserId = current.UserId;
            payment.VerifiedUtc = DateTime.UtcNow;
            order.PaidAmount += payment.Amount;
            order.PaymentStatus = order.PaidAmount >= order.Total ? PaymentStatus.Paid : PaymentStatus.Unpaid;
            db.Audit("VerifyPayment", "Payment", payment.Id.ToString(), reason, $"{{\"orderId\":\"{order.Id}\",\"amount\":{payment.Amount},\"ref\":\"{payment.Reference}\"}}");
            await AwardLoyaltyIfPaidAsync(order, ct);
        }
        else
        {
            if (string.IsNullOrWhiteSpace(reason))
                throw AppException.BadRequest("reason_required", "A reason is required to reject a payment.");
            payment.Status = PaymentRecordStatus.Rejected;
            payment.VerifiedByUserId = current.UserId;
            payment.VerifiedUtc = DateTime.UtcNow;
            payment.RejectReason = reason.Trim();
            order.PaymentStatus = order.Payments.Any(p => p.Status == PaymentRecordStatus.Pending)
                ? PaymentStatus.AwaitingVerification
                : (order.PaidAmount >= order.Total ? PaymentStatus.Paid : PaymentStatus.PaymentRejected);
            db.Audit("RejectPayment", "Payment", payment.Id.ToString(), reason, $"{{\"orderId\":\"{order.Id}\"}}");
        }

        await db.SaveChangesAsync(ct);
        return order;
    }

    public async Task<Order> TransitionAsync(Guid orderId, OrderStatus target, string? reason = null, string? supervisorPin = null, Guid? driverId = null, CancellationToken ct = default)
    {
        var order = await db.Orders.Include(o => o.Lines).Include(o => o.Payments)
            .FirstOrDefaultAsync(o => o.Id == orderId, ct) ?? throw AppException.NotFound("Order");

        if (target is OrderStatus.Cancelled or OrderStatus.Rejected)
        {
            if (order.Status != OrderStatus.PendingApproval)
                await SupervisorVerifier.AuthorizeSensitiveAsync(db, current, Permission.OrdersVoid, supervisorPin, reason, true, ct);
            else if (string.IsNullOrWhiteSpace(reason))
                throw AppException.BadRequest("reason_required", "A reason is required.");
            order.CancelReason = reason?.Trim();
            db.AuditReason = reason?.Trim();
        }

        OrderStateMachine.EnsureTransition(order.Status, target);

        if (target == OrderStatus.Confirmed && order.Status == OrderStatus.PendingApproval)
        {
            if (!current.Has(Permission.OrdersApproveOnline))
                throw AppException.Forbidden("missing_permission", "orders.approve_online is required.");
            order.ApprovedByUserId = current.UserId;
            order.ApprovedUtc = DateTime.UtcNow;
        }
        if (target == OrderStatus.InKitchen) order.SentToKitchenUtc = DateTime.UtcNow;
        if (target == OrderStatus.Ready) order.ReadyUtc = DateTime.UtcNow;
        if (target == OrderStatus.OutForDelivery && driverId is { } did) order.DriverId = did;
        if (target == OrderStatus.Completed) order.CompletedUtc = DateTime.UtcNow;

        order.Status = target;

        if (target is OrderStatus.Confirmed or OrderStatus.InKitchen or OrderStatus.Completed)
            await DeductStockIfNeededAsync(order, ct);

        if (target is OrderStatus.Cancelled or OrderStatus.Rejected)
            await ReverseStockIfDeductedAsync(order, reason ?? "Order cancelled", ct);

        await AwardLoyaltyIfPaidAsync(order, ct);
        await db.SaveChangesAsync(ct);
        return order;
    }

    public async Task<Refund> RefundAsync(Guid orderId, RefundReq req, CancellationToken ct)
    {
        var approver = await SupervisorVerifier.AuthorizeSensitiveAsync(
            db, current, Permission.OrdersRefund, req.SupervisorPin, req.Reason, true, ct);

        var order = await db.Orders.Include(o => o.Lines).Include(o => o.Refunds).ThenInclude(r => r.Lines)
            .FirstOrDefaultAsync(o => o.Id == orderId, ct) ?? throw AppException.NotFound("Order");

        if (order.PaymentStatus is not (PaymentStatus.Paid or PaymentStatus.PartiallyRefunded))
            throw AppException.BadRequest("not_paid", "Only paid orders can be refunded.");

        var pricing = new PricingRules(order.ServicePercent, order.TaxPercent, order.TaxOnService, order.PricesIncludeTax);
        var lineInputs = order.Lines.Select(l => new OrderLineInput(l.Id.ToString("N"), l.UnitPrice, l.Quantity)).ToList();
        var totals = OrderCalculator.Calculate(lineInputs, pricing, new DiscountInput(order.DiscountKind, order.DiscountValue), order.DeliveryFee);

        var prior = order.Refunds.SelectMany(r => r.Lines)
            .Select(rl => new PriorRefund(rl.OrderLineId.ToString("N"), rl.Quantity, rl.Amount)).ToList();
        var requests = req.Lines.Select(l => new RefundLineRequest(l.OrderLineId.ToString("N"), l.Quantity)).ToList();

        var result = RefundCalculator.Calculate(totals, requests, prior);

        var openShift = current.UserId is { } uid
            ? await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.UserId == uid && s.Status == ShiftStatus.Open, ct)
            : null;

        var refund = new Refund
        {
            TenantId = order.TenantId,
            OrderId = order.Id,
            Amount = result.Amount,
            Reason = req.Reason.Trim(),
            ShiftId = openShift?.Id,
            UserId = current.UserId,
            ApprovedByUserId = approver,
            Method = req.Method,
            Lines = result.Lines.Select(rl => new RefundLine
            {
                TenantId = order.TenantId,
                OrderLineId = Guid.ParseExact(rl.LineId, "N"),
                Quantity = rl.Quantity,
                Amount = rl.Amount
            }).ToList()
        };

        foreach (var rl in refund.Lines)
        {
            var ol = order.Lines.First(l => l.Id == rl.OrderLineId);
            ol.RefundedQuantity += rl.Quantity;
            ol.RefundedAmount += rl.Amount;
        }

        order.RefundedAmount += refund.Amount;
        bool allRefunded = order.Lines.All(l => l.RefundedQuantity >= l.Quantity);
        order.PaymentStatus = allRefunded ? PaymentStatus.Refunded : PaymentStatus.PartiallyRefunded;

        db.Refunds.Add(refund);
        db.AuditReason = req.Reason.Trim();
        db.Audit("Refund", "Order", order.Id.ToString(), req.Reason.Trim(), $"{{\"amount\":{refund.Amount}}}");

        if (req.Restock && order.StockDeducted)
        {
            var lineMenuMap = order.Lines.ToDictionary(l => l.Id, l => l.MenuItemId);
            var menuIds = lineMenuMap.Values.Distinct().ToList();
            var recipes = await db.RecipeLines.Where(r => menuIds.Contains(r.MenuItemId)).ToListAsync(ct);
            var stockIds = recipes.Select(r => r.StockItemId).Distinct().ToList();
            var stockMap = await db.StockItems.Where(s => stockIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);
            foreach (var rl in refund.Lines)
            {
                var mid = lineMenuMap[rl.OrderLineId];
                foreach (var rec in recipes.Where(r => r.MenuItemId == mid))
                {
                    if (!stockMap.TryGetValue(rec.StockItemId, out var st)) continue;
                    decimal add = Math.Round(rec.Quantity * rl.Quantity, 3);
                    st.Quantity += add;
                    db.StockMovements.Add(new StockMovement
                    {
                        TenantId = order.TenantId, StockItemId = st.Id, BranchId = order.BranchId,
                        Delta = add, Reason = StockReason.Adjustment, OrderId = order.Id,
                        UserId = current.UserId, Note = $"Refund restock: {order.Number}"
                    });
                }
            }
        }

        await db.SaveChangesAsync(ct);
        return refund;
    }

    private async Task DeductStockIfNeededAsync(Order order, CancellationToken ct)
    {
        if (order.StockDeducted) return;
        var menuIds = order.Lines.Select(l => l.MenuItemId).Distinct().ToList();
        var recipes = await db.RecipeLines.AsNoTracking().Where(r => menuIds.Contains(r.MenuItemId)).ToListAsync(ct);
        if (recipes.Count == 0) { order.StockDeducted = true; return; }

        var stockIds = recipes.Select(r => r.StockItemId).Distinct().ToList();
        var stocks = await db.StockItems.Where(s => stockIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);

        foreach (var line in order.Lines.Where(l => !l.IsVoided))
        {
            foreach (var rec in recipes.Where(r => r.MenuItemId == line.MenuItemId))
            {
                if (!stocks.TryGetValue(rec.StockItemId, out var st)) continue;
                decimal delta = -Math.Round(rec.Quantity * line.Quantity, 3);
                st.Quantity += delta;
                db.StockMovements.Add(new StockMovement
                {
                    TenantId = order.TenantId,
                    StockItemId = st.Id,
                    BranchId = order.BranchId,
                    Delta = delta,
                    Reason = StockReason.Sale,
                    OrderId = order.Id,
                    UserId = current.UserId,
                    Note = $"Sale {order.Number}"
                });
            }
        }
        order.StockDeducted = true;
    }

    private async Task ReverseStockIfDeductedAsync(Order order, string reason, CancellationToken ct)
    {
        if (!order.StockDeducted) return;
        var prevMoves = await db.StockMovements.AsNoTracking()
            .Where(m => m.OrderId == order.Id && m.Reason == StockReason.Sale).ToListAsync(ct);
        if (prevMoves.Count == 0) { order.StockDeducted = false; return; }

        var stockIds = prevMoves.Select(m => m.StockItemId).Distinct().ToList();
        var stocks = await db.StockItems.Where(s => stockIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);

        foreach (var mv in prevMoves)
        {
            if (!stocks.TryGetValue(mv.StockItemId, out var st)) continue;
            decimal back = -mv.Delta;
            st.Quantity += back;
            db.StockMovements.Add(new StockMovement
            {
                TenantId = order.TenantId,
                StockItemId = st.Id,
                BranchId = order.BranchId,
                Delta = back,
                Reason = StockReason.Adjustment,
                OrderId = order.Id,
                UserId = current.UserId,
                Note = $"Void {order.Number}: {reason}"
            });
        }
        order.StockDeducted = false;
    }

    private async Task AwardLoyaltyIfPaidAsync(Order order, CancellationToken ct)
    {
        if (order.LoyaltyAwarded || order.CustomerId is not { } cid) return;
        if (order.PaymentStatus != PaymentStatus.Paid) return;

        var cust = await db.Customers.FirstOrDefaultAsync(c => c.Id == cid, ct);
        if (cust is null) return;

        int points = (int)Math.Floor(order.Total / 10m); // 1 point per 10 EGP
        cust.OrdersCount++;
        cust.TotalSpent += order.Total;
        if (points > 0)
        {
            cust.Points += points;
            db.LoyaltyTransactions.Add(new LoyaltyTransaction
            {
                TenantId = order.TenantId,
                CustomerId = cust.Id,
                Points = points,
                Reason = $"Order {order.Number}",
                OrderId = order.Id
            });
        }
        order.LoyaltyAwarded = true;
    }
}
