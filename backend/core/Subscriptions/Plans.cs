namespace SaaSPos.Core.Subscriptions;

public static class Features
{
    public const string Captain = "captain";
    public const string QrMenu = "qr_menu";
    public const string OnlineStore = "online_store";
    public const string Delivery = "delivery";
    public const string Loyalty = "loyalty";
    public const string Reservations = "reservations";
    public const string AdvancedReports = "advanced_reports";
    public const string FraudDetection = "fraud_detection";
    public const string RecipeCosting = "recipe_costing";
    public const string OwnerApp = "owner_app";

    public static readonly IReadOnlySet<string> All = new HashSet<string>
    {
        Captain, QrMenu, OnlineStore, Delivery, Loyalty, Reservations,
        AdvancedReports, FraudDetection, RecipeCosting, OwnerApp
    };
}

/// <summary>null في الحدود = غير محدود.</summary>
public sealed record PlanDefinition(
    string Key, IReadOnlySet<string> Features,
    int? MaxUsers, int? MaxBranches, int? MaxCaptainDevices);

public static class PlanCatalog
{
    public static readonly PlanDefinition Basic = new("basic",
        new HashSet<string> { Features.RecipeCosting }, 5, 1, 0);

    public static readonly PlanDefinition Pro = new("pro",
        new HashSet<string> { Features.RecipeCosting, Features.Captain, Features.QrMenu,
            Features.AdvancedReports, Features.FraudDetection, Features.Loyalty }, 50, 10, 10);

    public static readonly PlanDefinition Premium = new("premium",
        new HashSet<string>(Features.All), null, null, null);

    public static PlanDefinition? Find(string key) => key switch
    {
        "basic" => Basic, "pro" => Pro, "premium" => Premium, _ => null
    };
}

public sealed class LimitExceededException(string what, int limit) : Exception($"Plan limit reached for {what} (max {limit}).");
public sealed class FeatureNotAvailableException(string feature) : Exception($"Feature '{feature}' is not included in the current plan.");

/// <summary>الصلاحيات الفعلية للشركة = الباقة + إضافات مدفوعة − ميزات موقوفة يدويًا.</summary>
public sealed class Entitlements
{
    private readonly HashSet<string> _features;
    public PlanDefinition Plan { get; }

    public Entitlements(PlanDefinition plan, IEnumerable<string>? addOns = null, IEnumerable<string>? disabled = null)
    {
        Plan = plan;
        _features = new HashSet<string>(plan.Features);
        foreach (var a in addOns ?? Array.Empty<string>())
        {
            if (!Features.All.Contains(a)) throw new ArgumentException($"Unknown feature '{a}'.");
            _features.Add(a);
        }
        foreach (var d in disabled ?? Array.Empty<string>()) _features.Remove(d);
    }

    public bool Has(string feature) => _features.Contains(feature);

    public void Require(string feature)
    {
        if (!Has(feature)) throw new FeatureNotAvailableException(feature);
    }

    /// <summary>بيتحقق قبل إضافة عنصر جديد: current هو العدد الحالي قبل الإضافة.</summary>
    public static void EnsureCanAdd(int current, int? max, string what)
    {
        if (current < 0) throw new ArgumentOutOfRangeException(nameof(current));
        if (max is { } m && current >= m) throw new LimitExceededException(what, m);
    }
}
