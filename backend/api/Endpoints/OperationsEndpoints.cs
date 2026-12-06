using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Api.Services;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Endpoints;

public sealed record BranchReq(
    string Name,
    string Code,
    BranchKind Kind,
    string? Address,
    string? Phone,
    bool IsActive = true,
    BranchServiceType ServiceType = BranchServiceType.TableService,
    bool HasKitchenPrinter = true,
    decimal? ServicePercent = null,
    decimal? TaxPercent = null,
    Guid? ParentBranchId = null,
    string? ReceiptHeader = null,
    string? ReceiptFooter = null,
    BranchRole Role = BranchRole.Independent,
    Guid? CashierBranchId = null,
    string? CashierUserName = null,
    string? CashierPassword = null,
    string? KitchenUserName = null,
    string? KitchenPassword = null);
public sealed record BulkTablesReq(int Count, string? Section = null, int Capacity = 4);
public sealed record TableReq(Guid BranchId, string Name, int Capacity, string? Section, bool IsActive = true);
public sealed record CategoryReq(string Name, string? NameEn, int SortOrder, bool IsActive = true);
public sealed record MenuItemReq(Guid CategoryId, string Name, string? NameEn, string? Description, string? Sku, string? Barcode, decimal Price, string Station, int PrepMinutes, bool IsAvailable = true, bool IsActive = true, Guid? BranchId = null);
public sealed record ResetUserPasswordReq(string NewPassword);
public sealed record RecipeReq(List<RecipeItemReq> Lines);
public sealed record RecipeItemReq(Guid StockItemId, decimal Quantity);
public sealed record StockItemReq(string Name, string Unit, decimal ReorderLevel, decimal CostPerUnit, decimal InitialQuantity = 0m);
public sealed record StockMoveReq(Guid StockItemId, Guid? BranchId, decimal Delta, StockReason Reason, string? Note);
public sealed record CustomerReq(string Name, string Phone, string? Address, string? Notes);
public sealed record AdjustPointsReq(int Points, string Reason);
public sealed record DeliveryZoneReq(string Name, decimal Fee, decimal MinOrder, bool IsActive = true);
public sealed record DriverReq(string Name, string? Phone, bool IsActive = true);
public sealed record ReservationReq(Guid BranchId, Guid? TableId, string Name, string Phone, int PartySize, DateTime AtUtc, string? Notes);
public sealed record ReservationStatusReq(ReservationStatus Status);
public sealed record OpenShiftReq(Guid BranchId, decimal OpeningCash, Guid? PosStationId = null);
public sealed record CloseShiftReq(decimal CountedCash, string? Notes);
public sealed record ForceCloseShiftReq(decimal? CountedCash, string? Notes);
public sealed record ReconcileShiftReq(decimal CountedCash, string? Notes);
public sealed record ShiftExpenseReq(decimal Amount, string Category, string Description, Guid? ShiftId = null);
public sealed record DrawerOpenReq(string Reason, string? SupervisorPin);
public sealed record UserReq(string UserName, string FullName, string Role, string? Password, string? Pin, Guid[] BranchIds, string[]? ExtraPermissions = null, string[]? DeniedPermissions = null, bool IsActive = true);
public sealed record SettingsReq(
    string Name, string? Phone, decimal ServicePercent, decimal TaxPercent, bool TaxOnService, bool PricesIncludeTax,
    string? VodafoneCashNumber, string? InstaPayAddress, string? PaymentAccountName,
    bool StoreEnabled, bool StoreOpen, string? StoreTagline, Guid? StoreBranchId,
    bool AutoApproveOnlineOrders, bool StartBeforePaymentVerified, int MaxDiscountPercentWithoutSupervisor);

public static class OperationsEndpoints
{
    public static void MapOperationsEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api").RequireTenant();

        // ───────── Tenant status (accessible even when expired so UI displays info) ─────────
        g.MapGet("/tenant/status", async (ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var s = await states.GetAsync(current.TenantId!.Value, ct) ?? throw AppException.NotFound("Tenant");
            return Results.Ok(new { s.Code, s.Name, state = s.State.ToString(), s.Status.DaysRemaining, s.EndUtc, s.CanOperate, s.PlanKey });
        });

        // ───────── Branches ─────────
        g.MapGet("/branches", async (AppDbContext db, CancellationToken ct) =>
        {
            var branches = await db.Branches.AsNoTracking().OrderBy(b => b.Name).ToListAsync(ct);
            var tableCounts = await db.Tables.AsNoTracking().GroupBy(t => t.BranchId)
                .Select(gr => new { gr.Key, Count = gr.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var stationCounts = await db.PosStations.AsNoTracking().GroupBy(s => s.BranchId)
                .Select(gr => new { gr.Key, Count = gr.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var userCounts = await db.UserBranches.AsNoTracking().GroupBy(u => u.BranchId)
                .Select(gr => new { gr.Key, Count = gr.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);

            return Results.Ok(branches.Select(b => new
            {
                b.Id, b.Name, b.Code, b.Kind, b.Role, b.ServiceType, b.HasKitchenPrinter,
                b.ServicePercent, b.TaxPercent, b.ParentBranchId, b.CashierBranchId,
                b.ReceiptHeader, b.ReceiptFooter, b.Address, b.Phone, b.IsActive,
                tablesCount = tableCounts.GetValueOrDefault(b.Id),
                posStationsCount = stationCounts.GetValueOrDefault(b.Id),
                usersCount = userCounts.GetValueOrDefault(b.Id)
            }));
        });

        g.MapPost("/branches", async (BranchReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var state = await states.GetAsync(current.TenantId!.Value, ct)!;
            int count = await db.Branches.CountAsync(ct);
            Entitlements.EnsureCanAdd(count, state!.Plan.MaxBranches, "branches");

            var b = new Branch
            {
                Name = req.Name.Trim(), Code = req.Code.Trim().ToUpperInvariant(),
                Kind = req.Kind, Role = req.Role, ServiceType = req.ServiceType, HasKitchenPrinter = req.HasKitchenPrinter,
                ServicePercent = req.ServicePercent, TaxPercent = req.TaxPercent,
                ParentBranchId = req.ParentBranchId, CashierBranchId = req.CashierBranchId,
                ReceiptHeader = req.ReceiptHeader?.Trim(), ReceiptFooter = req.ReceiptFooter?.Trim(),
                Address = req.Address?.Trim(), Phone = req.Phone?.Trim(), IsActive = req.IsActive
            };
            db.Branches.Add(b);
            await CreateBranchStaffIfProvidedAsync(db, state, b, req, ct);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/branches/{b.Id}", b);
        }).RequirePermission(Permission.SettingsManage);

        g.MapPut("/branches/{id:guid}", async (Guid id, BranchReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var b = await db.Branches.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Branch");
            var state = await states.GetAsync(current.TenantId!.Value, ct)!;
            b.Name = req.Name.Trim(); b.Code = req.Code.Trim().ToUpperInvariant();
            b.Kind = req.Kind; b.Role = req.Role; b.ServiceType = req.ServiceType; b.HasKitchenPrinter = req.HasKitchenPrinter;
            b.ServicePercent = req.ServicePercent; b.TaxPercent = req.TaxPercent;
            b.ParentBranchId = req.ParentBranchId; b.CashierBranchId = req.CashierBranchId;
            b.ReceiptHeader = req.ReceiptHeader?.Trim(); b.ReceiptFooter = req.ReceiptFooter?.Trim();
            b.Address = req.Address?.Trim(); b.Phone = req.Phone?.Trim(); b.IsActive = req.IsActive;
            await CreateBranchStaffIfProvidedAsync(db, state!, b, req, ct);
            await db.SaveChangesAsync(ct);
            return Results.Ok(b);
        }).RequirePermission(Permission.SettingsManage);

        g.MapPatch("/branches/{id:guid}/toggle", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var b = await db.Branches.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Branch");
            b.IsActive = !b.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(b);
        }).RequirePermission(Permission.SettingsManage);

        g.MapDelete("/branches/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var b = await db.Branches.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Branch");
            if (await db.Branches.CountAsync(ct) <= 1)
                throw AppException.BadRequest("last_branch", "Cannot delete the last branch.");
            b.IsDeleted = true;
            b.IsActive = false;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.SettingsManage);

        g.MapPost("/branches/{id:guid}/tables/bulk", async (Guid id, BulkTablesReq req, AppDbContext db, CancellationToken ct) =>
        {
            _ = await db.Branches.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Branch");
            int cnt = Math.Clamp(req.Count, 1, 50);
            var existing = await db.Tables.AsNoTracking().Where(t => t.BranchId == id).Select(t => t.Name).ToListAsync(ct);
            int maxNum = 0;
            foreach (var n in existing)
            {
                var digits = new string(n.Where(char.IsDigit).ToArray());
                if (int.TryParse(digits, out int num) && num > maxNum) maxNum = num;
            }
            var created = new List<DiningTable>();
            for (int i = 1; i <= cnt; i++)
            {
                var t = new DiningTable
                {
                    BranchId = id,
                    Name = $"T{maxNum + i}",
                    Capacity = Math.Clamp(req.Capacity, 1, 20),
                    Section = string.IsNullOrWhiteSpace(req.Section) ? "الصالة الرئيسية" : req.Section.Trim(),
                    IsActive = true
                };
                created.Add(t);
                db.Tables.Add(t);
            }
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/tables?branchId={id}", new { created = created.Count, tables = created });
        }).RequirePermission(Permission.MenuManage);

        // ───────── Tables & QR ─────────
        g.MapGet("/tables", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.Tables.AsNoTracking().AsQueryable();
            if (branchId.HasValue) q = q.Where(t => t.BranchId == branchId.Value);
            return Results.Ok(await q.OrderBy(t => t.Name).ToListAsync(ct));
        });

        g.MapPost("/tables", async (TableReq req, AppDbContext db, CancellationToken ct) =>
        {
            var t = new DiningTable { BranchId = req.BranchId, Name = req.Name.Trim(), Capacity = req.Capacity, Section = req.Section?.Trim(), IsActive = req.IsActive };
            db.Tables.Add(t);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/tables/{t.Id}", t);
        }).RequirePermission(Permission.MenuManage);

        g.MapPut("/tables/{id:guid}", async (Guid id, TableReq req, AppDbContext db, CancellationToken ct) =>
        {
            var t = await db.Tables.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Table");
            t.BranchId = req.BranchId; t.Name = req.Name.Trim(); t.Capacity = req.Capacity; t.Section = req.Section?.Trim(); t.IsActive = req.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(t);
        }).RequirePermission(Permission.MenuManage);

        g.MapDelete("/tables/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var t = await db.Tables.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Table");
            t.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.MenuManage);

        g.MapGet("/tables/{id:guid}/qr", async (Guid id, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var tenant = await db.Tenants.AsNoTracking().FirstAsync(t => t.Id == current.TenantId!.Value, ct);
            var table = await db.Tables.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id, ct) ?? throw AppException.NotFound("Table");
            // Map Guid tableId deterministically to positive int table tag or store hash/int -> QrToken takes int tableId!
            // Better: pass stable positive hash of table.Id, or index. Here we use (Math.Abs(table.Id.GetHashCode()) % 900000) + 1? No, GetHashCode isn't deterministic across restarts!
            // Use deterministic FNV-1a 31-bit hash of table.Id bytes and verify by matching against all tenant tables!
            int tableCode = DeterministicTableCode(table.Id);
            var token = QrToken.Create(tenant.Id.ToString("N"), tableCode, tenant.QrVersion, tenant.QrSecret);
            return Results.Ok(new
            {
                tableId = table.Id, tableName = table.Name, companyCode = tenant.Code,
                token, version = tenant.QrVersion,
                path = $"/m/{tenant.Code}/{tableCode}?k={Uri.EscapeDataString(token)}"
            });
        }).RequireFeature(Features.QrMenu);

        g.MapPost("/tables/rotate-qr", async (AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var tenant = await db.Tenants.FirstAsync(t => t.Id == current.TenantId!.Value, ct);
            tenant.QrVersion++;
            db.Audit("RotateQrTokens", "Tenant", tenant.Id.ToString(), "Invalidated all old table QR codes");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { version = tenant.QrVersion });
        }).RequirePermission(Permission.SettingsManage);

        // ───────── Menu Categories & Items & Recipes ─────────
        g.MapGet("/menu/categories", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.MenuCategories.AsNoTracking().OrderBy(c => c.SortOrder).ToListAsync(ct)));

        g.MapPost("/menu/categories", async (CategoryReq req, AppDbContext db, CancellationToken ct) =>
        {
            var c = new MenuCategory { Name = req.Name.Trim(), NameEn = req.NameEn?.Trim(), SortOrder = req.SortOrder, IsActive = req.IsActive };
            db.MenuCategories.Add(c);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/menu/categories/{c.Id}", c);
        }).RequirePermission(Permission.MenuManage);

        g.MapPut("/menu/categories/{id:guid}", async (Guid id, CategoryReq req, AppDbContext db, CancellationToken ct) =>
        {
            var c = await db.MenuCategories.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Category");
            c.Name = req.Name.Trim(); c.NameEn = req.NameEn?.Trim(); c.SortOrder = req.SortOrder; c.IsActive = req.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(c);
        }).RequirePermission(Permission.MenuManage);

        g.MapDelete("/menu/categories/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var c = await db.MenuCategories.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Category");
            c.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.MenuManage);

        g.MapGet("/menu/items", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.MenuItems.AsNoTracking().AsQueryable();
            if (branchId.HasValue) q = q.Where(i => i.BranchId == null || i.BranchId == branchId.Value);
            var items = await q.OrderBy(i => i.Name).ToListAsync(ct);
            var recipes = await db.RecipeLines.AsNoTracking().ToListAsync(ct);
            var stocks = await db.StockItems.AsNoTracking().ToDictionaryAsync(s => s.Id, ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);

            var byItem = recipes.GroupBy(r => r.MenuItemId).ToDictionary(gr => gr.Key, gr => gr.ToList());
            return Results.Ok(items.Select(i =>
            {
                var lines = byItem.GetValueOrDefault(i.Id) ?? [];
                decimal recipeCost = lines.Sum(l => stocks.TryGetValue(l.StockItemId, out var s) ? Math.Round(s.CostPerUnit * l.Quantity, 2) : 0m);
                return new
                {
                    i.Id, i.CategoryId, i.BranchId,
                    branchName = i.BranchId is { } bid ? branches.GetValueOrDefault(bid) : null,
                    i.Name, i.NameEn, i.Description, i.Sku, i.Barcode, i.ImageUrl,
                    i.Price, i.Station, i.PrepMinutes, i.IsAvailable, i.IsActive,
                    recipeCost,
                    marginPercent = i.Price > 0 ? Math.Round((i.Price - recipeCost) / i.Price * 100m, 1) : 0m,
                    recipe = lines.Select(l => new { l.StockItemId, stockName = stocks.GetValueOrDefault(l.StockItemId)?.Name, unit = stocks.GetValueOrDefault(l.StockItemId)?.Unit, l.Quantity })
                };
            }));
        });

        g.MapPost("/menu/items", async (MenuItemReq req, AppDbContext db, CancellationToken ct) =>
        {
            var item = new MenuItem
            {
                CategoryId = req.CategoryId, BranchId = req.BranchId, Name = req.Name.Trim(), NameEn = req.NameEn?.Trim(),
                Description = req.Description?.Trim(), Sku = req.Sku?.Trim(), Barcode = req.Barcode?.Trim(),
                Price = req.Price, Station = req.Station, PrepMinutes = req.PrepMinutes,
                IsAvailable = req.IsAvailable, IsActive = req.IsActive
            };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/menu/items/{item.Id}", item);
        }).RequirePermission(Permission.MenuManage);

        g.MapPut("/menu/items/{id:guid}", async (Guid id, MenuItemReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var item = await db.MenuItems.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("MenuItem");
            if (item.Price != req.Price && !current.Has(Permission.PricesEdit))
                throw AppException.Forbidden("missing_permission", "prices.edit permission is required to change item prices.");

            item.CategoryId = req.CategoryId; item.BranchId = req.BranchId; item.Name = req.Name.Trim(); item.NameEn = req.NameEn?.Trim();
            item.Description = req.Description?.Trim(); item.Sku = req.Sku?.Trim(); item.Barcode = req.Barcode?.Trim();
            item.Price = req.Price; item.Station = req.Station; item.PrepMinutes = req.PrepMinutes;
            item.IsAvailable = req.IsAvailable; item.IsActive = req.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.Ok(item);
        }).RequirePermission(Permission.MenuManage);

        g.MapDelete("/menu/items/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var item = await db.MenuItems.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("MenuItem");
            item.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.MenuManage);

        g.MapPut("/menu/items/{id:guid}/recipe", async (Guid id, RecipeReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var existing = await db.RecipeLines.Where(r => r.MenuItemId == id).ToListAsync(ct);
            db.RecipeLines.RemoveRange(existing);
            foreach (var l in req.Lines)
            {
                if (l.Quantity <= 0) continue;
                db.RecipeLines.Add(new RecipeLine { TenantId = current.TenantId!.Value, MenuItemId = id, StockItemId = l.StockItemId, Quantity = l.Quantity });
            }
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { saved = true });
        }).RequirePermission(Permission.MenuManage).RequireFeature(Features.RecipeCosting);

        // ───────── Inventory & Stock Ledger ─────────
        g.MapGet("/inventory/items", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.StockItems.AsNoTracking().OrderBy(s => s.Name).ToListAsync(ct)));

        g.MapPost("/inventory/items", async (StockItemReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var s = new StockItem { Name = req.Name.Trim(), Unit = req.Unit.Trim(), ReorderLevel = req.ReorderLevel, CostPerUnit = req.CostPerUnit, Quantity = req.InitialQuantity };
            db.StockItems.Add(s);
            if (req.InitialQuantity != 0)
            {
                db.StockMovements.Add(new StockMovement { StockItemId = s.Id, Delta = req.InitialQuantity, Reason = StockReason.Purchase, UserId = current.UserId, Note = "Initial stock" });
            }
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/inventory/items/{s.Id}", s);
        }).RequirePermission(Permission.StockAdjust);

        g.MapPut("/inventory/items/{id:guid}", async (Guid id, StockItemReq req, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.StockItems.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("StockItem");
            s.Name = req.Name.Trim();
            s.Unit = req.Unit.Trim();
            s.ReorderLevel = req.ReorderLevel;
            s.CostPerUnit = req.CostPerUnit;
            await db.SaveChangesAsync(ct);
            return Results.Ok(s);
        }).RequirePermission(Permission.StockAdjust);

        g.MapDelete("/inventory/items/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.StockItems.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("StockItem");
            s.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.StockAdjust);

        g.MapPost("/inventory/move", async (StockMoveReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var item = await db.StockItems.FirstOrDefaultAsync(x => x.Id == req.StockItemId, ct) ?? throw AppException.NotFound("StockItem");
            decimal delta = req.Reason == StockReason.Count ? req.Delta - item.Quantity : req.Delta;
            if (req.Reason == StockReason.Waste && delta > 0) delta = -delta;

            item.Quantity += delta;
            var mv = new StockMovement
            {
                StockItemId = item.Id, BranchId = req.BranchId, Delta = delta,
                Reason = req.Reason, UserId = current.UserId, Note = req.Note?.Trim()
            };
            db.StockMovements.Add(mv);
            db.AuditReason = req.Note?.Trim();
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { item, movement = mv });
        }).RequirePermission(Permission.StockAdjust);

        g.MapGet("/inventory/movements", async (Guid? stockItemId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.StockMovements.AsNoTracking().AsQueryable();
            if (stockItemId.HasValue) q = q.Where(m => m.StockItemId == stockItemId.Value);
            return Results.Ok(await q.OrderByDescending(m => m.CreatedUtc).Take(100).ToListAsync(ct));
        });

        // ───────── Customers & Loyalty ─────────
        g.MapGet("/customers", async (string? q, AppDbContext db, CancellationToken ct) =>
        {
            var query = db.Customers.AsNoTracking().AsQueryable();
            if (!string.IsNullOrWhiteSpace(q)) query = query.Where(c => c.Name.Contains(q) || c.Phone.Contains(q));
            return Results.Ok(await query.OrderByDescending(c => c.TotalSpent).ToListAsync(ct));
        });

        g.MapPost("/customers", async (CustomerReq req, AppDbContext db, CancellationToken ct) =>
        {
            var c = new Customer { Name = req.Name.Trim(), Phone = req.Phone.Trim(), Address = req.Address?.Trim(), Notes = req.Notes?.Trim() };
            db.Customers.Add(c);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/customers/{c.Id}", c);
        });

        g.MapPost("/customers/{id:guid}/points", async (Guid id, AdjustPointsReq req, AppDbContext db, CancellationToken ct) =>
        {
            var c = await db.Customers.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Customer");
            if (c.Points + req.Points < 0) throw AppException.BadRequest("insufficient_points", "Customer does not have enough points.");
            c.Points += req.Points;
            db.LoyaltyTransactions.Add(new LoyaltyTransaction { CustomerId = c.Id, Points = req.Points, Reason = req.Reason.Trim() });
            await db.SaveChangesAsync(ct);
            return Results.Ok(c);
        }).RequireFeature(Features.Loyalty);

        g.MapGet("/customers/{id:guid}/loyalty", async (Guid id, AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.LoyaltyTransactions.AsNoTracking().Where(l => l.CustomerId == id).OrderByDescending(l => l.CreatedUtc).Take(50).ToListAsync(ct)))
            .RequireFeature(Features.Loyalty);

        // ───────── Delivery Zones & Drivers ─────────
        g.MapGet("/delivery/zones", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.DeliveryZones.AsNoTracking().OrderBy(z => z.Name).ToListAsync(ct)));

        g.MapPost("/delivery/zones", async (DeliveryZoneReq req, AppDbContext db, CancellationToken ct) =>
        {
            var z = new DeliveryZone { Name = req.Name.Trim(), Fee = req.Fee, MinOrder = req.MinOrder, IsActive = req.IsActive };
            db.DeliveryZones.Add(z); await db.SaveChangesAsync(ct);
            return Results.Created($"/api/delivery/zones/{z.Id}", z);
        }).RequirePermission(Permission.SettingsManage);

        g.MapGet("/delivery/drivers", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Drivers.AsNoTracking().OrderBy(d => d.Name).ToListAsync(ct)));

        g.MapPost("/delivery/drivers", async (DriverReq req, AppDbContext db, CancellationToken ct) =>
        {
            var d = new Driver { Name = req.Name.Trim(), Phone = req.Phone?.Trim(), IsActive = req.IsActive };
            db.Drivers.Add(d); await db.SaveChangesAsync(ct);
            return Results.Created($"/api/delivery/drivers/{d.Id}", d);
        }).RequirePermission(Permission.SettingsManage);

        // ───────── Reservations ─────────
        g.MapGet("/reservations", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Reservations.AsNoTracking().OrderBy(r => r.AtUtc).ToListAsync(ct)))
            .RequireFeature(Features.Reservations);

        g.MapPost("/reservations", async (ReservationReq req, AppDbContext db, CancellationToken ct) =>
        {
            var r = new Reservation { BranchId = req.BranchId, TableId = req.TableId, Name = req.Name.Trim(), Phone = req.Phone.Trim(), PartySize = req.PartySize, AtUtc = req.AtUtc.ToUniversalTime(), Notes = req.Notes?.Trim() };
            db.Reservations.Add(r); await db.SaveChangesAsync(ct);
            return Results.Created($"/api/reservations/{r.Id}", r);
        }).RequireFeature(Features.Reservations);

        g.MapPost("/reservations/{id:guid}/status", async (Guid id, ReservationStatusReq req, AppDbContext db, CancellationToken ct) =>
        {
            var r = await db.Reservations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Reservation");
            r.Status = req.Status;
            await db.SaveChangesAsync(ct);
            return Results.Ok(r);
        }).RequireFeature(Features.Reservations);

        // ───────── Shifts, Expenses, Z-Report & Cash Drawer ─────────
        g.MapGet("/shifts", async (AppDbContext db, CancellationToken ct) =>
        {
            var shifts = await db.Shifts.AsNoTracking().OrderByDescending(s => s.OpenedUtc).Take(60).ToListAsync(ct);
            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            var stations = await db.PosStations.AsNoTracking().ToDictionaryAsync(s => s.Id, s => s.Name, ct);
            var users = await db.Users.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName, ct);
            var shiftIds = shifts.Select(s => s.Id).ToList();

            var expTotals = await db.ShiftExpenses.AsNoTracking()
                .Where(e => shiftIds.Contains(e.ShiftId))
                .GroupBy(e => e.ShiftId)
                .Select(gr => new { gr.Key, Total = gr.Sum(x => x.Amount) })
                .ToDictionaryAsync(x => x.Key, x => x.Total, ct);

            var allPayments = await db.Payments.AsNoTracking()
                .Where(p => p.ShiftId != null && shiftIds.Contains(p.ShiftId.Value) && p.Status == PaymentRecordStatus.Verified)
                .ToListAsync(ct);
            var allRefunds = await db.Refunds.AsNoTracking()
                .Where(r => r.ShiftId != null && shiftIds.Contains(r.ShiftId.Value))
                .ToListAsync(ct);

            var payByShift = allPayments.GroupBy(p => p.ShiftId!.Value).ToDictionary(gr => gr.Key, gr => gr.ToList());
            var refByShift = allRefunds.GroupBy(r => r.ShiftId!.Value).ToDictionary(gr => gr.Key, gr => gr.ToList());

            return Results.Ok(shifts.Select(s =>
            {
                var ps = payByShift.GetValueOrDefault(s.Id) ?? [];
                var rs = refByShift.GetValueOrDefault(s.Id) ?? [];
                decimal exp = expTotals.GetValueOrDefault(s.Id, 0m);
                decimal cashIn = ps.Where(p => p.Method == PaymentMethod.Cash).Sum(p => p.Amount);
                decimal card = ps.Where(p => p.Method == PaymentMethod.Card).Sum(p => p.Amount);
                decimal vf = ps.Where(p => p.Method == PaymentMethod.VodafoneCash).Sum(p => p.Amount);
                decimal ip = ps.Where(p => p.Method == PaymentMethod.InstaPay).Sum(p => p.Amount);
                decimal cashRef = rs.Where(r => r.Method == PaymentMethod.Cash).Sum(r => r.Amount);
                decimal totalSales = cashIn + card + vf + ip;
                int ordersCount = ps.Select(p => p.OrderId).Distinct().Count();
                decimal liveExpected = s.ExpectedCash ?? (s.OpeningCash + cashIn - cashRef - exp);

                return new
                {
                    s.Id, s.BranchId, branchName = branches.GetValueOrDefault(s.BranchId, ""),
                    s.PosStationId, stationName = s.PosStationId is { } sid ? stations.GetValueOrDefault(sid) : null,
                    s.UserId, userName = users.GetValueOrDefault(s.UserId, "Staff"),
                    s.Status, s.OpenedUtc, s.ClosedUtc, s.ClosedByUserId,
                    closedByName = s.ClosedByUserId is { } cid ? users.GetValueOrDefault(cid) : null,
                    s.IsForceClosed, s.IsReconciled,
                    s.OpeningCash, s.CountedCash, expectedCash = liveExpected, s.Variance, s.Notes,
                    expensesTotal = exp,
                    cashIn, card, vodafoneCash = vf, instaPay = ip, cashRefunds = cashRef,
                    totalSales, ordersCount
                };
            }));
        });

        g.MapGet("/shifts/current", async (AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var shift = await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.UserId == current.UserId && s.Status == ShiftStatus.Open, ct);
            if (shift is null)
            {
                var userBranchIds = current.UserId is { } uid
                    ? await db.UserBranches.AsNoTracking().Where(ub => ub.UserId == uid).Select(ub => ub.BranchId).ToListAsync(ct)
                    : [];
                return Results.Ok(new { shift = (object?)null, userBranchIds });
            }

            var report = await BuildShiftReportAsync(db, shift, ct);
            int openTablesCount = await db.Orders.AsNoTracking()
                .CountAsync(o => o.BranchId == shift.BranchId && o.TableId != null &&
                    o.Status != OrderStatus.Completed && o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected, ct);
            return Results.Ok(new { shift = report.shift, summary = report.summary, expenses = report.expenses, orders = report.orders, openTablesCount });
        });

        g.MapGet("/shifts/{id:guid}/report", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var shift = await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct)
                ?? throw AppException.NotFound("Shift");
            var report = await BuildShiftReportAsync(db, shift, ct);
            return Results.Ok(report);
        });

        g.MapPost("/shifts/open", async (OpenShiftReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (await db.Shifts.AnyAsync(s => s.UserId == current.UserId && s.Status == ShiftStatus.Open, ct))
                throw AppException.Conflict("shift_already_open", "You already have an open shift.");

            var branch = await db.Branches.AsNoTracking().FirstOrDefaultAsync(b => b.Id == req.BranchId && b.IsActive, ct)
                ?? throw AppException.NotFound("Branch");

            if (req.PosStationId is { } stId)
            {
                var st = await db.PosStations.AsNoTracking().FirstOrDefaultAsync(x => x.Id == stId && x.BranchId == branch.Id && x.IsActive, ct)
                    ?? throw AppException.NotFound("PosStation");
                if (await db.Shifts.AnyAsync(s => s.PosStationId == st.Id && s.Status == ShiftStatus.Open, ct))
                    throw AppException.Conflict("station_busy", "This POS station already has an active open shift.");
            }

            var shift = new Shift { BranchId = req.BranchId, PosStationId = req.PosStationId, UserId = current.UserId!.Value, OpeningCash = req.OpeningCash };
            db.Shifts.Add(shift);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/shifts/{shift.Id}", shift);
        });

        g.MapPost("/shifts/close", async (CloseShiftReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var shift = await db.Shifts.FirstOrDefaultAsync(s => s.UserId == current.UserId && s.Status == ShiftStatus.Open, ct)
                ?? throw AppException.BadRequest("no_open_shift", "No open shift found.");

            var expected = await ComputeExpectedCashAsync(db, shift, ct);
            shift.Status = ShiftStatus.Closed;
            shift.ClosedUtc = DateTime.UtcNow;
            shift.ClosedByUserId = current.UserId;
            shift.IsReconciled = true;
            shift.ExpectedCash = expected;
            shift.CountedCash = req.CountedCash;
            shift.Variance = req.CountedCash - expected;
            shift.Notes = req.Notes?.Trim();
            db.Audit("CloseShift", "Shift", shift.Id.ToString(), req.Notes, $"{{\"expected\":{expected},\"counted\":{req.CountedCash},\"variance\":{shift.Variance}}}", branchId: shift.BranchId);
            await db.SaveChangesAsync(ct);
            return Results.Ok(shift);
        }).RequirePermission(Permission.ShiftsClose);

        g.MapPost("/shifts/{id:guid}/force-close", async (Guid id, ForceCloseShiftReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var shift = await db.Shifts.FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw AppException.NotFound("Shift");
            if (shift.Status == ShiftStatus.Closed) throw AppException.BadRequest("already_closed", "Shift is already closed.");

            var expected = await ComputeExpectedCashAsync(db, shift, ct);
            shift.Status = ShiftStatus.Closed;
            shift.ClosedUtc = DateTime.UtcNow;
            shift.ClosedByUserId = current.UserId;
            shift.IsForceClosed = true;
            shift.ExpectedCash = expected;
            if (req.CountedCash is { } counted)
            {
                shift.CountedCash = counted;
                shift.Variance = counted - expected;
                shift.IsReconciled = true;
            }
            shift.Notes = string.IsNullOrWhiteSpace(req.Notes) ? "Force closed by manager" : req.Notes.Trim();
            db.Audit("ForceCloseShift", "Shift", shift.Id.ToString(), shift.Notes, $"{{\"expected\":{expected}}}", branchId: shift.BranchId);
            await db.SaveChangesAsync(ct);
            return Results.Ok(shift);
        }).RequirePermission(Permission.UsersManage);

        g.MapPost("/shifts/{id:guid}/reconcile", async (Guid id, ReconcileShiftReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var shift = await db.Shifts.FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw AppException.NotFound("Shift");
            var expected = shift.ExpectedCash ?? await ComputeExpectedCashAsync(db, shift, ct);
            shift.ExpectedCash = expected;
            shift.CountedCash = req.CountedCash;
            shift.Variance = req.CountedCash - expected;
            shift.IsReconciled = true;
            if (!string.IsNullOrWhiteSpace(req.Notes)) shift.Notes = req.Notes.Trim();
            db.Audit("ReconcileShift", "Shift", shift.Id.ToString(), req.Notes, $"{{\"expected\":{expected},\"counted\":{req.CountedCash},\"variance\":{shift.Variance}}}", branchId: shift.BranchId);
            await db.SaveChangesAsync(ct);
            return Results.Ok(shift);
        }).RequirePermission(Permission.UsersManage);

        g.MapGet("/shifts/expenses", async (Guid? shiftId, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var targetShiftId = shiftId;
            if (!targetShiftId.HasValue)
            {
                var open = await db.Shifts.AsNoTracking().FirstOrDefaultAsync(s => s.UserId == current.UserId && s.Status == ShiftStatus.Open, ct);
                if (open is null) return Results.Ok(Array.Empty<object>());
                targetShiftId = open.Id;
            }
            var list = await db.ShiftExpenses.AsNoTracking().Where(e => e.ShiftId == targetShiftId.Value).OrderByDescending(e => e.CreatedUtc).ToListAsync(ct);
            return Results.Ok(list);
        });

        g.MapPost("/shifts/expenses", async (ShiftExpenseReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (req.Amount <= 0) throw AppException.BadRequest("invalid_amount", "Amount must be positive.");
            var shift = req.ShiftId.HasValue
                ? await db.Shifts.FirstOrDefaultAsync(s => s.Id == req.ShiftId.Value, ct)
                : await db.Shifts.FirstOrDefaultAsync(s => s.UserId == current.UserId && s.Status == ShiftStatus.Open, ct);
            if (shift is null || shift.Status != ShiftStatus.Open)
                throw AppException.BadRequest("no_open_shift", "An open shift is required to record shift expenses.");

            var exp = new ShiftExpense
            {
                ShiftId = shift.Id,
                BranchId = shift.BranchId,
                UserId = current.UserId!.Value,
                Amount = req.Amount,
                Category = string.IsNullOrWhiteSpace(req.Category) ? "مصروفات عامة" : req.Category.Trim(),
                Description = req.Description.Trim()
            };
            db.ShiftExpenses.Add(exp);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/shifts/expenses/{exp.Id}", exp);
        });

        g.MapDelete("/shifts/expenses/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var exp = await db.ShiftExpenses.FirstOrDefaultAsync(e => e.Id == id, ct) ?? throw AppException.NotFound("ShiftExpense");
            exp.IsDeleted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.ShiftsClose);

        g.MapPost("/shifts/drawer-open", async (DrawerOpenReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            await SupervisorVerifier.AuthorizeSensitiveAsync(db, current, Permission.DrawerOpen, req.SupervisorPin, req.Reason, true, ct);
            db.Audit("DrawerOpenNoSale", "CashDrawer", current.UserId?.ToString() ?? "pos", req.Reason.Trim());
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { opened = true });
        });

        // ───────── Users & Permissions ─────────
        g.MapGet("/users", async (AppDbContext db, CancellationToken ct) =>
        {
            var users = await db.Users.AsNoTracking().Include(u => u.Branches).OrderBy(u => u.FullName).ToListAsync(ct);
            return Results.Ok(users.Select(u => new
            {
                u.Id, u.UserName, u.FullName, u.Role, u.IsActive, u.MustChangePassword, u.LastLoginUtc,
                hasPin = u.PinHash is not null,
                branchIds = u.Branches.Select(b => b.BranchId).ToArray(),
                extraPermissions = u.ExtraPermissions.Split(',', StringSplitOptions.RemoveEmptyEntries),
                deniedPermissions = u.DeniedPermissions.Split(',', StringSplitOptions.RemoveEmptyEntries),
                effectivePermissions = PermissionResolver.For(u).ToArray()
            }));
        }).RequirePermission(Permission.UsersManage);

        g.MapPost("/users", async (UserReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var state = await states.GetAsync(current.TenantId!.Value, ct)!;
            Entitlements.EnsureCanAdd(await db.Users.CountAsync(ct), state!.Plan.MaxUsers, "users");

            if (string.IsNullOrWhiteSpace(req.Password)) throw AppException.BadRequest("password_required", "Password is required.");
            var pErrs = PasswordPolicy.Validate(req.Password, req.UserName, state.Code);
            if (pErrs.Count > 0) throw AppException.BadRequest("weak_password", "Weak password.", new { rules = pErrs });
            if (!string.IsNullOrWhiteSpace(req.Pin) && !PinPolicy.IsAcceptable(req.Pin))
                throw AppException.BadRequest("weak_pin", "PIN must be 4-6 non-trivial digits.");

            var u = new User
            {
                UserName = req.UserName.Trim(),
                NormalizedUserName = req.UserName.Trim().ToUpperInvariant(),
                FullName = req.FullName.Trim(),
                Role = req.Role,
                PasswordHash = SecretHasher.Hash(req.Password),
                PinHash = string.IsNullOrWhiteSpace(req.Pin) ? null : SecretHasher.Hash(req.Pin.Trim()),
                ExtraPermissions = string.Join(",", req.ExtraPermissions ?? []),
                DeniedPermissions = string.Join(",", req.DeniedPermissions ?? []),
                IsActive = req.IsActive,
                MustChangePassword = true
            };
            db.Users.Add(u);
            foreach (var bid in req.BranchIds.Distinct()) db.UserBranches.Add(new UserBranch { UserId = u.Id, BranchId = bid });
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/users/{u.Id}", new { u.Id, u.UserName, u.FullName, u.Role });
        }).RequirePermission(Permission.UsersManage);

        g.MapPut("/users/{id:guid}", async (Guid id, UserReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var u = await db.Users.Include(x => x.Branches).FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("User");
            var state = await states.GetAsync(current.TenantId!.Value, ct)!;

            u.FullName = req.FullName.Trim();
            u.Role = req.Role;
            u.IsActive = req.IsActive;
            u.ExtraPermissions = string.Join(",", req.ExtraPermissions ?? []);
            u.DeniedPermissions = string.Join(",", req.DeniedPermissions ?? []);
            if (!string.IsNullOrWhiteSpace(req.Password))
            {
                var pErrs = PasswordPolicy.Validate(req.Password, u.UserName, state!.Code);
                if (pErrs.Count > 0) throw AppException.BadRequest("weak_password", "Weak password.", new { rules = pErrs });
                u.PasswordHash = SecretHasher.Hash(req.Password);
                u.MustChangePassword = true;
                u.SecurityStamp = Guid.NewGuid().ToString("N");
            }
            if (!string.IsNullOrWhiteSpace(req.Pin))
            {
                if (!PinPolicy.IsAcceptable(req.Pin)) throw AppException.BadRequest("weak_pin", "PIN must be 4-6 non-trivial digits.");
                u.PinHash = SecretHasher.Hash(req.Pin.Trim());
            }

            db.UserBranches.RemoveRange(u.Branches);
            foreach (var bid in req.BranchIds.Distinct()) db.UserBranches.Add(new UserBranch { UserId = u.Id, BranchId = bid });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { updated = true });
        }).RequirePermission(Permission.UsersManage);

        g.MapPost("/users/{id:guid}/reset-password", async (Guid id, ResetUserPasswordReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("User");
            var state = await states.GetAsync(current.TenantId!.Value, ct)!;
            var pErrs = PasswordPolicy.Validate(req.NewPassword, u.UserName, state!.Code);
            if (pErrs.Count > 0) throw AppException.BadRequest("weak_password", "Weak password.", new { rules = pErrs });
            u.PasswordHash = SecretHasher.Hash(req.NewPassword);
            u.SecurityStamp = Guid.NewGuid().ToString("N");
            db.Audit("ResetUserPassword", "User", u.Id.ToString(), $"Password reset by {current.UserName}");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { reset = true });
        }).RequirePermission(Permission.UsersManage);

        g.MapDelete("/users/{id:guid}", async (Guid id, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (current.UserId == id) throw AppException.BadRequest("cannot_delete_self", "Cannot delete your own account.");
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("User");
            u.IsDeleted = true;
            u.IsActive = false;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequirePermission(Permission.UsersManage);

        // ───────── Settings ─────────
        g.MapGet("/settings", async (AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var t = await db.Tenants.AsNoTracking().FirstAsync(x => x.Id == current.TenantId!.Value, ct);
            return Results.Ok(new
            {
                t.Code, t.Name, t.Phone, t.ServicePercent, t.TaxPercent, t.TaxOnService, t.PricesIncludeTax,
                t.VodafoneCashNumber, t.InstaPayAddress, t.PaymentAccountName,
                t.StoreEnabled, t.StoreOpen, t.StoreTagline, t.StoreBranchId,
                t.AutoApproveOnlineOrders, t.StartBeforePaymentVerified, t.MaxDiscountPercentWithoutSupervisor
            });
        });

        g.MapPut("/settings", async (SettingsReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            if (req.PricesIncludeTax && req.ServicePercent != 0)
                throw AppException.BadRequest("invalid_pricing", "Tax-inclusive mode cannot have a service charge.");
            var t = await db.Tenants.FirstAsync(x => x.Id == current.TenantId!.Value, ct);
            t.Name = req.Name.Trim(); t.Phone = req.Phone?.Trim();
            t.ServicePercent = req.ServicePercent; t.TaxPercent = req.TaxPercent;
            t.TaxOnService = req.TaxOnService; t.PricesIncludeTax = req.PricesIncludeTax;
            t.VodafoneCashNumber = req.VodafoneCashNumber?.Trim();
            t.InstaPayAddress = req.InstaPayAddress?.Trim();
            t.PaymentAccountName = req.PaymentAccountName?.Trim();
            t.StoreEnabled = req.StoreEnabled; t.StoreOpen = req.StoreOpen;
            t.StoreTagline = req.StoreTagline?.Trim(); t.StoreBranchId = req.StoreBranchId;
            t.AutoApproveOnlineOrders = req.AutoApproveOnlineOrders;
            t.StartBeforePaymentVerified = req.StartBeforePaymentVerified;
            t.MaxDiscountPercentWithoutSupervisor = req.MaxDiscountPercentWithoutSupervisor;
            await db.SaveChangesAsync(ct);
            states.Invalidate(t.Id);
            return Results.Ok(new { saved = true });
        }).RequirePermission(Permission.SettingsManage);

        // ───────── Reports & Fraud Detection ─────────
        g.MapGet("/reports/dashboard", async (AppDbContext db, CancellationToken ct) =>
        {
            var since = DateTime.UtcNow.Date.AddDays(-7);
            var orders = await db.Orders.AsNoTracking().Include(o => o.Lines).Include(o => o.Payments)
                .Where(o => o.CreatedUtc >= since).ToListAsync(ct);

            var active = orders.Where(o => o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected).ToList();
            var today = DateTime.UtcNow.Date;
            var todayOrders = active.Where(o => o.CreatedUtc >= today).ToList();

            decimal todaySales = todayOrders.Sum(o => o.Total);
            int todayCount = todayOrders.Count;
            decimal avgTicket = todayCount > 0 ? Math.Round(todaySales / todayCount, 2) : 0m;
            int pendingApprovals = orders.Count(o => o.Status == OrderStatus.PendingApproval);
            int pendingTransfers = orders.Count(o => o.PaymentStatus == PaymentStatus.AwaitingVerification);

            var topItems = active.SelectMany(o => o.Lines).Where(l => !l.IsVoided)
                .GroupBy(l => l.Name)
                .Select(gr => new { name = gr.Key, qty = gr.Sum(x => x.Quantity), revenue = gr.Sum(x => x.Value) })
                .OrderByDescending(x => x.revenue).Take(6).ToList();

            var paymentBreakdown = active.SelectMany(o => o.Payments).Where(p => p.Status == PaymentRecordStatus.Verified)
                .GroupBy(p => p.Method.ToString())
                .Select(gr => new { method = gr.Key, amount = gr.Sum(x => x.Amount) }).ToList();

            var dailySeries = Enumerable.Range(0, 7).Select(i =>
            {
                var d = since.AddDays(i + 1);
                var daySales = active.Where(o => o.CreatedUtc >= d && o.CreatedUtc < d.AddDays(1)).Sum(o => o.Total);
                return new { label = d.ToString("MM/dd"), value = daySales };
            }).ToList();

            return Results.Ok(new { todaySales, todayCount, avgTicket, pendingApprovals, pendingTransfers, topItems, paymentBreakdown, dailySeries });
        }).RequirePermission(Permission.ReportsView);

        g.MapGet("/reports/analytics", async (DateTime? from, DateTime? to, Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var endUtc = (to ?? DateTime.UtcNow).ToUniversalTime();
            var startUtc = (from ?? DateTime.UtcNow.Date.AddDays(-30)).ToUniversalTime();
            if (startUtc > endUtc) startUtc = endUtc.Date;

            var branches = await db.Branches.AsNoTracking().OrderBy(b => b.Name).ToListAsync(ct);

            var orderQuery = db.Orders.AsNoTracking()
                .Include(o => o.Lines)
                .Include(o => o.Payments)
                .Where(o => o.CreatedUtc >= startUtc && o.CreatedUtc <= endUtc);
            if (branchId.HasValue) orderQuery = orderQuery.Where(o => o.BranchId == branchId.Value);

            var orders = await orderQuery.ToListAsync(ct);
            var active = orders.Where(o => o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected).ToList();

            var expQuery = db.ShiftExpenses.AsNoTracking()
                .Where(e => e.CreatedUtc >= startUtc && e.CreatedUtc <= endUtc);
            if (branchId.HasValue) expQuery = expQuery.Where(e => e.BranchId == branchId.Value);
            var expenses = await expQuery.ToListAsync(ct);

            decimal OrderNetRevenue(Order o) => Math.Max(0m, o.Total - o.RefundedAmount);

            decimal totalRevenue = active.Sum(OrderNetRevenue);
            decimal totalExpenses = expenses.Sum(e => e.Amount);
            decimal netProfit = totalRevenue - totalExpenses;
            decimal profitMarginPercent = totalRevenue > 0 ? Math.Round(netProfit / totalRevenue * 100m, 1) : 0m;
            int totalInvoices = active.Count;
            decimal avgTicket = totalInvoices > 0 ? Math.Round(totalRevenue / totalInvoices, 2) : 0m;

            var branchById = branches.ToDictionary(b => b.Id);
            bool IsRestaurantKind(BranchKind k) => k is BranchKind.Restaurant or BranchKind.Cafe or BranchKind.Patisserie;

            decimal restaurantRevenue = active
                .Where(o => branchById.TryGetValue(o.BranchId, out var b) && IsRestaurantKind(b.Kind))
                .Sum(OrderNetRevenue);
            decimal retailRevenue = totalRevenue - restaurantRevenue;

            int dineInOrders = active.Count(o => o.Type == OrderType.DineIn);
            int takeawayOrders = active.Count(o => o.Type == OrderType.Takeaway);
            int deliveryOrders = active.Count(o => o.Type == OrderType.Delivery);

            int pendingApprovals = await db.Orders.AsNoTracking().CountAsync(o => o.Status == OrderStatus.PendingApproval, ct);
            int pendingTransfers = await db.Orders.AsNoTracking().CountAsync(o => o.PaymentStatus == PaymentStatus.AwaitingVerification, ct);

            var dayStart = startUtc.Date;
            var dayEnd = endUtc.Date;
            int totalDays = Math.Clamp((int)(dayEnd - dayStart).TotalDays + 1, 1, 120);
            if ((dayEnd - dayStart).TotalDays + 1 > 120)
                dayStart = dayEnd.AddDays(-119);

            var dailyTrend = Enumerable.Range(0, totalDays).Select(i =>
            {
                var d = dayStart.AddDays(i);
                var next = d.AddDays(1);
                var dayOrders = active.Where(o => o.CreatedUtc >= d && o.CreatedUtc < next).ToList();
                var rev = dayOrders.Sum(OrderNetRevenue);
                var exp = expenses.Where(e => e.CreatedUtc >= d && e.CreatedUtc < next).Sum(e => e.Amount);
                return new
                {
                    date = d.ToString("MM/dd"),
                    revenue = rev,
                    expenses = exp,
                    netProfit = rev - exp,
                    ordersCount = dayOrders.Count
                };
            }).ToList();

            var branchBreakdown = branches.Select(b =>
            {
                var bOrders = active.Where(o => o.BranchId == b.Id).ToList();
                var rev = bOrders.Sum(OrderNetRevenue);
                var exp = expenses.Where(e => e.BranchId == b.Id).Sum(e => e.Amount);
                var profit = rev - exp;
                var margin = rev > 0 ? Math.Round(profit / rev * 100m, 1) : 0m;
                return new
                {
                    branchId = b.Id,
                    branchName = b.Name,
                    branchKind = b.Kind.ToString(),
                    revenue = rev,
                    expenses = exp,
                    netProfit = profit,
                    profitMarginPercent = margin,
                    totalInvoices = bOrders.Count
                };
            }).OrderByDescending(x => x.revenue).ToList();

            var topProducts = active.SelectMany(o => o.Lines).Where(l => !l.IsVoided)
                .GroupBy(l => l.Name)
                .Select(gr => new { name = gr.Key, qty = gr.Sum(x => x.Quantity), revenue = gr.Sum(x => x.Value) })
                .OrderByDescending(x => x.revenue).Take(10).ToList();

            var paymentBreakdown = active.SelectMany(o => o.Payments).Where(p => p.Status == PaymentRecordStatus.Verified)
                .GroupBy(p => p.Method.ToString())
                .Select(gr => new { method = gr.Key, amount = gr.Sum(x => x.Amount) })
                .OrderByDescending(x => x.amount).ToList();

            var expenseBreakdown = expenses
                .GroupBy(e => string.IsNullOrWhiteSpace(e.Category) ? "مصروفات عامة" : e.Category)
                .Select(gr => new { category = gr.Key, amount = gr.Sum(x => x.Amount) })
                .OrderByDescending(x => x.amount).ToList();

            return Results.Ok(new
            {
                totalRevenue,
                totalExpenses,
                netProfit,
                profitMarginPercent,
                restaurantRevenue,
                retailRevenue,
                totalInvoices,
                avgTicket,
                dineInOrders,
                takeawayOrders,
                deliveryOrders,
                pendingApprovals,
                pendingTransfers,
                dailyTrend,
                branchBreakdown,
                topProducts,
                paymentBreakdown,
                expenseBreakdown
            });
        }).RequirePermission(Permission.ReportsView);

        g.MapGet("/reports/advanced", async (AppDbContext db, CancellationToken ct) =>
        {
            var orders = await db.Orders.AsNoTracking().Include(o => o.Lines).ToListAsync(ct);
            var recipes = await db.RecipeLines.AsNoTracking().ToListAsync(ct);
            var stocks = await db.StockItems.AsNoTracking().ToDictionaryAsync(s => s.Id, ct);
            var users = await db.Users.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName, ct);
            var drawers = await db.AuditLogs.AsNoTracking().Where(a => a.Action == "DrawerOpenNoSale").ToListAsync(ct);

            var costByMenuItem = recipes.GroupBy(r => r.MenuItemId).ToDictionary(
                gr => gr.Key,
                gr => gr.Sum(l => stocks.TryGetValue(l.StockItemId, out var s) ? s.CostPerUnit * l.Quantity : 0m));

            var nonCancelled = orders.Where(o => o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected).ToList();
            var itemProfit = nonCancelled.SelectMany(o => o.Lines).Where(l => !l.IsVoided)
                .GroupBy(l => new { l.MenuItemId, l.Name })
                .Select(gr =>
                {
                    decimal qty = gr.Sum(x => x.Quantity);
                    decimal rev = gr.Sum(x => x.Value);
                    decimal unitCost = costByMenuItem.GetValueOrDefault(gr.Key.MenuItemId);
                    decimal cost = Math.Round(unitCost * qty, 2);
                    return new { name = gr.Key.Name, qty, revenue = rev, cost, profit = rev - cost };
                }).OrderByDescending(x => x.profit).Take(10).ToList();

            var cashierStats = orders.Where(o => o.CreatedByUserId.HasValue)
                .GroupBy(o => o.CreatedByUserId!.Value)
                .Select(gr =>
                {
                    int total = gr.Count();
                    int cancelled = gr.Count(o => o.Status == OrderStatus.Cancelled);
                    int refunded = gr.Count(o => o.RefundedAmount > 0);
                    int discounted = gr.Count(o => o.Discount > 0);
                    int drawerNoSale = drawers.Count(d => d.UserId == gr.Key.ToString());
                    decimal cancelRate = total > 0 ? Math.Round(cancelled * 100m / total, 1) : 0m;
                    return new
                    {
                        userId = gr.Key,
                        name = users.GetValueOrDefault(gr.Key, "Staff"),
                        totalOrders = total, cancelled, refunded, discounted, drawerNoSale, cancelRate,
                        flagged = cancelRate >= 15m || drawerNoSale >= 3 || refunded >= 3
                    };
                }).ToList();

            var peakHours = nonCancelled.GroupBy(o => o.CreatedUtc.AddHours(2).Hour)
                .OrderBy(gr => gr.Key)
                .Select(gr => new { hour = $"{gr.Key:00}:00", count = gr.Count(), sales = gr.Sum(x => x.Total) }).ToList();

            return Results.Ok(new { itemProfit, cashierStats, peakHours });
        }).RequirePermission(Permission.ReportsView).RequireFeature(Features.AdvancedReports);

        // ───────── Audit Log & Chain Verify ─────────
        g.MapGet("/audit", async (string? action, string? entity, int? page, int? pageSize, AppDbContext db, CancellationToken ct) =>
        {
            int p = Math.Max(1, page ?? 1);
            int ps = Math.Clamp(pageSize ?? 40, 1, 200);
            var q = db.AuditLogs.AsNoTracking().AsQueryable();
            if (!string.IsNullOrWhiteSpace(action)) q = q.Where(a => a.Action == action);
            if (!string.IsNullOrWhiteSpace(entity)) q = q.Where(a => a.Entity == entity);
            var total = await q.CountAsync(ct);
            var items = await q.OrderByDescending(a => a.Seq).Skip((p - 1) * ps).Take(ps).ToListAsync(ct);
            return Results.Ok(new { total, page = p, pageSize = ps, items });
        }).RequirePermission(Permission.AuditView);

        g.MapPost("/audit/verify", async (ICurrentContext current, AuditVerifierService verifier, CancellationToken ct) =>
            Results.Ok(await verifier.VerifyChainAsync(current.TenantId!.Value, ct)))
            .RequirePermission(Permission.AuditView);

        g.MapGet("/audit/invoices", async (Guid? branchId, AppDbContext db, CancellationToken ct) =>
        {
            var q = db.Orders.AsNoTracking().Include(o => o.Refunds).AsQueryable();
            if (branchId.HasValue) q = q.Where(o => o.BranchId == branchId.Value);
            var flagged = await q.Where(o =>
                    o.Status == OrderStatus.Cancelled ||
                    o.Status == OrderStatus.Rejected ||
                    o.RefundedAmount > 0 ||
                    o.Discount > 0)
                .OrderByDescending(o => o.CreatedUtc)
                .Take(150)
                .ToListAsync(ct);

            var branches = await db.Branches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name, ct);
            var users = await db.Users.AsNoTracking().ToDictionaryAsync(u => u.Id, u => u.FullName, ct);

            var rows = flagged.Select(o =>
            {
                string actionType = o.Status is OrderStatus.Cancelled or OrderStatus.Rejected
                    ? "Deleted"
                    : o.RefundedAmount > 0 ? "Refunded" : "Discounted";
                decimal valueBefore = o.Total + o.Discount;
                decimal valueAfter = o.Status is OrderStatus.Cancelled or OrderStatus.Rejected ? 0m : Math.Max(0m, o.Total - o.RefundedAmount);
                string? reason = o.CancelReason ?? o.Refunds.FirstOrDefault()?.Reason ?? o.DiscountReason;
                return new
                {
                    o.Id, o.Number, o.BranchId,
                    branchName = branches.GetValueOrDefault(o.BranchId, ""),
                    actionType,
                    valueBefore,
                    valueAfter,
                    refundedAmount = o.RefundedAmount,
                    discountAmount = o.Discount,
                    reason,
                    userName = o.CreatedByUserId is { } uid ? users.GetValueOrDefault(uid, "Staff") : "Online/QR",
                    approvedBy = o.DiscountApprovedBy is { } aid ? users.GetValueOrDefault(aid) : null,
                    createdUtc = o.CreatedUtc
                };
            }).ToList();

            var drawersCount = await db.AuditLogs.AsNoTracking().CountAsync(a => a.Action == "DrawerOpenNoSale", ct);
            return Results.Ok(new { rows, drawersCount });
        }).RequirePermission(Permission.AuditView);

        g.MapGet("/settings/export", async (AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            var tid = current.TenantId!.Value;
            var tenant = await db.Tenants.AsNoTracking().FirstAsync(t => t.Id == tid, ct);
            var branches = await db.Branches.AsNoTracking().ToListAsync(ct);
            var posStations = await db.PosStations.AsNoTracking().ToListAsync(ct);
            var categories = await db.MenuCategories.AsNoTracking().ToListAsync(ct);
            var menuItems = await db.MenuItems.AsNoTracking().ToListAsync(ct);
            var stockItems = await db.StockItems.AsNoTracking().ToListAsync(ct);
            var coupons = await db.Coupons.AsNoTracking().ToListAsync(ct);
            var suppliers = await db.Suppliers.AsNoTracking().ToListAsync(ct);
            var customers = await db.Customers.AsNoTracking().ToListAsync(ct);

            db.Audit("ExportBackup", "Tenant", tid.ToString(), "Exported full company data backup JSON");
            await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                exportedAtUtc = DateTime.UtcNow,
                company = new { tenant.Code, tenant.Name, tenant.Phone, tenant.ServicePercent, tenant.TaxPercent, tenant.PricesIncludeTax },
                counts = new { branches = branches.Count, posStations = posStations.Count, categories = categories.Count, menuItems = menuItems.Count, stockItems = stockItems.Count, coupons = coupons.Count, suppliers = suppliers.Count, customers = customers.Count },
                branches, posStations, categories, menuItems, stockItems, coupons, suppliers, customers
            });
        }).RequirePermission(Permission.SettingsManage);
    }

    public static int DeterministicTableCode(Guid tableId)
    {
        Span<byte> bytes = stackalloc byte[16];
        tableId.TryWriteBytes(bytes);
        uint hash = 2166136261u;
        foreach (byte b in bytes) { hash ^= b; hash *= 16777619u; }
        return (int)(hash & 0x3FFFFFFF) + 1;
    }

    private static async Task CreateBranchStaffIfProvidedAsync(AppDbContext db, TenantState state, Branch branch, BranchReq req, CancellationToken ct)
    {
        async Task AddAccountAsync(string? uname, string? pass, string role, string suffix)
        {
            if (string.IsNullOrWhiteSpace(uname) || string.IsNullOrWhiteSpace(pass)) return;
            Entitlements.EnsureCanAdd(await db.Users.CountAsync(ct), state.Plan.MaxUsers, "users");
            var norm = uname.Trim().ToUpperInvariant();
            if (await db.Users.AnyAsync(u => u.NormalizedUserName == norm, ct))
                throw AppException.Conflict("username_taken", $"Username '{uname}' already exists.");
            if (pass.Length < 4 || pass.Length > 128)
                throw AppException.BadRequest("weak_password", "Password must be between 4 and 128 characters.");

            var u = new User
            {
                UserName = uname.Trim(),
                NormalizedUserName = norm,
                FullName = $"{branch.Name} ({suffix})",
                Role = role,
                PasswordHash = SecretHasher.Hash(pass),
                IsActive = true,
                MustChangePassword = false
            };
            db.Users.Add(u);
            db.UserBranches.Add(new UserBranch { UserId = u.Id, BranchId = branch.Id });
        }

        await AddAccountAsync(req.CashierUserName, req.CashierPassword, Roles.Cashier, "كاشير");
        await AddAccountAsync(req.KitchenUserName, req.KitchenPassword, Roles.Kitchen, "مطبخ");
    }

    private static async Task<decimal> ComputeExpectedCashAsync(AppDbContext db, Shift shift, CancellationToken ct)
    {
        var payments = await db.Payments.AsNoTracking().Where(p => p.ShiftId == shift.Id && p.Status == PaymentRecordStatus.Verified).ToListAsync(ct);
        var refunds = await db.Refunds.AsNoTracking().Where(r => r.ShiftId == shift.Id).ToListAsync(ct);
        decimal expensesTotal = await db.ShiftExpenses.AsNoTracking().Where(e => e.ShiftId == shift.Id).SumAsync(e => e.Amount, ct);
        decimal cashIn = payments.Where(p => p.Method == PaymentMethod.Cash).Sum(p => p.Amount);
        decimal cashRef = refunds.Where(r => r.Method == PaymentMethod.Cash).Sum(r => r.Amount);
        return shift.OpeningCash + cashIn - cashRef - expensesTotal;
    }

    private sealed record ShiftReportDto(object shift, object summary, List<ShiftExpense> expenses, object orders);

    private static async Task<ShiftReportDto> BuildShiftReportAsync(AppDbContext db, Shift shift, CancellationToken ct)
    {
        var payments = await db.Payments.AsNoTracking().Where(p => p.ShiftId == shift.Id && p.Status == PaymentRecordStatus.Verified).ToListAsync(ct);
        var refunds = await db.Refunds.AsNoTracking().Where(r => r.ShiftId == shift.Id).ToListAsync(ct);
        var expenses = await db.ShiftExpenses.AsNoTracking().Where(e => e.ShiftId == shift.Id).OrderByDescending(e => e.CreatedUtc).ToListAsync(ct);

        var branchName = await db.Branches.AsNoTracking().Where(b => b.Id == shift.BranchId).Select(b => b.Name).FirstOrDefaultAsync(ct) ?? "";
        var stationName = shift.PosStationId is { } sid
            ? await db.PosStations.AsNoTracking().Where(s => s.Id == sid).Select(s => s.Name).FirstOrDefaultAsync(ct)
            : null;
        var userName = await db.Users.AsNoTracking().Where(u => u.Id == shift.UserId).Select(u => u.FullName).FirstOrDefaultAsync(ct) ?? "Staff";
        var closedByName = shift.ClosedByUserId is { } cid
            ? await db.Users.AsNoTracking().Where(u => u.Id == cid).Select(u => u.FullName).FirstOrDefaultAsync(ct)
            : null;

        var orderIds = payments.Select(p => p.OrderId).Distinct().ToList();
        var ordersRaw = orderIds.Count == 0
            ? []
            : await db.Orders.AsNoTracking()
                .Where(o => orderIds.Contains(o.Id))
                .OrderByDescending(o => o.CreatedUtc)
                .Select(o => new { o.Id, o.Number, o.Type, o.TableId, o.Total, o.PaidAmount, o.CreatedUtc })
                .ToListAsync(ct);

        var methodsByOrder = payments.GroupBy(p => p.OrderId)
            .ToDictionary(gr => gr.Key, gr => gr.Select(p => p.Method.ToString()).Distinct().ToArray());

        var orders = ordersRaw.Select(o => new
        {
            o.Id, o.Number, o.Type, o.TableId, o.Total, o.PaidAmount, o.CreatedUtc,
            methods = methodsByOrder.GetValueOrDefault(o.Id) ?? []
        }).ToList();

        decimal cashIn = payments.Where(p => p.Method == PaymentMethod.Cash).Sum(p => p.Amount);
        decimal card = payments.Where(p => p.Method == PaymentMethod.Card).Sum(p => p.Amount);
        decimal vf = payments.Where(p => p.Method == PaymentMethod.VodafoneCash).Sum(p => p.Amount);
        decimal ip = payments.Where(p => p.Method == PaymentMethod.InstaPay).Sum(p => p.Amount);
        decimal cashRef = refunds.Where(r => r.Method == PaymentMethod.Cash).Sum(r => r.Amount);
        decimal expensesTotal = expenses.Sum(e => e.Amount);
        decimal expectedCash = shift.OpeningCash + cashIn - cashRef - expensesTotal;
        int ordersCount = orderIds.Count;

        var drawerOpensCount = await db.AuditLogs.AsNoTracking()
            .CountAsync(a => a.Action == "DrawerOpenNoSale" && a.EntityId == shift.UserId.ToString() &&
                a.CreatedUtc >= shift.OpenedUtc && (shift.ClosedUtc == null || a.CreatedUtc <= shift.ClosedUtc), ct);

        var enrichedShift = new
        {
            shift.Id, shift.BranchId, branchName,
            shift.PosStationId, stationName,
            shift.UserId, userName,
            shift.Status, shift.OpenedUtc, shift.ClosedUtc, shift.ClosedByUserId, closedByName,
            shift.IsForceClosed, shift.IsReconciled,
            shift.OpeningCash, shift.CountedCash, expectedCash = shift.ExpectedCash ?? expectedCash,
            shift.Variance, shift.Notes
        };

        var summary = new
        {
            cashIn, card, vodafoneCash = vf, instaPay = ip,
            cashRefunds = cashRef, expensesTotal, expectedCash,
            totalSales = cashIn + card + vf + ip,
            ordersCount,
            drawerOpensCount
        };
        return new ShiftReportDto(enrichedShift, summary, expenses, orders);
    }
}
