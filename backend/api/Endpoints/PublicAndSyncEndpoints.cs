using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Api.Services;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Endpoints;

public sealed record PublicOrderLineReq(Guid MenuItemId, decimal Quantity, string? Notes = null);
public sealed record PublicQrOrderReq(List<PublicOrderLineReq> Lines, PaymentMethod PaymentMethod, string? PaymentReference, string? Notes);
public sealed record PublicStoreOrderReq(
    OrderType Type, string CustomerName, string Phone, string? Address, Guid? DeliveryZoneId,
    List<PublicOrderLineReq> Lines, PaymentMethod PaymentMethod, string? PaymentReference, string? Notes);

public sealed record ActivateDeviceReq(string CompanyCode, string ActivationCode);

public static class PublicAndSyncEndpoints
{
    public static void MapPublicAndSyncEndpoints(this WebApplication app)
    {
        // ───────── Public QR Menu ─────────
        var pub = app.MapGroup("/api/public");

        pub.MapGet("/qr/{companyCode}/{tableCode:int}", async (string companyCode, int tableCode, string k,
            AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var tenant = await ResolvePublicTenantAsync(companyCode, Features.QrMenu, db, current, states, ct);
            var table = await ResolveQrTableAsync(tenant, tableCode, k, db, ct);

            var categories = await db.MenuCategories.AsNoTracking().Where(c => c.IsActive).OrderBy(c => c.SortOrder)
                .Select(c => new { c.Id, c.Name, c.NameEn }).ToListAsync(ct);
            var items = await db.MenuItems.AsNoTracking().Where(i => i.IsActive && i.IsAvailable)
                .OrderBy(i => i.Name)
                .Select(i => new { i.Id, i.CategoryId, i.Name, i.NameEn, i.Description, i.Price, i.ImageUrl }).ToListAsync(ct);

            var activeOrders = await db.Orders.AsNoTracking().Include(o => o.Lines)
                .Where(o => o.TableId == table.Id && o.Status != OrderStatus.Completed && o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Rejected)
                .OrderByDescending(o => o.CreatedUtc)
                .Select(o => new
                {
                    o.Number, o.Status, o.PaymentStatus, o.Total, o.CreatedUtc,
                    lines = o.Lines.Select(l => new { l.Name, l.Quantity, l.Value })
                }).ToListAsync(ct);

            return Results.Ok(new
            {
                company = new { tenant.Code, tenant.Name, tenant.LogoUrl, tenant.VodafoneCashNumber, tenant.InstaPayAddress, tenant.PaymentAccountName },
                pricing = new { tenant.ServicePercent, tenant.TaxPercent, tenant.TaxOnService, tenant.PricesIncludeTax },
                table = new { table.Id, table.Name, table.Section },
                categories,
                items,
                activeOrders
            });
        });

        pub.MapPost("/qr/{companyCode}/{tableCode:int}/order", async (string companyCode, int tableCode, string k, PublicQrOrderReq req,
            AppDbContext db, ICurrentContext current, ITenantStateService states, OrderService orders, CancellationToken ct) =>
        {
            var tenant = await ResolvePublicTenantAsync(companyCode, Features.QrMenu, db, current, states, ct);
            var table = await ResolveQrTableAsync(tenant, tableCode, k, db, ct);

            var paymentReqs = req.PaymentMethod is PaymentMethod.VodafoneCash or PaymentMethod.InstaPay
                ? new List<AddPaymentReq> { new(req.PaymentMethod, 1_000_000m, req.PaymentReference) } // Amount clamped to order total in OrderService
                : null;

            var createReq = new CreateOrderReq(
                BranchId: table.BranchId,
                Source: OrderSource.QrMenu,
                Type: OrderType.DineIn,
                Lines: req.Lines.Select(l => new OrderLineReq(l.MenuItemId, l.Quantity, l.Notes)).ToList(),
                TableId: table.Id,
                Notes: req.Notes,
                Payments: paymentReqs);

            var order = await orders.CreateOrderAsync(tenant, createReq, ct);
            return Results.Created($"/api/public/store/{tenant.Code}/track/{order.TrackingCode}",
                new { order.Number, order.TrackingCode, order.Status, order.PaymentStatus, order.Total });
        });

        // ───────── Public Online Storefront ─────────
        pub.MapGet("/store/{companyCode}", async (string companyCode, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var tenant = await ResolvePublicTenantAsync(companyCode, Features.OnlineStore, db, current, states, ct);
            if (!tenant.StoreEnabled) throw AppException.NotFound("Online store");

            var categories = await db.MenuCategories.AsNoTracking().Where(c => c.IsActive).OrderBy(c => c.SortOrder)
                .Select(c => new { c.Id, c.Name, c.NameEn }).ToListAsync(ct);
            var items = await db.MenuItems.AsNoTracking().Where(i => i.IsActive && i.IsAvailable)
                .OrderBy(i => i.Name)
                .Select(i => new { i.Id, i.CategoryId, i.Name, i.NameEn, i.Description, i.Price, i.ImageUrl }).ToListAsync(ct);
            var zones = await db.DeliveryZones.AsNoTracking().Where(z => z.IsActive).OrderBy(z => z.Fee)
                .Select(z => new { z.Id, z.Name, z.Fee, z.MinOrder }).ToListAsync(ct);

            return Results.Ok(new
            {
                company = new
                {
                    tenant.Code, tenant.Name, tenant.Phone, tenant.LogoUrl, tenant.StoreTagline, tenant.StoreOpen,
                    tenant.VodafoneCashNumber, tenant.InstaPayAddress, tenant.PaymentAccountName
                },
                pricing = new { tenant.ServicePercent, tenant.TaxPercent, tenant.TaxOnService, tenant.PricesIncludeTax },
                categories,
                items,
                zones
            });
        });

        pub.MapPost("/store/{companyCode}/order", async (string companyCode, PublicStoreOrderReq req,
            AppDbContext db, ICurrentContext current, ITenantStateService states, OrderService orders, CancellationToken ct) =>
        {
            var tenant = await ResolvePublicTenantAsync(companyCode, Features.OnlineStore, db, current, states, ct);
            if (!tenant.StoreEnabled || !tenant.StoreOpen)
                throw AppException.BadRequest("store_closed", "Online ordering is currently closed.");
            if (req.Type == OrderType.DineIn)
                throw AppException.BadRequest("invalid_type", "Online store supports Delivery or Takeaway only.");
            if (string.IsNullOrWhiteSpace(req.CustomerName) || string.IsNullOrWhiteSpace(req.Phone))
                throw AppException.BadRequest("customer_required", "Name and phone are required.");
            if (req.Type == OrderType.Delivery && string.IsNullOrWhiteSpace(req.Address))
                throw AppException.BadRequest("address_required", "Delivery address is required.");

            var branchId = tenant.StoreBranchId ?? await db.Branches.Where(b => b.IsActive).Select(b => b.Id).FirstAsync(ct);
            var paymentReqs = req.PaymentMethod is PaymentMethod.VodafoneCash or PaymentMethod.InstaPay
                ? new List<AddPaymentReq> { new(req.PaymentMethod, 1_000_000m, req.PaymentReference) }
                : null;

            var createReq = new CreateOrderReq(
                BranchId: branchId,
                Source: OrderSource.OnlineWeb,
                Type: req.Type,
                Lines: req.Lines.Select(l => new OrderLineReq(l.MenuItemId, l.Quantity, l.Notes)).ToList(),
                CustomerName: req.CustomerName,
                Phone: req.Phone,
                Address: req.Address,
                DeliveryZoneId: req.DeliveryZoneId,
                Notes: req.Notes,
                Payments: paymentReqs);

            var order = await orders.CreateOrderAsync(tenant, createReq, ct);
            return Results.Created($"/api/public/store/{tenant.Code}/track/{order.TrackingCode}",
                new { order.Number, order.TrackingCode, order.Status, order.PaymentStatus, order.Total });
        });

        pub.MapGet("/store/{companyCode}/track/{trackingCode}", async (string companyCode, string trackingCode,
            AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var code = CompanyCode.Normalize(companyCode);
            var state = await states.GetByCodeAsync(code, ct) ?? throw AppException.NotFound("Store");
            current.SetTenant(state.Id);

            var order = await db.Orders.AsNoTracking().Include(o => o.Lines)
                .FirstOrDefaultAsync(o => o.TrackingCode == trackingCode.Trim().ToUpperInvariant(), ct)
                ?? throw AppException.NotFound("Order");

            return Results.Ok(new
            {
                order.Number, order.TrackingCode, order.Type, order.Status, order.PaymentStatus,
                order.Subtotal, order.DeliveryFee, order.Tax, order.Service, order.Total,
                order.CreatedUtc, order.ApprovedUtc, order.SentToKitchenUtc, order.ReadyUtc, order.CompletedUtc,
                lines = order.Lines.Select(l => new { l.Name, l.Quantity, l.Value })
            });
        });

        // ───────── Offline / Hybrid Device Sync ─────────
        var sync = app.MapGroup("/api/sync");

        sync.MapPost("/activate", async (ActivateDeviceReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, AppSecrets secrets, CancellationToken ct) =>
        {
            var code = CompanyCode.Normalize(req.CompanyCode);
            var state = await states.GetByCodeAsync(code, ct) ?? throw AppException.Unauthorized("invalid_activation", "Invalid company or activation code.");
            if (!state.CanOperate) throw AppException.PaymentRequired();

            current.SetTenant(state.Id);
            var hash = JwtService.HashToken(req.ActivationCode.Trim());
            var dev = await db.Devices.FirstOrDefaultAsync(d => d.ActivationCodeHash == hash && !d.IsRevoked, ct);
            if (dev is null || dev.ActivationExpiresUtc < DateTime.UtcNow)
                throw AppException.Unauthorized("invalid_activation", "Invalid or expired activation code.");

            var rawApiKey = "dkey_" + JwtService.GenerateOpaqueToken();
            dev.ApiKeyHash = JwtService.HashToken(rawApiKey);
            dev.ActivationCodeHash = null;
            dev.IsActivated = true;
            dev.LastSyncUtc = DateTime.UtcNow;

            var lic = IssueDeviceLicense(dev, state, secrets);
            dev.LastLicenseIssuedUtc = DateTime.UtcNow;
            db.Audit("ActivateDevice", "DeviceRegistration", dev.Id.ToString(), $"Activated {dev.Name}");
            await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                deviceId = dev.Id, tenantId = state.Id, branchId = dev.BranchId,
                shortCode = dev.ShortCode, apiKey = rawApiKey,
                publicKeySpki = secrets.License.PublicKeySpki,
                licenseToken = lic
            });
        });

        sync.MapPost("/license", async (HttpContext ctx, AppDbContext db, ICurrentContext current, ITenantStateService states, AppSecrets secrets, CancellationToken ct) =>
        {
            var (dev, state) = await AuthenticateDeviceAsync(ctx, db, current, states, ct);
            var lic = IssueDeviceLicense(dev, state, secrets);
            dev.LastLicenseIssuedUtc = DateTime.UtcNow;
            dev.LastSyncUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { licenseToken = lic, serverUtc = DateTime.UtcNow });
        });

        sync.MapGet("/pull", async (HttpContext ctx, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var (dev, state) = await AuthenticateDeviceAsync(ctx, db, current, states, ct);
            dev.LastSyncUtc = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                serverUtc = DateTime.UtcNow,
                tenant = new { state.Id, state.Code, state.Name },
                categories = await db.MenuCategories.AsNoTracking().ToListAsync(ct),
                items = await db.MenuItems.AsNoTracking().ToListAsync(ct),
                tables = await db.Tables.AsNoTracking().Where(t => t.BranchId == dev.BranchId).ToListAsync(ct),
                users = await db.Users.AsNoTracking().Where(u => u.IsActive).Select(u => new { u.Id, u.UserName, u.FullName, u.Role, u.PinHash, u.PasswordHash }).ToListAsync(ct)
            });
        });
    }

    private static async Task<Tenant> ResolvePublicTenantAsync(string companyCode, string requiredFeature,
        AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct)
    {
        var code = CompanyCode.Normalize(companyCode);
        var state = await states.GetByCodeAsync(code, ct) ?? throw AppException.NotFound("Company");
        if (!state.CanOperate) throw AppException.PaymentRequired();
        state.Entitlements.Require(requiredFeature);
        current.SetTenant(state.Id);
        return await db.Tenants.AsNoTracking().FirstAsync(t => t.Id == state.Id, ct);
    }

    private static async Task<DiningTable> ResolveQrTableAsync(Tenant tenant, int tableCode, string token, AppDbContext db, CancellationToken ct)
    {
        var claims = QrToken.Verify(token, tenant.QrSecret, tenant.QrVersion)
            ?? throw AppException.Forbidden("invalid_qr", "Invalid or expired QR token.");
        if (claims.TenantId != tenant.Id.ToString("N") || claims.TableId != tableCode)
            throw AppException.Forbidden("invalid_qr", "QR token does not match this table.");

        var tables = await db.Tables.AsNoTracking().Where(t => t.IsActive).ToListAsync(ct);
        return tables.FirstOrDefault(t => OperationsEndpoints.DeterministicTableCode(t.Id) == tableCode)
            ?? throw AppException.NotFound("Table");
    }

    private static string IssueDeviceLicense(DeviceRegistration dev, TenantState state, AppSecrets secrets)
    {
        var now = DateTime.UtcNow;
        var validUntil = LicenseTerms.ComputeValidUntil(state.EndUtc, 7, now, 14);
        var payload = new LicensePayload(
            state.Id.ToString("N"), dev.Id.ToString("N"), state.PlanKey,
            Features.All.Where(state.Entitlements.Has).ToArray(), now, validUntil, secrets.License.KeyId);
        return LicenseSigner.Sign(payload, secrets.License.PrivateKeyPkcs8);
    }

    private static async Task<(DeviceRegistration Device, TenantState State)> AuthenticateDeviceAsync(
        HttpContext ctx, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct)
    {
        var rawKey = ctx.Request.Headers["X-Api-Key"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(rawKey)) throw AppException.Unauthorized("missing_api_key", "X-Api-Key header is required.");
        var hash = JwtService.HashToken(rawKey.Trim());
        var dev = await db.Devices.IgnoreQueryFilters().FirstOrDefaultAsync(d => d.ApiKeyHash == hash && !d.IsDeleted, ct)
            ?? throw AppException.Unauthorized("invalid_api_key", "Unknown device.");
        if (!dev.IsActivated || dev.IsRevoked) throw AppException.Forbidden("device_revoked", "Device is revoked.");

        current.SetTenant(dev.TenantId);
        var state = await states.GetAsync(dev.TenantId, ct) ?? throw AppException.PaymentRequired();
        if (!state.CanOperate) throw AppException.PaymentRequired();
        return (dev, state);
    }
}
