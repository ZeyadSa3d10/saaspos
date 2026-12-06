using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Api.Services;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Endpoints;

public sealed record LoginReq(string CompanyCode, string UserName, string Password);
public sealed record PinLoginReq(string CompanyCode, string UserName, string Pin);
public sealed record RefreshReq(string RefreshToken);
public sealed record ChangePasswordReq(string CurrentPassword, string NewPassword);
public sealed record PlatformLoginReq(string UserName, string Password);

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/auth");

        g.MapPost("/login", async (LoginReq req, AppDbContext db, ICurrentContext current, ITenantStateService states,
            JwtService jwt, LoginThrottleService throttle, JwtOptions opts, CancellationToken ct) =>
        {
            var code = CompanyCode.Normalize(req.CompanyCode);
            var normUser = (req.UserName ?? "").Trim().ToUpperInvariant();
            var throttleKey = $"t:{code}:{normUser}";

            await throttle.EnsureAllowedAsync(throttleKey, current.Ip, ct);

            var tenantState = await states.GetByCodeAsync(code, ct);
            if (tenantState is null || string.IsNullOrEmpty(normUser) || string.IsNullOrEmpty(req.Password))
            {
                await throttle.RecordFailureAsync(throttleKey, current.Ip, ct);
                await db.SaveChangesAsync(ct);
                throw AppException.Unauthorized();
            }

            current.SetTenant(tenantState.Id);
            var user = await db.Users.Include(u => u.Branches)
                .FirstOrDefaultAsync(u => u.NormalizedUserName == normUser && u.IsActive, ct);

            if (user is null || !SecretHasher.Verify(req.Password, user.PasswordHash))
            {
                await throttle.RecordFailureAsync(throttleKey, current.Ip, ct);
                db.Audit("LoginFailed", "User", user?.Id.ToString() ?? normUser, "Wrong password", tenantId: tenantState.Id, userName: normUser);
                await db.SaveChangesAsync(ct);
                throw AppException.Unauthorized();
            }

            if (!tenantState.CanOperate)
                throw AppException.PaymentRequired();

            await throttle.ClearAsync(throttleKey, current.Ip, ct);
            if (SecretHasher.NeedsRehash(user.PasswordHash))
                user.PasswordHash = SecretHasher.Hash(req.Password);

            return Results.Ok(await IssueTenantSessionAsync(db, current, jwt, opts, user, tenantState, null, "PasswordLogin", ct));
        });

        g.MapPost("/pin-login", async (PinLoginReq req, AppDbContext db, ICurrentContext current, ITenantStateService states,
            JwtService jwt, LoginThrottleService throttle, JwtOptions opts, CancellationToken ct) =>
        {
            var code = CompanyCode.Normalize(req.CompanyCode);
            var normUser = (req.UserName ?? "").Trim().ToUpperInvariant();
            var throttleKey = $"pin:{code}:{normUser}";

            await throttle.EnsureAllowedAsync(throttleKey, current.Ip, ct);

            var tenantState = await states.GetByCodeAsync(code, ct);
            if (tenantState is null || string.IsNullOrEmpty(normUser) || string.IsNullOrEmpty(req.Pin))
            {
                await throttle.RecordFailureAsync(throttleKey, current.Ip, ct);
                await db.SaveChangesAsync(ct);
                throw AppException.Unauthorized();
            }

            current.SetTenant(tenantState.Id);
            var user = await db.Users.Include(u => u.Branches)
                .FirstOrDefaultAsync(u => u.NormalizedUserName == normUser && u.IsActive && u.PinHash != null, ct);

            if (user is null || !SecretHasher.Verify(req.Pin.Trim(), user.PinHash!))
            {
                await throttle.RecordFailureAsync(throttleKey, current.Ip, ct);
                db.Audit("PinLoginFailed", "User", user?.Id.ToString() ?? normUser, "Wrong PIN", tenantId: tenantState.Id, userName: normUser);
                await db.SaveChangesAsync(ct);
                throw AppException.Unauthorized();
            }

            if (!tenantState.CanOperate)
                throw AppException.PaymentRequired();

            await throttle.ClearAsync(throttleKey, current.Ip, ct);
            return Results.Ok(await IssueTenantSessionAsync(db, current, jwt, opts, user, tenantState, null, "PinLogin", ct));
        });

        g.MapPost("/refresh", async (RefreshReq req, AppDbContext db, ICurrentContext current, ITenantStateService states,
            JwtService jwt, JwtOptions opts, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.RefreshToken)) throw AppException.Unauthorized();
            var hash = JwtService.HashToken(req.RefreshToken);
            var rt = await db.RefreshTokens.FirstOrDefaultAsync(x => x.TokenHash == hash, ct);
            if (rt is null || rt.RevokedUtc is not null || rt.ExpiresUtc <= DateTime.UtcNow)
                throw AppException.Unauthorized();

            // Reuse detection: if an already rotated token is replayed, revoke the entire token family!
            if (rt.UsedUtc is not null)
            {
                var family = await db.RefreshTokens.Where(x => x.FamilyId == rt.FamilyId && x.RevokedUtc == null).ToListAsync(ct);
                foreach (var f in family) f.RevokedUtc = DateTime.UtcNow;
                await db.SaveChangesAsync(ct);
                throw AppException.Unauthorized("token_reused", "Session invalidated due to token reuse.");
            }

            rt.UsedUtc = DateTime.UtcNow;

            if (rt.Realm == Realm.Platform)
            {
                var admin = await db.PlatformAdmins.FirstOrDefaultAsync(a => a.Id == rt.SubjectId && a.IsActive, ct)
                    ?? throw AppException.Unauthorized();
                var rawNew = JwtService.GenerateOpaqueToken();
                db.RefreshTokens.Add(new RefreshToken
                {
                    Realm = Realm.Platform, SubjectId = admin.Id, FamilyId = rt.FamilyId,
                    TokenHash = JwtService.HashToken(rawNew), ExpiresUtc = DateTime.UtcNow.AddDays(opts.RefreshDays),
                    Ip = current.Ip, UserAgent = current.UserAgent
                });
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { accessToken = jwt.IssuePlatformAccess(admin), refreshToken = rawNew, expiresInSeconds = jwt.AccessLifetimeSeconds() });
            }
            else
            {
                if (rt.TenantId is not { } tid) throw AppException.Unauthorized();
                current.SetTenant(tid);
                var state = await states.GetAsync(tid, ct);
                if (state is null || !state.CanOperate) throw AppException.PaymentRequired();

                var user = await db.Users.Include(u => u.Branches).FirstOrDefaultAsync(u => u.Id == rt.SubjectId && u.IsActive, ct)
                    ?? throw AppException.Unauthorized();

                var rawNew = JwtService.GenerateOpaqueToken();
                db.RefreshTokens.Add(new RefreshToken
                {
                    Realm = Realm.Tenant, SubjectId = user.Id, TenantId = tid, FamilyId = rt.FamilyId,
                    TokenHash = JwtService.HashToken(rawNew), ExpiresUtc = DateTime.UtcNow.AddDays(opts.RefreshDays),
                    Ip = current.Ip, UserAgent = current.UserAgent, ImpersonatedBy = rt.ImpersonatedBy
                });
                await db.SaveChangesAsync(ct);

                var perms = PermissionResolver.For(user);
                var branches = user.Branches.Select(b => b.BranchId).ToList();
                var access = jwt.IssueTenantAccess(user, perms, branches, rt.ImpersonatedBy);
                return Results.Ok(new { accessToken = access, refreshToken = rawNew, expiresInSeconds = jwt.AccessLifetimeSeconds(rt.ImpersonatedBy.HasValue) });
            }
        });

        g.MapPost("/logout", async (RefreshReq req, AppDbContext db, CancellationToken ct) =>
        {
            if (!string.IsNullOrWhiteSpace(req.RefreshToken))
            {
                var hash = JwtService.HashToken(req.RefreshToken);
                var rt = await db.RefreshTokens.FirstOrDefaultAsync(x => x.TokenHash == hash, ct);
                if (rt is not null)
                {
                    var family = await db.RefreshTokens.Where(x => x.FamilyId == rt.FamilyId && x.RevokedUtc == null).ToListAsync(ct);
                    foreach (var f in family) f.RevokedUtc = DateTime.UtcNow;
                    await db.SaveChangesAsync(ct);
                }
            }
            return Results.NoContent();
        });

        g.MapPost("/change-password", async (ChangePasswordReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            if (current.UserId is not { } uid) throw AppException.Unauthorized();

            if (current.IsPlatform)
            {
                var admin = await db.PlatformAdmins.FirstOrDefaultAsync(a => a.Id == uid, ct) ?? throw AppException.Unauthorized();
                if (!SecretHasher.Verify(req.CurrentPassword, admin.PasswordHash))
                    throw AppException.BadRequest("wrong_password", "Current password is incorrect.");
                var errs = PasswordPolicy.Validate(req.NewPassword, admin.UserName);
                if (errs.Count > 0) throw AppException.BadRequest("weak_password", "Password does not meet security policy.", new { rules = errs });
                admin.PasswordHash = SecretHasher.Hash(req.NewPassword);
                admin.MustChangePassword = false;
                admin.SecurityStamp = Guid.NewGuid().ToString("N");
                db.Audit("ChangePassword", "PlatformAdmin", admin.Id.ToString(), tenantId: Guid.Empty);
                await db.SaveChangesAsync(ct);
                return Results.NoContent();
            }

            var tenantState = current.TenantId is { } tid ? await states.GetAsync(tid, ct) : null;
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == uid && u.IsActive, ct) ?? throw AppException.Unauthorized();
            if (!SecretHasher.Verify(req.CurrentPassword, user.PasswordHash))
                throw AppException.BadRequest("wrong_password", "Current password is incorrect.");

            var pErrs = PasswordPolicy.Validate(req.NewPassword, user.UserName, tenantState?.Code);
            if (pErrs.Count > 0) throw AppException.BadRequest("weak_password", "Password does not meet security policy.", new { rules = pErrs });

            user.PasswordHash = SecretHasher.Hash(req.NewPassword);
            user.MustChangePassword = false;
            user.SecurityStamp = Guid.NewGuid().ToString("N");
            db.Audit("ChangePassword", "User", user.Id.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();

        g.MapGet("/me", async (AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            if (current.UserId is not { } uid || current.TenantId is not { } tid) throw AppException.Unauthorized();
            var user = await db.Users.AsNoTracking().Include(u => u.Branches).FirstOrDefaultAsync(u => u.Id == uid && u.IsActive, ct)
                ?? throw AppException.Unauthorized();
            var state = await states.GetAsync(tid, ct) ?? throw AppException.Unauthorized();
            bool hasCentralBranch = await db.Branches.IgnoreQueryFilters()
                .AnyAsync(b => b.TenantId == state.Id && !b.IsDeleted && b.IsActive && b.Kind == BranchKind.Central, ct);
            return Results.Ok(BuildTenantUserDto(user, state, hasCentralBranch));
        }).RequireTenant();

        // ───────── Platform Admin Auth ─────────
        var pg = app.MapGroup("/api/platform/auth");

        pg.MapPost("/login", async (PlatformLoginReq req, AppDbContext db, ICurrentContext current,
            JwtService jwt, LoginThrottleService throttle, JwtOptions opts, CancellationToken ct) =>
        {
            var norm = (req.UserName ?? "").Trim().ToUpperInvariant();
            var key = $"plat:{norm}";
            await throttle.EnsureAllowedAsync(key, current.Ip, ct);

            var admin = await db.PlatformAdmins.FirstOrDefaultAsync(a => a.NormalizedUserName == norm && a.IsActive, ct);
            if (admin is null || !SecretHasher.Verify(req.Password, admin.PasswordHash))
            {
                await throttle.RecordFailureAsync(key, current.Ip, ct);
                db.Audit("PlatformLoginFailed", "PlatformAdmin", admin?.Id.ToString() ?? norm, tenantId: Guid.Empty, userName: norm);
                await db.SaveChangesAsync(ct);
                throw AppException.Unauthorized();
            }

            await throttle.ClearAsync(key, current.Ip, ct);
            admin.LastLoginUtc = DateTime.UtcNow;

            var rawRefresh = JwtService.GenerateOpaqueToken();
            db.RefreshTokens.Add(new RefreshToken
            {
                Realm = Realm.Platform, SubjectId = admin.Id, FamilyId = Guid.NewGuid(),
                TokenHash = JwtService.HashToken(rawRefresh), ExpiresUtc = DateTime.UtcNow.AddDays(opts.RefreshDays),
                Ip = current.Ip, UserAgent = current.UserAgent
            });
            db.Audit("PlatformLogin", "PlatformAdmin", admin.Id.ToString(), tenantId: Guid.Empty, userName: admin.UserName);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new
            {
                accessToken = jwt.IssuePlatformAccess(admin),
                refreshToken = rawRefresh,
                expiresInSeconds = jwt.AccessLifetimeSeconds(),
                user = new { id = admin.Id, userName = admin.UserName, fullName = admin.FullName, role = "PlatformAdmin", mustChangePassword = admin.MustChangePassword }
            });
        });

        pg.MapGet("/me", async (AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            if (current.UserId is not { } uid) throw AppException.Unauthorized();
            var admin = await db.PlatformAdmins.AsNoTracking().FirstOrDefaultAsync(a => a.Id == uid && a.IsActive, ct)
                ?? throw AppException.Unauthorized();
            return Results.Ok(new { id = admin.Id, userName = admin.UserName, fullName = admin.FullName, role = "PlatformAdmin", mustChangePassword = admin.MustChangePassword });
        }).RequirePlatform();
    }

    public static async Task<object> IssueTenantSessionAsync(AppDbContext db, ICurrentContext current, JwtService jwt, JwtOptions opts,
        User user, TenantState state, Guid? impersonatedBy, string auditAction, CancellationToken ct)
    {
        user.LastLoginUtc = DateTime.UtcNow;
        var perms = PermissionResolver.For(user);
        var branches = user.Branches.Select(b => b.BranchId).ToList();
        var access = jwt.IssueTenantAccess(user, perms, branches, impersonatedBy);
        var rawRefresh = JwtService.GenerateOpaqueToken();

        db.RefreshTokens.Add(new RefreshToken
        {
            Realm = Realm.Tenant, SubjectId = user.Id, TenantId = user.TenantId, FamilyId = Guid.NewGuid(),
            TokenHash = JwtService.HashToken(rawRefresh),
            ExpiresUtc = DateTime.UtcNow.AddDays(impersonatedBy.HasValue ? 1 : opts.RefreshDays),
            Ip = current.Ip, UserAgent = current.UserAgent, ImpersonatedBy = impersonatedBy
        });
        db.Audit(auditAction, "User", user.Id.ToString(),
            impersonatedBy.HasValue ? $"Impersonated by {impersonatedBy}" : null,
            tenantId: user.TenantId, userName: user.UserName);
        await db.SaveChangesAsync(ct);

        bool hasCentralBranch = await db.Branches.IgnoreQueryFilters()
            .AnyAsync(b => b.TenantId == state.Id && !b.IsDeleted && b.IsActive && b.Kind == BranchKind.Central, ct);

        return new
        {
            accessToken = access,
            refreshToken = rawRefresh,
            expiresInSeconds = jwt.AccessLifetimeSeconds(impersonatedBy.HasValue),
            user = BuildTenantUserDto(user, state, hasCentralBranch)
        };
    }

    public static object BuildTenantUserDto(User user, TenantState state, bool hasCentralBranch = false)
    {
        var perms = PermissionResolver.For(user);
        var features = Features.All.Where(state.Entitlements.Has).ToArray();
        return new
        {
            id = user.Id,
            userName = user.UserName,
            fullName = user.FullName,
            role = user.Role,
            permissions = perms.ToArray(),
            mustChangePassword = user.MustChangePassword,
            branchIds = user.Branches.Select(b => b.BranchId).ToArray(),
            hasCentralBranch,
            tenant = new { id = state.Id, name = state.Name, code = state.Code },
            features,
            subscription = new
            {
                state = state.State.ToString(),
                daysRemaining = state.Status.DaysRemaining,
                endUtc = state.EndUtc
            }
        };
    }
}
