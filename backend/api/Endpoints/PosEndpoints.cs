using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Api.Services;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Endpoints;

public sealed record TransitionOrderReq(OrderStatus Status, string? Reason = null, string? SupervisorPin = null, Guid? DriverId = null);
public sealed record VerifyPaymentReq(bool Approve, string? Reason = null);

public static class PosEndpoints
{
    public static void MapPosEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api").RequireTenant();

        g.MapGet("/pos/bootstrap", async (AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var tid = current.TenantId!.Value;
            var tenant = await db.Tenants.AsNoTracking().FirstAsync(t => t.Id == tid, ct);
            var branches = await db.Branches.AsNoTracking().Where(b => b.IsActive).OrderBy(b => b.Name).ToListAsync(ct);
            var posStations = await db.PosStations.AsNoTracking().Where(s => s.IsActive).OrderBy(s => s.Name).ToListAsync(ct);
            var categories = await db.MenuCategories.AsNoTracking().Where(c => c.IsActive).OrderBy(c => c.SortOrder).ToListAsync(ct);
            var items = await db.MenuItems.AsNoTracking().Where(i => i.IsActive).OrderBy(i => i.Name).ToListAsync(ct);
            var tables = await db.Tables.AsNoTracking().Where(t => t.IsActive).OrderBy(t => t.Name).ToListAsync(ct);
            var zones = await db.DeliveryZones.AsNoTracking().Where(z => z.IsActive).OrderBy(z => z.Name).ToListAsync(ct);
            var drivers = await db.Drivers.AsNoTracking().Where(d => d.IsActive).OrderBy(d => d.Name).ToListAsync(ct);

            // Heal any legacy DineIn POS orders that were fully paid while Confirmed (before Confirmed->Completed was enabled)
            var stuckPaidOrders = await db.Orders
                .Where(o => o.TableId != null &&
                    (o.Source == OrderSource.Cashier || o.Source == OrderSource.Captain) &&
                    o.PaymentStatus == PaymentStatus.Paid &&
                    o.Status == OrderStatus.Confirmed)
                .ToListAsync(ct);
            if (stuckPaidOrders.Count > 0)
            {
                var now = DateTime.UtcNow;
                foreach (var so in stuckPaidOrders)
                {
                    so.Status = OrderStatus.Completed;
                    so.CompletedUtc ??= now;
                }
                await db.SaveChangesAsync(ct);
            }

            var activeTableOrders = await db.Orders.AsNoTracking()
                .Where(o => o.TableId != null && o.Status != OrderStatus.Completed && o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected)
                .Select(o => new { o.Id, o.TableId, o.BranchId, o.Number, o.Total, o.PaidAmount, o.Status, o.CreatedUtc })
                .ToListAsync(ct);

            var shift = current.UserId is { } uid
                ? await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.UserId == uid && s.Status == ShiftStatus.Open, ct)
                : null;

            decimal shiftExpenses = shift is null ? 0m
                : await db.ShiftExpenses.AsNoTracking().Where(e => e.ShiftId == shift.Id).SumAsync(e => e.Amount, ct);

            var userBranchIds = current.UserId is { } uid2
                ? await db.UserBranches.AsNoTracking().Where(ub => ub.UserId == uid2).Select(ub => ub.BranchId).ToListAsync(ct)
                : [];

            int pendingVouchersCount = await db.StockVouchers.AsNoTracking().CountAsync(v => v.Status == StockVoucherStatus.Pending, ct);

            return Results.Ok(new
            {
                pricing = new
                {
                    tenant.ServicePercent, tenant.TaxPercent, tenant.TaxOnService, tenant.PricesIncludeTax,
                    tenant.MaxDiscountPercentWithoutSupervisor
                },
                paymentAccounts = new { tenant.VodafoneCashNumber, tenant.InstaPayAddress, tenant.PaymentAccountName },
                branches, posStations, userBranchIds,
                categories, items, tables, zones, drivers,
                activeTableOrders,
                openShift = shift is null ? null : new
                {
                    shift.Id, shift.BranchId, shift.PosStationId, shift.UserId, shift.Status,
                    shift.OpenedUtc, shift.OpeningCash, expensesTotal = shiftExpenses
                },
                pendingVouchersCount
            });
        });

        g.MapGet("/orders", async (string? status, string? paymentStatus, string? source, bool? onlineOnly, bool? posOnly, string? type, string? paymentMethod, Guid? branchId, DateTime? from, DateTime? to, string? q, int? page, int? pageSize, AppDbContext db, CancellationToken ct) =>
        {
            int p = Math.Max(1, page ?? 1);
            int ps = Math.Clamp(pageSize ?? 30, 1, 200);

            var query = db.Orders.AsNoTracking().Include(o => o.Lines).Include(o => o.Payments).AsQueryable();
            if (branchId.HasValue) query = query.Where(o => o.BranchId == branchId.Value);
            if (onlineOnly == true) query = query.Where(o => o.Source == OrderSource.OnlineWeb || o.Source == OrderSource.QrMenu);
            if (posOnly == true) query = query.Where(o => o.Source == OrderSource.Cashier || o.Source == OrderSource.Captain);
            if (from.HasValue) query = query.Where(o => o.CreatedUtc >= from.Value.ToUniversalTime());
            if (to.HasValue) query = query.Where(o => o.CreatedUtc <= to.Value.ToUniversalTime());
            if (Enum.TryParse<OrderStatus>(status, true, out var st)) query = query.Where(o => o.Status == st);
            if (Enum.TryParse<PaymentStatus>(paymentStatus, true, out var pst)) query = query.Where(o => o.PaymentStatus == pst);
            if (Enum.TryParse<OrderSource>(source, true, out var src)) query = query.Where(o => o.Source == src);
            if (Enum.TryParse<OrderType>(type, true, out var ot)) query = query.Where(o => o.Type == ot);
            if (Enum.TryParse<PaymentMethod>(paymentMethod, true, out var pm))
                query = query.Where(o => o.Payments.Any(pay => pay.Method == pm && pay.Status == PaymentRecordStatus.Verified));
            if (!string.IsNullOrWhiteSpace(q))
                query = query.Where(o => o.Number.Contains(q) || (o.CustomerName != null && o.CustomerName.Contains(q)) || (o.Phone != null && o.Phone.Contains(q)));

            var filteredList = await query.Select(o => new { o.Status, o.Total, o.RefundedAmount }).ToListAsync(ct);
            int total = filteredList.Count;
            var activeList = filteredList.Where(o => o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected).ToList();
            decimal netTotal = activeList.Sum(o => Math.Max(0m, o.Total - o.RefundedAmount));
            decimal refundedTotal = filteredList.Sum(o => o.RefundedAmount);
            decimal avgTicket = activeList.Count > 0 ? Math.Round(netTotal / activeList.Count, 2) : 0m;

            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            var rawItems = await query.OrderByDescending(o => o.CreatedUtc).Skip((p - 1) * ps).Take(ps).ToListAsync(ct);
            var items = rawItems.Select(o => new
            {
                o.Id, o.BranchId, branchName = branches.GetValueOrDefault(o.BranchId, ""),
                o.PosStationId, o.Number, o.CouponCode, o.Source, o.Type, o.Status, o.PaymentStatus,
                o.TableId, o.CustomerId, o.CustomerName, o.Phone, o.Address,
                o.Subtotal, o.Discount, o.Service, o.Tax, o.DeliveryFee, o.Total,
                o.PaidAmount, o.RefundedAmount, o.CreatedUtc,
                o.Lines, o.Payments
            });

            return Results.Ok(new
            {
                total,
                page = p,
                pageSize = ps,
                summary = new { count = total, totalRevenue = netTotal, refundedTotal, avgTicket },
                items
            });
        });

        g.MapGet("/orders/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var order = await db.Orders.AsNoTracking()
                .Include(o => o.Lines)
                .Include(o => o.Payments)
                .Include(o => o.Refunds).ThenInclude(r => r.Lines)
                .FirstOrDefaultAsync(o => o.Id == id, ct) ?? throw AppException.NotFound("Order");
            return Results.Ok(order);
        });

        g.MapPost("/orders", async (CreateOrderReq req, AppDbContext db, ICurrentContext current, OrderService svc, CancellationToken ct) =>
        {
            var tid = current.TenantId!.Value;
            var tenant = await db.Tenants.FirstAsync(t => t.Id == tid, ct);
            if (req.Source is OrderSource.QrMenu or OrderSource.OnlineWeb)
                throw AppException.BadRequest("invalid_source", "Use the public endpoint for QR/online customer orders.");
            var order = await svc.CreateOrderAsync(tenant, req, ct);
            return Results.Created($"/api/orders/{order.Id}", order);
        }).RequirePermission(Permission.OrdersCreate);

        g.MapPost("/orders/{id:guid}/approve", async (Guid id, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.TransitionAsync(id, OrderStatus.Confirmed, ct: ct)))
            .RequirePermission(Permission.OrdersApproveOnline);

        g.MapPost("/orders/{id:guid}/reject", async (Guid id, TransitionOrderReq req, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.TransitionAsync(id, OrderStatus.Rejected, req.Reason, req.SupervisorPin, ct: ct)))
            .RequirePermission(Permission.OrdersApproveOnline);

        g.MapPost("/orders/{id:guid}/status", async (Guid id, TransitionOrderReq req, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.TransitionAsync(id, req.Status, req.Reason, req.SupervisorPin, req.DriverId, ct)));

        g.MapPost("/orders/{id:guid}/payments", async (Guid id, List<AddPaymentReq> payments, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.AddPaymentsAsync(id, payments, false, ct)))
            .RequirePermission(Permission.OrdersCreate);

        g.MapPost("/orders/{id:guid}/lines", async (Guid id, AddOrderLinesReq req, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.AddLinesAsync(id, req.Lines, ct)))
            .RequirePermission(Permission.OrdersCreate);

        g.MapPost("/orders/{id:guid}/payments/{paymentId:guid}/verify", async (Guid id, Guid paymentId, VerifyPaymentReq req, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.VerifyManualPaymentAsync(id, paymentId, req.Approve, req.Reason, ct)))
            .RequirePermission(Permission.PaymentsVerify);

        g.MapPost("/orders/{id:guid}/refund", async (Guid id, RefundReq req, OrderService svc, CancellationToken ct) =>
            Results.Ok(await svc.RefundAsync(id, req, ct)));

        // Kitchen Display System (KDS)
        g.MapGet("/kitchen/orders", async (string? station, Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.Orders.AsNoTracking().Include(o => o.Lines)
                .Where(o => o.Status == OrderStatus.Confirmed || o.Status == OrderStatus.InKitchen || o.Status == OrderStatus.Ready);
            if (branchId.HasValue) q = q.Where(o => o.BranchId == branchId.Value);
            var orders = await q.OrderBy(o => o.CreatedUtc).ToListAsync(ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);

            var filtered = orders.Select(o => new
            {
                o.Id, o.BranchId, branchName = branches.GetValueOrDefault(o.BranchId, ""),
                o.Number, o.Type, o.Source, o.Status, o.TableId, o.Notes, o.CreatedUtc, o.SentToKitchenUtc,
                lines = o.Lines.Where(l => !l.IsVoided && l.Station != "none" &&
                    (string.IsNullOrWhiteSpace(station) || l.Station.Equals(station, StringComparison.OrdinalIgnoreCase))).ToList()
            }).Where(o => o.lines.Count > 0).ToList();

            return Results.Ok(filtered);
        });

        g.MapPost("/orders/{id:guid}/lines/{lineId:guid}/ready", async (Guid id, Guid lineId, AppDbContext db, CancellationToken ct) =>
        {
            var order = await db.Orders.Include(o => o.Lines).FirstOrDefaultAsync(o => o.Id == id, ct)
                ?? throw AppException.NotFound("Order");
            var line = order.Lines.FirstOrDefault(l => l.Id == lineId) ?? throw AppException.NotFound("Order line");
            line.ReadyInKitchen = !line.ReadyInKitchen;

            if (order.Status == OrderStatus.Confirmed) { order.Status = OrderStatus.InKitchen; order.SentToKitchenUtc ??= DateTime.UtcNow; }
            if (order.Lines.Where(l => !l.IsVoided && l.Station != "none").All(l => l.ReadyInKitchen))
            {
                order.Status = OrderStatus.Ready;
                order.ReadyUtc = DateTime.UtcNow;
            }
            await db.SaveChangesAsync(ct);
            return Results.Ok(order);
        });

        // Captain table floor view
        g.MapGet("/captain/tables", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var tq = db.Tables.AsNoTracking().Where(t => t.IsActive);
            if (branchId.HasValue) tq = tq.Where(t => t.BranchId == branchId.Value);
            var tables = await tq.OrderBy(t => t.Name).ToListAsync(ct);

            var openOrders = await db.Orders.AsNoTracking().Include(o => o.Lines)
                .Where(o => o.TableId != null && o.Status != OrderStatus.Completed && o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected)
                .ToListAsync(ct);
            var byTable = openOrders.GroupBy(o => o.TableId!.Value).ToDictionary(gr => gr.Key, gr => gr.ToList());

            return Results.Ok(tables.Select(t =>
            {
                var ords = byTable.GetValueOrDefault(t.Id) ?? [];
                return new
                {
                    t.Id, t.BranchId, t.Name, t.Capacity, t.Section,
                    occupied = ords.Count > 0,
                    activeOrders = ords.Select(o => new { o.Id, o.Number, o.Status, o.PaymentStatus, o.Total, o.CreatedUtc, itemsCount = o.Lines.Count })
                };
            }));
        }).RequireFeature(Features.Captain);
    }
}
