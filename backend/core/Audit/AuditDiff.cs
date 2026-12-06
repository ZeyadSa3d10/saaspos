using System.Text.Json;

namespace SaaSPos.Core.Audit;

public sealed record FieldChange(string Field, string? Old, string? New);

public static class AuditDiff
{
    public const string Mask = "***";

    private static readonly HashSet<string> AlwaysSensitive = new(StringComparer.OrdinalIgnoreCase)
    { "PasswordHash", "PinHash", "ApiKey", "Secret", "Token", "RefreshToken", "QrSecret" };

    private static string? Str(object? v) => v switch
    {
        null => null,
        DateTime d => d.ToUniversalTime().ToString("O"),
        decimal m => m.ToString(System.Globalization.CultureInfo.InvariantCulture),
        IFormattable f => f.ToString(null, System.Globalization.CultureInfo.InvariantCulture),
        _ => v.ToString()
    };

    /// <summary>الحقول الحساسة بتتسجل إنها اتغيرت لكن قيمتها بتتخفى دايمًا ("***").</summary>
    public static IReadOnlyList<FieldChange> Compute(
        IReadOnlyDictionary<string, object?>? before, IReadOnlyDictionary<string, object?>? after)
    {
        before ??= new Dictionary<string, object?>();
        after ??= new Dictionary<string, object?>();
        var changes = new List<FieldChange>();

        foreach (var key in before.Keys.Union(after.Keys).OrderBy(k => k, StringComparer.Ordinal))
        {
            before.TryGetValue(key, out var b);
            after.TryGetValue(key, out var a);
            var bs = Str(b); var as_ = Str(a);
            if (bs == as_) continue;

            bool sensitive = AlwaysSensitive.Contains(key);
            changes.Add(new FieldChange(key, sensitive && bs is not null ? Mask : bs, sensitive && as_ is not null ? Mask : as_));
        }
        return changes;
    }

    public static (string? OldJson, string? NewJson) ToJson(IReadOnlyList<FieldChange> changes)
    {
        if (changes.Count == 0) return (null, null);
        var o = changes.ToDictionary(c => c.Field, c => c.Old);
        var n = changes.ToDictionary(c => c.Field, c => c.New);
        return (JsonSerializer.Serialize(o), JsonSerializer.Serialize(n));
    }
}
