using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Core.Security;

public static class Permission
{
    public const string OrdersCreate = "orders.create";
    public const string OrdersVoid = "orders.void";
    public const string OrdersRefund = "orders.refund";
    public const string OrdersDiscount = "orders.discount";
    public const string OrdersApproveOnline = "orders.approve_online";
    public const string PaymentsVerify = "payments.verify";
    public const string PricesEdit = "prices.edit";
    public const string MenuManage = "menu.manage";
    public const string StockAdjust = "stock.adjust";
    public const string ReportsView = "reports.view";
    public const string UsersManage = "users.manage";
    public const string ShiftsClose = "shifts.close";
    public const string DrawerOpen = "drawer.open";
    public const string AuditView = "audit.view";
    public const string SettingsManage = "settings.manage";

    /// <summary>عمليات حساسة: لو المستخدم معندوش صلاحية بيحتاج PIN مشرف يوافق عليها.</summary>
    public static readonly IReadOnlySet<string> SupervisorGated = new HashSet<string>
    { OrdersVoid, OrdersRefund, OrdersDiscount, PricesEdit, StockAdjust, DrawerOpen };
}

public static class Roles
{
    public const string CompanyAdmin = "CompanyAdmin";
    public const string Manager = "Manager";
    public const string Cashier = "Cashier";
    public const string Captain = "Captain";
    public const string Kitchen = "Kitchen";
    public const string StockKeeper = "StockKeeper";

    private static readonly IReadOnlyDictionary<string, IReadOnlySet<string>> Defaults =
        new Dictionary<string, IReadOnlySet<string>>
        {
            [CompanyAdmin] = new HashSet<string>
            {
                Permission.OrdersCreate, Permission.OrdersVoid, Permission.OrdersRefund, Permission.OrdersDiscount,
                Permission.OrdersApproveOnline, Permission.PaymentsVerify, Permission.PricesEdit, Permission.MenuManage,
                Permission.StockAdjust, Permission.ReportsView, Permission.UsersManage, Permission.ShiftsClose,
                Permission.DrawerOpen, Permission.AuditView, Permission.SettingsManage
            },
            [Manager] = new HashSet<string>
            {
                Permission.OrdersCreate, Permission.OrdersVoid, Permission.OrdersRefund, Permission.OrdersDiscount,
                Permission.OrdersApproveOnline, Permission.PaymentsVerify, Permission.MenuManage, Permission.StockAdjust,
                Permission.ReportsView, Permission.ShiftsClose, Permission.DrawerOpen, Permission.AuditView
            },
            [Cashier] = new HashSet<string>
            { Permission.OrdersCreate, Permission.OrdersApproveOnline, Permission.PaymentsVerify, Permission.ShiftsClose, Permission.MenuManage, Permission.PricesEdit },
            [Captain] = new HashSet<string> { Permission.OrdersCreate },
            [Kitchen] = new HashSet<string>(),
            [StockKeeper] = new HashSet<string> { Permission.StockAdjust }
        };

    public static IReadOnlySet<string> PermissionsOf(string role) =>
        Defaults.TryGetValue(role, out var p) ? p : new HashSet<string>();
}

public static class Access
{
    public static bool Can(IReadOnlySet<string> granted, string permission) => granted.Contains(permission);

    public enum Decision { Allowed, NeedsSupervisor, Denied }

    /// <summary>الحساسة بدون صلاحية → محتاجة PIN مشرف. غير الحساسة بدون صلاحية → ممنوع.</summary>
    public static Decision Decide(IReadOnlySet<string> granted, string permission)
    {
        if (granted.Contains(permission)) return Decision.Allowed;
        return Permission.SupervisorGated.Contains(permission) ? Decision.NeedsSupervisor : Decision.Denied;
    }
}

public static partial class CompanyCode
{
    private static readonly HashSet<string> Reserved = new()
    { "admin", "api", "app", "www", "root", "system", "support", "login", "static", "assets", "superadmin", "m", "r" };

    [GeneratedRegex("^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$")]
    private static partial Regex Pattern();

    public static string Normalize(string? input) => (input ?? string.Empty).Trim().ToLowerInvariant();

    public static bool IsValid(string? input)
    {
        var code = Normalize(input);
        return Pattern().IsMatch(code) && !code.Contains("--") && !Reserved.Contains(code);
    }
}

/// <summary>
/// توكن QR للطاولة: موقّع بـ HMAC-SHA256 بسر خاص بكل شركة. التوكن طويل العمر (بيتطبع على الطاولة)،
/// فلو حصلت إساءة استخدام بنزوّد QrVersion للشركة وكل الأكواد القديمة بتبطل مرة واحدة.
/// </summary>
public static class QrToken
{
    public sealed record Claims(string TenantId, int TableId, int Version);

    public static string Create(string tenantId, int tableId, int version, byte[] secret)
    {
        if (secret.Length < 32) throw new ArgumentException("Secret must be at least 32 bytes.", nameof(secret));
        if (tenantId.Contains('|')) throw new ArgumentException("Invalid tenant id.", nameof(tenantId));
        var payload = Encoding.UTF8.GetBytes($"{tenantId}|{tableId}|{version}");
        var sig = HMACSHA256.HashData(secret, payload);
        return "v1." + Base64Url.Encode(payload) + "." + Base64Url.Encode(sig);
    }

    public static Claims? Verify(string? token, byte[] secret, int currentVersion)
    {
        try
        {
            var parts = (token ?? "").Split('.');
            if (parts.Length != 3 || parts[0] != "v1") return null;
            var payload = Base64Url.Decode(parts[1]);
            var sig = Base64Url.Decode(parts[2]);
            var expected = HMACSHA256.HashData(secret, payload);
            if (!CryptographicOperations.FixedTimeEquals(sig, expected)) return null;

            var f = Encoding.UTF8.GetString(payload).Split('|');
            if (f.Length != 3 || !int.TryParse(f[1], out int table) || !int.TryParse(f[2], out int ver)) return null;
            return ver == currentVersion ? new Claims(f[0], table, ver) : null;
        }
        catch (Exception e) when (e is FormatException or ArgumentException) { return null; }
    }
}
