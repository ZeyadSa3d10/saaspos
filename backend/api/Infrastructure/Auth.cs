using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Services;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Infrastructure;

public sealed class JwtService(JwtOptions opts, AppSecrets secrets)
{
    private readonly SymmetricSecurityKey _key = new(Encoding.UTF8.GetBytes(secrets.JwtKey));

    public string IssueTenantAccess(User user, IReadOnlySet<string> perms, IReadOnlyList<Guid> branchIds,
        Guid? impersonatedBy = null)
    {
        var claims = new List<Claim>
        {
            new(AppClaims.Subject, user.Id.ToString()),
            new(AppClaims.Realm, Realm.Tenant),
            new(AppClaims.TenantId, user.TenantId.ToString()),
            new(AppClaims.UserName, user.UserName),
            new(AppClaims.FullName, user.FullName),
            new(AppClaims.Role, user.Role),
            new(AppClaims.SecurityStamp, user.SecurityStamp),
        };
        if (impersonatedBy is { } imp) claims.Add(new(AppClaims.ImpersonatedBy, imp.ToString()));
        foreach (var p in perms) claims.Add(new(AppClaims.Permission, p));
        foreach (var b in branchIds) claims.Add(new(AppClaims.Branch, b.ToString()));

        int mins = impersonatedBy.HasValue ? opts.ImpersonationMinutes : opts.AccessMinutes;
        return WriteToken(claims, TimeSpan.FromMinutes(mins));
    }

    public string IssuePlatformAccess(PlatformAdmin admin)
    {
        var claims = new List<Claim>
        {
            new(AppClaims.Subject, admin.Id.ToString()),
            new(AppClaims.Realm, Realm.Platform),
            new(AppClaims.UserName, admin.UserName),
            new(AppClaims.FullName, admin.FullName),
            new(AppClaims.Role, "PlatformAdmin"),
            new(AppClaims.SecurityStamp, admin.SecurityStamp),
        };
        return WriteToken(claims, TimeSpan.FromMinutes(opts.AccessMinutes));
    }

    private string WriteToken(IEnumerable<Claim> claims, TimeSpan lifetime)
    {
        var creds = new SigningCredentials(_key, SecurityAlgorithms.HmacSha256);
        var now = DateTime.UtcNow;
        var jwt = new JwtSecurityToken(
            issuer: opts.Issuer,
            audience: opts.Audience,
            claims: claims,
            notBefore: now.AddSeconds(-5),
            expires: now.Add(lifetime),
            signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(jwt);
    }

    public int AccessLifetimeSeconds(bool impersonated = false) =>
        (impersonated ? opts.ImpersonationMinutes : opts.AccessMinutes) * 60;

    public static string GenerateOpaqueToken() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(48))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static string HashToken(string raw) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();
}

/// <summary>
/// Tracks failed attempts across two keys:
/// 1) per account + IP (low free threshold = 5) so an attacker cannot brute-force from one IP
/// 2) per account globally (higher threshold = 15) so distributed attacks also throttle without locking a whole cashier too easily from one bad IP.
/// </summary>
public sealed class LoginThrottleService(AppDbContext db)
{
    private const int IpFreeAttempts = 5;
    private const int AccountFreeAttempts = 15;

    public async Task EnsureAllowedAsync(string accountKey, string? ip, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var ipKey = $"{accountKey}|ip:{ip ?? "unknown"}";
        var rows = await db.LoginFailures.AsNoTracking()
            .Where(x => x.Key == accountKey || x.Key == ipKey)
            .ToListAsync(ct);

        DateTime? lockedUntil = null;
        foreach (var r in rows)
        {
            int threshold = r.Key == accountKey ? AccountFreeAttempts : IpFreeAttempts;
            if (LoginThrottle.LockedUntil(r.Count, r.LastUtc, threshold) is { } until && until > now)
            {
                if (lockedUntil is null || until > lockedUntil) lockedUntil = until;
            }
        }

        if (lockedUntil is { } u)
        {
            int wait = Math.Max(1, (int)Math.Ceiling((u - now).TotalSeconds));
            throw AppException.TooMany(wait);
        }
    }

    public async Task RecordFailureAsync(string accountKey, string? ip, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var ipKey = $"{accountKey}|ip:{ip ?? "unknown"}";
        foreach (var k in new[] { accountKey, ipKey })
        {
            var row = await db.LoginFailures.FirstOrDefaultAsync(x => x.Key == k, ct);
            if (row is null) db.LoginFailures.Add(new LoginFailure { Key = k, Count = 1, LastUtc = now });
            else
            {
                // Reset stale counters older than 2 hours
                row.Count = (now - row.LastUtc).TotalHours > 2 ? 1 : row.Count + 1;
                row.LastUtc = now;
            }
        }
    }

    public async Task ClearAsync(string accountKey, string? ip, CancellationToken ct)
    {
        var ipKey = $"{accountKey}|ip:{ip ?? "unknown"}";
        var rows = await db.LoginFailures.Where(x => x.Key == accountKey || x.Key == ipKey).ToListAsync(ct);
        if (rows.Count > 0) db.LoginFailures.RemoveRange(rows);
    }
}

/// <summary>
/// Blocks tenant business routes when the subscription is Inactive/Expired/Suspended/Cancelled (HTTP 402),
/// while still allowing /api/auth/* (me, logout, change-password, refresh) and /api/tenant/status so the UI shows why.
/// </summary>
public sealed class SubscriptionGuardMiddleware(RequestDelegate next)
{
    public async Task Invoke(HttpContext ctx, ICurrentContext current, ITenantStateService states)
    {
        var path = ctx.Request.Path.Value ?? "";
        if (current.IsAuthenticated && current.Realm == Realm.Tenant && current.TenantId is { } tid)
        {
            bool allowEvenIfExpired =
                path.StartsWith("/api/auth/", StringComparison.OrdinalIgnoreCase) ||
                path.Equals("/api/tenant/status", StringComparison.OrdinalIgnoreCase);

            if (!allowEvenIfExpired && path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase))
            {
                var state = await states.GetAsync(tid, ctx.RequestAborted);
                if (state is null || !state.CanOperate)
                    throw AppException.PaymentRequired("subscription_inactive", "The company subscription is not active.");
            }
        }
        await next(ctx);
    }
}

public static class EndpointAuthExtensions
{
    public static TBuilder RequireTenant<TBuilder>(this TBuilder b) where TBuilder : IEndpointConventionBuilder =>
        b.RequireAuthorization("TenantOnly");

    public static TBuilder RequirePlatform<TBuilder>(this TBuilder b) where TBuilder : IEndpointConventionBuilder =>
        b.RequireAuthorization("PlatformOnly");

    public static TBuilder RequirePermission<TBuilder>(this TBuilder b, string permission) where TBuilder : IEndpointConventionBuilder =>
        b.RequireAuthorization("TenantOnly").AddEndpointFilter(async (ctx, next) =>
        {
            var cur = ctx.HttpContext.RequestServices.GetRequiredService<ICurrentContext>();
            if (!cur.Has(permission)) throw AppException.Forbidden("missing_permission", $"Permission '{permission}' is required.", new { permission });
            return await next(ctx);
        });

    public static TBuilder RequireFeature<TBuilder>(this TBuilder b, string feature) where TBuilder : IEndpointConventionBuilder =>
        b.RequireAuthorization("TenantOnly").AddEndpointFilter(async (ctx, next) =>
        {
            var cur = ctx.HttpContext.RequestServices.GetRequiredService<ICurrentContext>();
            var states = ctx.HttpContext.RequestServices.GetRequiredService<ITenantStateService>();
            var state = cur.TenantId is { } tid ? await states.GetAsync(tid, ctx.HttpContext.RequestAborted) : null;
            if (state is null) throw AppException.Unauthorized();
            state.Entitlements.Require(feature);
            return await next(ctx);
        });
}

public static class SupervisorVerifier
{
    /// <summary>
    /// Checks if the current user has the permission directly, or if a valid supervisor PIN was supplied
    /// (from an active user in the same tenant who HAS the permission). Returns the approving supervisor userId if PIN was used.
    /// </summary>
    public static async Task<Guid?> AuthorizeSensitiveAsync(
        AppDbContext db, ICurrentContext current, string permission, string? supervisorPin, string? reason,
        bool reasonRequired = true, CancellationToken ct = default)
    {
        if (reasonRequired && string.IsNullOrWhiteSpace(reason))
            throw AppException.BadRequest("reason_required", "A reason is required for this sensitive action.");

        var decision = Access.Decide(current.Permissions, permission);
        if (decision == Access.Decision.Allowed) return null;
        if (decision == Access.Decision.Denied)
            throw AppException.Forbidden("missing_permission", $"Permission '{permission}' is required.");

        // Decision == NeedsSupervisor -> verify supervisorPin
        if (string.IsNullOrWhiteSpace(supervisorPin))
            throw AppException.Forbidden("supervisor_pin_required", $"Supervisor PIN is required for '{permission}'.", new { permission });

        var candidates = await db.Users.AsNoTracking()
            .Where(u => u.IsActive && u.PinHash != null)
            .ToListAsync(ct);

        foreach (var u in candidates)
        {
            if (!PermissionResolver.For(u).Contains(permission)) continue;
            if (SecretHasher.Verify(supervisorPin.Trim(), u.PinHash!))
                return u.Id;
        }

        // Also allow dedicated tenant SupervisorPins (managed in Admin -> Supervisor PINs)
        var pins = await db.SupervisorPins.AsNoTracking()
            .Where(p => p.IsActive)
            .ToListAsync(ct);
        foreach (var p in pins)
        {
            if (SecretHasher.Verify(supervisorPin.Trim(), p.PinHash))
                return p.CreatedByUserId ?? current.UserId;
        }

        throw AppException.Forbidden("invalid_supervisor_pin", "Invalid supervisor PIN or the supervisor does not have permission.");
    }
}
