using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Money;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;

namespace SaaSPos.Api.Endpoints;

public sealed record PosStationReq(
    Guid BranchId,
    string Name,
    string Code,
    string? CashierPrinterName = null,
    string? KitchenPrinterName = null,
    int ReceiptCopies = 1,
    int KitchenCopies = 1,
    bool IsActive = true);

public sealed record SupervisorPinReq(string Label, string Pin);
public sealed record VerifyPinReq(string Pin, string? Permission = null);

public sealed record CouponReq(
    string Code,
    DiscountKind DiscountKind,
    decimal DiscountValue,
    decimal? MinOrderValue = null,
    decimal? MaxDiscountAmount = null,
    DateTime? ExpiryUtc = null,
    int? MaxUses = null,
    string? Description = null,
    bool IsActive = true);

public sealed record SupplierReq(string Name, string? Phone, string? Email, string? Address, string? Notes, bool IsActive = true);
public sealed record SupplierTxReq(SupplierTransactionType Type, decimal Amount, string? Reference, string? Notes);

public sealed record StockVoucherReq(
    StockVoucherType Type,
    Guid? FromBranchId,
    Guid? ToBranchId,
    Guid? SupplierId,
    string? Notes,
    List<StockVoucherItemReq> Items);
public sealed record StockVoucherItemReq(Guid StockItemId, decimal Quantity, decimal UnitCost = 0m);

public sealed record MaintenanceReq(
    Guid BranchId,
    string CustomerName,
    string? CustomerPhone,
    string DeviceOrItem,
    string Description,
    decimal TotalCost,
    decimal DepositPaid = 0m,
    DateTime? ScheduledUtc = null);
public sealed record MaintenancePayReq(decimal Amount);
public sealed record MaintenanceStatusReq(MaintenanceStatus Status);

public sealed record CentralWalletReq(Guid BranchId, string Name, string Provider, string? AccountIdentifier, decimal InitialBalance = 0m);
public sealed record WalletTxReq(WalletTxType Type, decimal Amount, decimal Fee = 0m, string? Reference = null, string? Notes = null);

public static class MallFeaturesEndpoints
{
    public static void MapMallFeaturesEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api").RequireTenant();

        // ───────── POS Stations (نقاط البيع / أجهزة الكاشير) ─────────
        g.MapGet("/pos-stations", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.PosStations.AsNoTracking().AsQueryable();
            if (branchId.HasValue) q = q.Where(s => s.BranchId == branchId.Value);
            var stations = await q.OrderBy(s => s.Name).ToListAsync(ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            var openShifts = await db.Shifts.AsNoTracking()
                .Where(s => s.Status == ShiftStatus.Open && s.PosStationId != null)
                .ToListAsync(ct);
            var users = await db.Users.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName, ct);
            var shiftByStation = openShifts.ToDictionary(s => s.PosStationId!.Value);

            return Results.Ok(stations.Select(s =>
            {
                shiftByStation.TryGetValue(s.Id, out var sh);
                return new
                {
                    s.Id, s.BranchId, branchName = branches.GetValueOrDefault(s.BranchId, ""),
                    s.Name, s.Code, s.CashierPrinterName, s.KitchenPrinterName,
                    s.ReceiptCopies, s.KitchenCopies, s.IsActive,
                    activeShiftId = sh?.Id,
                    activeCashierName = sh is not null ? users.GetValueOrDefault(sh.UserId, "Cashier") : null
                };
            }));
        });

        g.MapPost("/pos-stations", async (PosStationReq req, AppDbContext db, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name) || string.IsNullOrWhiteSpace(req.Code))
                throw AppException.BadRequest("invalid_station", "Station name and code are required.");
            _ = await db.Branches.AsNoTracking().FirstOrDefaultAsync(b => b.Id == req.BranchId, ct)
                ?? throw AppException.NotFound("Branch");

            var s = new PosStation
            {
                BranchId = req.BranchId,
                Name = req.Name.Trim(),
                Code = req.Code.Trim().ToUpperInvariant(),
                CashierPrinterName = req.CashierPrinterName?.Trim(),
                KitchenPrinterName = req.KitchenPrinterName?.Trim(),
                ReceiptCopies = Math.Clamp(req.ReceiptCopies, 1, 5),
                KitchenCopies = Math.Clamp(req.KitchenCopies, 1, 5),
                IsActive = req.IsActive
            };
            db.PosStations.Add(s);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/pos-stations/{s.Id}", s);
        }).RequirePermission(Permission.SettingsManage);

        g.MapPut("/pos-stations/{id:guid}", async (Guid id, PosStationReq req, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.PosStations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("PosStation");
            s.BranchId = req.BranchId;
            s.Name = req.Name.Trim();
            s.Code = req.Code.Trim().ToUpperInvariant();
            s.CashierPrinterName = req.CashierPrinterName?.Trim();
            s.KitchenPrinterName = req.KitchenPrinterName?.Trim();
            s.ReceiptCopies = Math.Clamp(req.ReceiptCopies, 1, 5);
            s.KitchenCopies = Math.Clamp(req.KitchenCopies, 1, 5);
            s.IsActive = req.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(s);
        }).RequirePermission(Permission.SettingsManage);

        g.MapPatch("/pos-stations/{id:guid}/toggle", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.PosStations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("PosStation");
            s.IsActive = !s.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(s);
        }).RequirePermission(Permission.SettingsManage);

        g.MapDelete("/pos-stations/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.PosStations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("PosStation");
            s.IsDeleted = true;
            s.IsActive = false;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.SettingsManage);

        // ───────── Supervisor PINs (أرقام سرية للمشرفين) ─────────
        g.MapGet("/supervisor-pins", async (AppDbContext db, CancellationToken ct) =>
        {
            var pins = await db.SupervisorPins.AsNoTracking().OrderByDescending(p => p.CreatedUtc).ToListAsync(ct);
            return Results.Ok(pins.Select(p => new { p.Id, p.Label, p.IsActive, p.CreatedUtc }));
        }).RequirePermission(Permission.UsersManage);

        g.MapPost("/supervisor-pins", async (SupervisorPinReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Label))
                throw AppException.BadRequest("label_required", "Label is required.");
            if (!PinPolicy.IsAcceptable(req.Pin))
                throw AppException.BadRequest("weak_pin", "PIN must be 4-6 non-trivial digits.");

            var p = new SupervisorPin
            {
                Label = req.Label.Trim(),
                PinHash = SecretHasher.Hash(req.Pin.Trim()),
                CreatedByUserId = current.UserId,
                IsActive = true
            };
            db.SupervisorPins.Add(p);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/supervisor-pins/{p.Id}", new { p.Id, p.Label, p.IsActive, p.CreatedUtc });
        }).RequirePermission(Permission.UsersManage);

        g.MapPatch("/supervisor-pins/{id:guid}/toggle", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var p = await db.SupervisorPins.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("SupervisorPin");
            p.IsActive = !p.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { p.Id, p.Label, p.IsActive });
        }).RequirePermission(Permission.UsersManage);

        g.MapDelete("/supervisor-pins/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var p = await db.SupervisorPins.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("SupervisorPin");
            p.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.UsersManage);

        g.MapPost("/supervisor-pins/verify", async (VerifyPinReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var perm = string.IsNullOrWhiteSpace(req.Permission) ? Permission.OrdersDiscount : req.Permission;
            await SupervisorVerifier.AuthorizeSensitiveAsync(db, current, perm, req.Pin, "POS verification", true, ct);
            return Results.Ok(new { verified = true });
        });

        // ───────── Coupons (كوبونات الخصم) ─────────
        g.MapGet("/coupons", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Coupons.AsNoTracking().OrderByDescending(c => c.CreatedUtc).ToListAsync(ct)));

        g.MapGet("/coupons/validate", async (string code, decimal subtotal, AppDbContext db, CancellationToken ct) =>
        {
            var norm = code.Trim().ToUpperInvariant();
            var c = await db.Coupons.AsNoTracking().FirstOrDefaultAsync(x => x.Code == norm, ct);
            if (c is null || !c.IsActive)
                return Results.Ok(new { valid = false, error = "كود الخصم غير موجود أو معطل" });
            if (c.ExpiryUtc is { } exp && exp < DateTime.UtcNow)
                return Results.Ok(new { valid = false, error = "انتهت صلاحية هذا الكوبون" });
            if (c.MaxUses is { } maxU && c.UsedCount >= maxU)
                return Results.Ok(new { valid = false, error = "تم استنفاد الحد الأقصى لاستخدام الكوبون" });
            if (c.MinOrderValue is { } minV && subtotal < minV)
                return Results.Ok(new { valid = false, error = $"الحد الأدنى للطلب {minV:0.##} ج.م" });

            decimal discountAmount = c.DiscountKind == DiscountKind.Percent
                ? MoneyMath.Round(subtotal * c.DiscountValue / 100m)
                : Math.Min(subtotal, c.DiscountValue);
            if (c.DiscountKind == DiscountKind.Percent && c.MaxDiscountAmount is { } cap && discountAmount > cap)
                discountAmount = cap;

            return Results.Ok(new
            {
                valid = true,
                coupon = c,
                discountAmount
            });
        });

        g.MapPost("/coupons", async (CouponReq req, AppDbContext db, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Code) || req.DiscountValue <= 0)
                throw AppException.BadRequest("invalid_coupon", "Code and positive discount value are required.");
            if (req.DiscountKind == DiscountKind.Percent && req.DiscountValue > 100)
                throw AppException.BadRequest("invalid_percent", "Percentage cannot exceed 100%.");

            var c = new Coupon
            {
                Code = req.Code.Trim().ToUpperInvariant(),
                DiscountKind = req.DiscountKind,
                DiscountValue = req.DiscountValue,
                MinOrderValue = req.MinOrderValue,
                MaxDiscountAmount = req.MaxDiscountAmount,
                ExpiryUtc = req.ExpiryUtc?.ToUniversalTime(),
                MaxUses = req.MaxUses,
                Description = req.Description?.Trim(),
                IsActive = req.IsActive
            };
            db.Coupons.Add(c);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/coupons/{c.Id}", c);
        }).RequirePermission(Permission.MenuManage);

        g.MapPut("/coupons/{id:guid}", async (Guid id, CouponReq req, AppDbContext db, CancellationToken ct) =>
        {
            var c = await db.Coupons.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Coupon");
            c.Code = req.Code.Trim().ToUpperInvariant();
            c.DiscountKind = req.DiscountKind;
            c.DiscountValue = req.DiscountValue;
            c.MinOrderValue = req.MinOrderValue;
            c.MaxDiscountAmount = req.MaxDiscountAmount;
            c.ExpiryUtc = req.ExpiryUtc?.ToUniversalTime();
            c.MaxUses = req.MaxUses;
            c.Description = req.Description?.Trim();
            c.IsActive = req.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(c);
        }).RequirePermission(Permission.MenuManage);

        g.MapPatch("/coupons/{id:guid}/toggle", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var c = await db.Coupons.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Coupon");
            c.IsActive = !c.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(c);
        }).RequirePermission(Permission.MenuManage);

        g.MapDelete("/coupons/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var c = await db.Coupons.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Coupon");
            c.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.MenuManage);

        // ───────── Suppliers & Ledger (الموردين وكشف الحساب) ─────────
        g.MapGet("/suppliers", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Suppliers.AsNoTracking().OrderBy(s => s.Name).ToListAsync(ct)));

        g.MapPost("/suppliers", async (SupplierReq req, AppDbContext db, CancellationToken ct) =>
        {
            var s = new Supplier
            {
                Name = req.Name.Trim(), Phone = req.Phone?.Trim(), Email = req.Email?.Trim(),
                Address = req.Address?.Trim(), Notes = req.Notes?.Trim(), IsActive = req.IsActive
            };
            db.Suppliers.Add(s);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/suppliers/{s.Id}", s);
        }).RequirePermission(Permission.StockAdjust);

        g.MapPut("/suppliers/{id:guid}", async (Guid id, SupplierReq req, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Supplier");
            s.Name = req.Name.Trim(); s.Phone = req.Phone?.Trim(); s.Email = req.Email?.Trim();
            s.Address = req.Address?.Trim(); s.Notes = req.Notes?.Trim(); s.IsActive = req.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(s);
        }).RequirePermission(Permission.StockAdjust);

        g.MapDelete("/suppliers/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Supplier");
            if (s.Balance != 0)
                throw AppException.BadRequest("supplier_has_balance", "Cannot delete a supplier with an outstanding balance.");
            s.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.StockAdjust);

        g.MapGet("/suppliers/{id:guid}/transactions", async (Guid id, AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.SupplierTransactions.AsNoTracking()
                .Where(t => t.SupplierId == id)
                .OrderByDescending(t => t.CreatedUtc)
                .Take(100)
                .ToListAsync(ct)));

        g.MapPost("/suppliers/{id:guid}/transactions", async (Guid id, SupplierTxReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var s = await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Supplier");
            if (req.Amount <= 0 && req.Type != SupplierTransactionType.Adjustment)
                throw AppException.BadRequest("invalid_amount", "Amount must be positive.");

            decimal delta = req.Type switch
            {
                SupplierTransactionType.Purchase => req.Amount,
                SupplierTransactionType.Payment => -req.Amount,
                SupplierTransactionType.Return => -req.Amount,
                SupplierTransactionType.Adjustment => req.Amount,
                _ => 0m
            };
            s.Balance += delta;
            var tx = new SupplierTransaction
            {
                SupplierId = s.Id, Type = req.Type, Amount = req.Amount, BalanceAfter = s.Balance,
                Reference = req.Reference?.Trim(), Notes = req.Notes?.Trim(), UserId = current.UserId
            };
            db.SupplierTransactions.Add(tx);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/suppliers/{s.Id}/transactions", new { supplier = s, transaction = tx });
        }).RequirePermission(Permission.StockAdjust);

        // ───────── Branch Stock & Stock Vouchers (مخزون الفروع وأذون الصرف والاستلام) ─────────
        g.MapGet("/inventory/branch-stock", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.BranchStockLevels.AsNoTracking().AsQueryable();
            if (branchId.HasValue) q = q.Where(x => x.BranchId == branchId.Value);
            var levels = await q.ToListAsync(ct);
            var items = await db.StockItems.AsNoTracking().ToDictionaryAsync(i => i.Id, ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);

            return Results.Ok(levels.Select(l =>
            {
                items.TryGetValue(l.StockItemId, out var it);
                return new
                {
                    l.Id, l.BranchId, branchName = branches.GetValueOrDefault(l.BranchId, ""),
                    l.StockItemId, itemName = it?.Name ?? "", unit = it?.Unit ?? "",
                    reorderLevel = it?.ReorderLevel ?? 0m,
                    l.Quantity
                };
            }));
        });

        g.MapGet("/stock-vouchers", async (Guid? branchId, StockVoucherStatus? status, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.StockVouchers.AsNoTracking().Include(v => v.Items).AsQueryable();
            if (branchId.HasValue) q = q.Where(v => v.FromBranchId == branchId.Value || v.ToBranchId == branchId.Value);
            if (status.HasValue) q = q.Where(v => v.Status == status.Value);
            var list = await q.OrderByDescending(v => v.CreatedUtc).Take(80).ToListAsync(ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            var stockItems = await db.StockItems.AsNoTracking().ToDictionaryAsync(s => s.Id, ct);
            var suppliers = await db.Suppliers.AsNoTracking().ToDictionaryAsync(s => s.Id, s => s.Name, ct);

            return Results.Ok(list.Select(v => new
            {
                v.Id, v.VoucherNumber, v.Type, v.Status, v.FromBranchId,
                fromBranchName = v.FromBranchId is { } fb ? branches.GetValueOrDefault(fb) : null,
                v.ToBranchId,
                toBranchName = v.ToBranchId is { } tb ? branches.GetValueOrDefault(tb) : null,
                v.SupplierId,
                supplierName = v.SupplierId is { } sp ? suppliers.GetValueOrDefault(sp) : null,
                v.Notes, v.CreatedUtc, v.ConfirmedUtc,
                items = v.Items.Select(i => new
                {
                    i.Id, i.StockItemId,
                    itemName = stockItems.GetValueOrDefault(i.StockItemId)?.Name ?? "",
                    unit = stockItems.GetValueOrDefault(i.StockItemId)?.Unit ?? "",
                    i.Quantity, i.UnitCost
                })
            }));
        });

        g.MapPost("/stock-vouchers", async (StockVoucherReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (req.Items is null || req.Items.Count == 0)
                throw AppException.BadRequest("empty_voucher", "Voucher must contain at least one item.");

            var v = new StockVoucher
            {
                VoucherNumber = $"SV-{DateTime.UtcNow:yyyyMMdd}-{Convert.ToHexString(RandomNumberGenerator.GetBytes(2))}",
                Type = req.Type,
                FromBranchId = req.FromBranchId,
                ToBranchId = req.ToBranchId,
                SupplierId = req.SupplierId,
                Status = StockVoucherStatus.Pending,
                Notes = req.Notes?.Trim(),
                CreatedByUserId = current.UserId,
                Items = req.Items.Where(i => i.Quantity > 0).Select(i => new StockVoucherItem
                {
                    TenantId = current.TenantId!.Value,
                    StockItemId = i.StockItemId,
                    Quantity = i.Quantity,
                    UnitCost = i.UnitCost
                }).ToList()
            };
            db.StockVouchers.Add(v);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/stock-vouchers/{v.Id}", v);
        }).RequirePermission(Permission.StockAdjust);

        g.MapPost("/stock-vouchers/{id:guid}/confirm", async (Guid id, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var v = await db.StockVouchers.Include(x => x.Items).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("StockVoucher");
            if (v.Status != StockVoucherStatus.Pending)
                throw AppException.BadRequest("already_processed", "Voucher has already been processed.");

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var stockIds = v.Items.Select(i => i.StockItemId).Distinct().ToList();
            var stockItems = await db.StockItems.Where(s => stockIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);

            foreach (var line in v.Items)
            {
                if (!stockItems.TryGetValue(line.StockItemId, out var st)) continue;

                if (v.Type == StockVoucherType.Purchase)
                {
                    st.Quantity += line.Quantity;
                    if (line.UnitCost > 0) st.CostPerUnit = line.UnitCost;
                    db.StockMovements.Add(new StockMovement
                    {
                        StockItemId = st.Id, BranchId = v.ToBranchId, Delta = line.Quantity,
                        Reason = StockReason.Purchase, UserId = current.UserId, Note = $"Voucher {v.VoucherNumber}"
                    });
                }

                if (v.FromBranchId is { } fb)
                {
                    var fromLvl = await db.BranchStockLevels.FirstOrDefaultAsync(b => b.BranchId == fb && b.StockItemId == st.Id, ct);
                    if (fromLvl is null)
                    {
                        fromLvl = new BranchStockLevel { BranchId = fb, StockItemId = st.Id, Quantity = 0m };
                        db.BranchStockLevels.Add(fromLvl);
                    }
                    fromLvl.Quantity -= line.Quantity;
                    db.StockMovements.Add(new StockMovement
                    {
                        StockItemId = st.Id, BranchId = fb, Delta = -line.Quantity,
                        Reason = StockReason.Adjustment, UserId = current.UserId, Note = $"Out {v.VoucherNumber}"
                    });
                }

                if (v.ToBranchId is { } tb)
                {
                    var toLvl = await db.BranchStockLevels.FirstOrDefaultAsync(b => b.BranchId == tb && b.StockItemId == st.Id, ct);
                    if (toLvl is null)
                    {
                        toLvl = new BranchStockLevel { BranchId = tb, StockItemId = st.Id, Quantity = 0m };
                        db.BranchStockLevels.Add(toLvl);
                    }
                    toLvl.Quantity += line.Quantity;
                    db.StockMovements.Add(new StockMovement
                    {
                        StockItemId = st.Id, BranchId = tb, Delta = line.Quantity,
                        Reason = StockReason.Adjustment, UserId = current.UserId, Note = $"In {v.VoucherNumber}"
                    });
                }
            }

            if (v.Type == StockVoucherType.Purchase && v.SupplierId is { } sid)
            {
                var sup = await db.Suppliers.FirstOrDefaultAsync(s => s.Id == sid, ct);
                if (sup is not null)
                {
                    decimal totalCost = v.Items.Sum(i => MoneyMath.Round(i.Quantity * i.UnitCost));
                    if (totalCost > 0)
                    {
                        sup.Balance += totalCost;
                        db.SupplierTransactions.Add(new SupplierTransaction
                        {
                            SupplierId = sup.Id, Type = SupplierTransactionType.Purchase,
                            Amount = totalCost, BalanceAfter = sup.Balance,
                            Reference = v.VoucherNumber, Notes = v.Notes, UserId = current.UserId
                        });
                    }
                }
            }

            v.Status = StockVoucherStatus.Confirmed;
            v.ConfirmedByUserId = current.UserId;
            v.ConfirmedUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(v);
        });

        g.MapPost("/stock-vouchers/{id:guid}/cancel", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var v = await db.StockVouchers.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("StockVoucher");
            if (v.Status != StockVoucherStatus.Pending)
                throw AppException.BadRequest("already_processed", "Only pending vouchers can be cancelled.");
            v.Status = StockVoucherStatus.Cancelled;
            await db.SaveChangesAsync(ct);
            return Results.Ok(v);
        }).RequirePermission(Permission.StockAdjust);

        // ───────── Maintenance Requests (الصيانة) ─────────
        g.MapGet("/maintenance", async (Guid? branchId, MaintenanceStatus? status, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.MaintenanceRequests.AsNoTracking().AsQueryable();
            if (branchId.HasValue) q = q.Where(m => m.BranchId == branchId.Value);
            if (status.HasValue) q = q.Where(m => m.Status == status.Value);
            var list = await q.OrderByDescending(m => m.CreatedUtc).ToListAsync(ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            return Results.Ok(list.Select(m => new
            {
                m.Id, m.BranchId, branchName = branches.GetValueOrDefault(m.BranchId, ""),
                m.TicketNumber, m.CustomerName, m.CustomerPhone, m.DeviceOrItem, m.Description,
                m.TotalCost, m.PaidAmount, remaining = Math.Max(0m, m.TotalCost - m.PaidAmount),
                m.Status, m.ScheduledUtc, m.CompletedUtc, m.CreatedUtc
            }));
        });

        g.MapPost("/maintenance", async (MaintenanceReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (req.TotalCost < 0 || req.DepositPaid < 0 || req.DepositPaid > req.TotalCost)
                throw AppException.BadRequest("invalid_amounts", "Deposit cannot exceed total cost.");

            var m = new MaintenanceRequest
            {
                BranchId = req.BranchId,
                TicketNumber = $"MNT-{Convert.ToHexString(RandomNumberGenerator.GetBytes(3))}",
                CustomerName = req.CustomerName.Trim(),
                CustomerPhone = req.CustomerPhone?.Trim(),
                DeviceOrItem = req.DeviceOrItem.Trim(),
                Description = req.Description.Trim(),
                TotalCost = req.TotalCost,
                PaidAmount = req.DepositPaid,
                ScheduledUtc = req.ScheduledUtc?.ToUniversalTime(),
                CreatedByUserId = current.UserId
            };
            db.MaintenanceRequests.Add(m);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/maintenance/{m.Id}", m);
        });

        g.MapPut("/maintenance/{id:guid}/payment", async (Guid id, MaintenancePayReq req, AppDbContext db, CancellationToken ct) =>
        {
            var m = await db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("MaintenanceRequest");
            if (req.Amount <= 0 || m.PaidAmount + req.Amount > m.TotalCost)
                throw AppException.BadRequest("invalid_payment", "Payment must be positive and cannot exceed remaining balance.");
            m.PaidAmount += req.Amount;
            await db.SaveChangesAsync(ct);
            return Results.Ok(m);
        });

        g.MapPut("/maintenance/{id:guid}/status", async (Guid id, MaintenanceStatusReq req, AppDbContext db, CancellationToken ct) =>
        {
            var m = await db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("MaintenanceRequest");
            m.Status = req.Status;
            if (req.Status is MaintenanceStatus.Ready or MaintenanceStatus.Delivered)
                m.CompletedUtc ??= DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.Ok(m);
        });

        g.MapDelete("/maintenance/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var m = await db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("MaintenanceRequest");
            m.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ───────── Central Wallets (السنترال والمحافظ المالية) ─────────
        g.MapGet("/central/wallets", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.CentralWallets.AsNoTracking().AsQueryable();
            if (branchId.HasValue) q = q.Where(w => w.BranchId == branchId.Value);
            var wallets = await q.OrderBy(w => w.Name).ToListAsync(ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            return Results.Ok(wallets.Select(w => new
            {
                w.Id, w.BranchId, branchName = branches.GetValueOrDefault(w.BranchId, ""),
                w.Name, w.Provider, w.AccountIdentifier, w.Balance, w.IsActive
            }));
        });

        g.MapPost("/central/wallets", async (CentralWalletReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var w = new CentralWallet
            {
                BranchId = req.BranchId, Name = req.Name.Trim(), Provider = req.Provider.Trim(),
                AccountIdentifier = req.AccountIdentifier?.Trim(), Balance = req.InitialBalance, IsActive = true
            };
            db.CentralWallets.Add(w);
            if (req.InitialBalance != 0)
            {
                db.CentralWalletTransactions.Add(new CentralWalletTransaction
                {
                    WalletId = w.Id, Type = WalletTxType.Deposit, Amount = req.InitialBalance,
                    BalanceAfter = w.Balance, Notes = "رصيد افتتاحي", UserId = current.UserId
                });
            }
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/central/wallets/{w.Id}", w);
        });

        g.MapPatch("/central/wallets/{id:guid}/toggle", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var w = await db.CentralWallets.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("CentralWallet");
            w.IsActive = !w.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(w);
        });

        g.MapGet("/central/wallets/{id:guid}/transactions", async (Guid id, AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.CentralWalletTransactions.AsNoTracking()
                .Where(t => t.WalletId == id)
                .OrderByDescending(t => t.CreatedUtc)
                .Take(100)
                .ToListAsync(ct)));

        g.MapPost("/central/wallets/{id:guid}/transactions", async (Guid id, WalletTxReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var w = await db.CentralWallets.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("CentralWallet");
            if (req.Amount <= 0) throw AppException.BadRequest("invalid_amount", "Amount must be positive.");

            decimal delta = req.Type is WalletTxType.Deposit or WalletTxType.TransferIn ? req.Amount : -req.Amount;
            if (w.Balance + delta < 0)
                throw AppException.BadRequest("insufficient_wallet_balance", "Insufficient wallet balance.");
            w.Balance += delta;

            var tx = new CentralWalletTransaction
            {
                WalletId = w.Id, Type = req.Type, Amount = req.Amount, Fee = req.Fee,
                BalanceAfter = w.Balance, Reference = req.Reference?.Trim(), Notes = req.Notes?.Trim(),
                UserId = current.UserId
            };
            db.CentralWalletTransactions.Add(tx);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/central/wallets/{w.Id}/transactions", new { wallet = w, transaction = tx });
        });

        // ───────── Alerts (التنبيهات) ─────────
        g.MapGet("/alerts", async (AppDbContext db, CancellationToken ct) =>
        {
            var saved = await db.TenantAlerts.AsNoTracking().OrderByDescending(a => a.CreatedUtc).Take(30).ToListAsync(ct);
            var lowStock = await db.StockItems.AsNoTracking().Where(s => s.Quantity <= s.ReorderLevel).ToListAsync(ct);
            int pendingVouchers = await db.StockVouchers.AsNoTracking().CountAsync(v => v.Status == StockVoucherStatus.Pending, ct);
            int pendingOrders = await db.Orders.AsNoTracking().CountAsync(o => o.Status == OrderStatus.PendingApproval, ct);

            var live = new List<object>();
            foreach (var s in lowStock)
            {
                live.Add(new
                {
                    id = $"lowstock-{s.Id}", title = $"نقص مخزون: {s.Name}",
                    message = $"الرصيد الحالي {s.Quantity} {s.Unit} (حد الطلب {s.ReorderLevel})",
                    severity = "warning", isRead = false, persistent = false, createdUtc = DateTime.UtcNow
                });
            }
            if (pendingVouchers > 0)
            {
                live.Add(new
                {
                    id = "pending-vouchers", title = "أذون مخزون بانتظار الاستلام",
                    message = $"يوجد {pendingVouchers} إذن صرف/شراء معلق بانتظار التأكيد",
                    severity = "info", isRead = false, persistent = false, createdUtc = DateTime.UtcNow
                });
            }
            if (pendingOrders > 0)
            {
                live.Add(new
                {
                    id = "pending-orders", title = "طلبات أونلاين بانتظار الموافقة",
                    message = $"يوجد {pendingOrders} طلب جديد يحتاج موافقة الكاشير",
                    severity = "info", isRead = false, persistent = false, createdUtc = DateTime.UtcNow
                });
            }

            var persisted = saved.Select(a => new
            {
                id = a.Id.ToString(), title = a.Title, message = a.Message,
                severity = a.Severity, isRead = a.IsRead, persistent = true, createdUtc = a.CreatedUtc
            });

            return Results.Ok(new
            {
                unreadCount = live.Count + saved.Count(a => !a.IsRead),
                items = live.Concat(persisted)
            });
        });

        g.MapPost("/alerts/{id:guid}/read", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var a = await db.TenantAlerts.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (a is not null) { a.IsRead = true; await db.SaveChangesAsync(ct); }
            return Results.Ok(new { ok = true });
        });

        g.MapPost("/alerts/read-all", async (AppDbContext db, CancellationToken ct) =>
        {
            var unread = await db.TenantAlerts.Where(a => !a.IsRead).ToListAsync(ct);
            foreach (var a in unread) a.IsRead = true;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { ok = true });
        });
    }
}
