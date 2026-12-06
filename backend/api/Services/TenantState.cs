using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Services;

public sealed record TenantState(
    Guid Id, string Code, string Name, SubscriptionStatus Status, SubscriptionState State,
    PlanDefinition Plan, Entitlements Entitlements, DateTime EndUtc, string PlanKey)
{
    public bool CanOperate => Status.CanOperate;
}

public interface ITenantStateService
{
    Task<TenantState?> GetAsync(Guid tenantId, CancellationToken ct = default);
    Task<TenantState?> GetByCodeAsync(string code, CancellationToken ct = default);
    void Invalidate(Guid tenantId);
}

/// <summary>Resolves a company's plan, features and subscription state. Cached briefly; every platform change invalidates it.</summary>
public sealed class TenantStateService(AppDbContext db, IMemoryCache cache) : ITenantStateService
{
    private static string Key(Guid id) => $"tenant-state:{id}";

    public async Task<TenantState?> GetAsync(Guid tenantId, CancellationToken ct = default)
    {
        if (cache.TryGetValue(Key(tenantId), out TenantState? hit)) return hit;
        var t = await db.Tenants.AsNoTracking().Include(x => x.Subscription).FirstOrDefaultAsync(x => x.Id == tenantId, ct);
        var state = t is null ? null : Build(t);
        if (state is not null) cache.Set(Key(tenantId), state, TimeSpan.FromSeconds(30));
        return state;
    }

    public async Task<TenantState?> GetByCodeAsync(string code, CancellationToken ct = default)
    {
        var normalized = CompanyCode.Normalize(code);
        var id = await db.Tenants.AsNoTracking().Where(x => x.Code == normalized).Select(x => (Guid?)x.Id).FirstOrDefaultAsync(ct);
        return id is null ? null : await GetAsync(id.Value, ct);
    }

    public void Invalidate(Guid tenantId) => cache.Remove(Key(tenantId));

    public static TenantState Build(Tenant t)
    {
        var sub = t.Subscription;
        var plan = PlanCatalog.Find(sub?.PlanKey ?? "basic") ?? PlanCatalog.Basic;
        var addOns = t.AddOns.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Where(Features.All.Contains);
        var disabled = t.DisabledFeatures.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var ent = new Entitlements(plan, addOns, disabled);

        SubscriptionStatus status = sub is null
            ? new SubscriptionStatus(SubscriptionState.NotStarted, 0, false, DateTime.UtcNow)
            : new SubscriptionPolicy(t.GraceDays).Evaluate(
                new SubscriptionInfo(sub.StartUtc, sub.EndUtc, sub.IsSuspended, sub.IsCancelled), DateTime.UtcNow);
        return new TenantState(t.Id, t.Code, t.Name, status, status.State, plan, ent, sub?.EndUtc ?? DateTime.UtcNow, plan.Key);
    }
}

public static class PermissionResolver
{
    private static HashSet<string> Split(string csv) =>
        csv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToHashSet();

    public static IReadOnlySet<string> For(User u)
    {
        var set = new HashSet<string>(Roles.PermissionsOf(u.Role));
        set.UnionWith(Split(u.ExtraPermissions));
        set.ExceptWith(Split(u.DeniedPermissions));
        return set;
    }
}
