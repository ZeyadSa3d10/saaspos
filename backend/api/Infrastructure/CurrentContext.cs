using System.Security.Claims;

namespace SaaSPos.Api.Infrastructure;

public static class Realm
{
    public const string Tenant = "tenant";
    public const string Platform = "platform";
}

public static class AppClaims
{
    public const string Subject = "sub";
    public const string TenantId = "tid";
    public const string Realm = "realm";
    public const string Role = "role";
    public const string UserName = "uname";
    public const string FullName = "fname";
    public const string Permission = "perm";
    public const string SecurityStamp = "sstamp";
    public const string ImpersonatedBy = "imp";
    public const string Branch = "branch";
}

/// <summary>
/// Who is calling and for which company. The tenant is NEVER taken from a request body or header the client controls:
/// it comes from the validated JWT, or (public endpoints) from a company code / signed QR token that the server resolved.
/// </summary>
public interface ICurrentContext
{
    Guid? TenantId { get; }
    Guid? UserId { get; }
    string UserName { get; }
    string FullName { get; }
    string Role { get; }
    string Realm { get; }
    bool IsAuthenticated { get; }
    bool IsPlatform { get; }
    Guid? ImpersonatedBy { get; }
    IReadOnlySet<string> Permissions { get; }
    IReadOnlyList<Guid> BranchIds { get; }
    string? Ip { get; }
    string? UserAgent { get; }
    string? DeviceId { get; }

    /// <summary>Used by public endpoints and background provisioning after the server itself resolved the tenant.</summary>
    void SetTenant(Guid tenantId);
    /// <summary>Provisioning only: allows writing rows for a tenant other than the current one.</summary>
    IDisposable AllowCrossTenantWrites();
    bool CrossTenantWritesAllowed { get; }
    bool Has(string permission);
}

public sealed class CurrentContext(IHttpContextAccessor accessor) : ICurrentContext
{
    private Guid? _overrideTenant;
    private int _crossTenant;
    private ClaimsPrincipal? Principal => accessor.HttpContext?.User;
    private bool Auth => Principal?.Identity?.IsAuthenticated == true;

    private string? Claim(string type) => Auth ? Principal!.FindFirstValue(type) : null;

    public Guid? TenantId =>
        _overrideTenant ?? (Guid.TryParse(Claim(AppClaims.TenantId), out var t) ? t : null);

    public Guid? UserId => Guid.TryParse(Claim(AppClaims.Subject), out var u) ? u : null;
    public string UserName => Claim(AppClaims.UserName) ?? "anonymous";
    public string FullName => Claim(AppClaims.FullName) ?? "";
    public string Role => Claim(AppClaims.Role) ?? "";
    public string Realm => Claim(AppClaims.Realm) ?? "";
    public bool IsAuthenticated => Auth;
    public bool IsPlatform => Auth && Realm == Infrastructure.Realm.Platform;
    public Guid? ImpersonatedBy => Guid.TryParse(Claim(AppClaims.ImpersonatedBy), out var i) ? i : null;

    public IReadOnlySet<string> Permissions =>
        Auth ? Principal!.FindAll(AppClaims.Permission).Select(c => c.Value).ToHashSet() : new HashSet<string>();

    public IReadOnlyList<Guid> BranchIds =>
        Auth ? Principal!.FindAll(AppClaims.Branch).Select(c => Guid.TryParse(c.Value, out var g) ? g : Guid.Empty)
            .Where(g => g != Guid.Empty).ToList() : [];

    public string? Ip => accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();
    public string? UserAgent => Truncate(accessor.HttpContext?.Request.Headers.UserAgent.ToString(), 300);
    public string? DeviceId => Truncate(accessor.HttpContext?.Request.Headers["X-Device-Id"].ToString(), 100);

    public void SetTenant(Guid tenantId) => _overrideTenant = tenantId;

    public IDisposable AllowCrossTenantWrites()
    {
        _crossTenant++;
        return new Releaser(() => _crossTenant--);
    }

    public bool CrossTenantWritesAllowed => _crossTenant > 0;
    public bool Has(string permission) => Permissions.Contains(permission);

    private static string? Truncate(string? s, int max) =>
        string.IsNullOrEmpty(s) ? null : s.Length <= max ? s : s[..max];

    private sealed class Releaser(Action release) : IDisposable
    {
        private bool _done;
        public void Dispose() { if (!_done) { _done = true; release(); } }
    }
}
