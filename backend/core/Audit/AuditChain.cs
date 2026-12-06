using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace SaaSPos.Core.Audit;

public sealed record AuditEntry(
    long Seq, string TenantId, string UserId, string Action, string Entity, string EntityId,
    string? OldJson, string? NewJson, string? Reason, DateTime CreatedUtc,
    string PrevHash, string Hash);

/// <summary>
/// سلسلة تجزئة (Hash Chain) لكل شركة: كل سجل فيه hash السجل اللي قبله. لو أي حد حذف سجل أو عدّله
/// أو غيّر ترتيبه، السلسلة بتنكسر ونعرف بالظبط أول مكان اتلعب فيه.
/// لو اتمرّر مفتاح سري (HMAC-SHA256) فمن عنده صلاحية كتابة على الداتابيز بس (من غير المفتاح)
/// مينفعش يعيد حساب السلسلة بعد التعديل. المفتاح لازم يتخزن برا الداتابيز.
/// التاريخ بيتحوّل لصيغة ثابتة (UTC) مهما كان Kind بتاعه أو المنطقة الزمنية للسيرفر.
/// </summary>
public static class AuditChain
{
    public const string GenesisHash = "0000000000000000000000000000000000000000000000000000000000000000";
    public const int MinKeyBytes = 32;

    /// <summary>صيغة ثابتة مستقلة عن المنطقة الزمنية وعن DateTime.Kind (القيم المقروءة من SQL غالبًا Unspecified وهي UTC).</summary>
    public static string CanonicalTime(DateTime utc) =>
        DateTime.SpecifyKind(utc, DateTimeKind.Utc).ToString("yyyy-MM-ddTHH:mm:ss.fffffff'Z'", CultureInfo.InvariantCulture);

    private static byte[] Canonical(string prevHash, AuditEntry e)
    {
        var sb = new StringBuilder();
        void Add(string? s) { s ??= "\u0000"; sb.Append(s.Length).Append(':').Append(s).Append('\u001f'); } // طول + قيمة: يمنع الالتباس
        Add(prevHash); Add(e.Seq.ToString(CultureInfo.InvariantCulture)); Add(e.TenantId); Add(e.UserId); Add(e.Action);
        Add(e.Entity); Add(e.EntityId); Add(e.OldJson); Add(e.NewJson); Add(e.Reason); Add(CanonicalTime(e.CreatedUtc));
        return Encoding.UTF8.GetBytes(sb.ToString());
    }

    public static string ComputeHash(string prevHash, AuditEntry e, byte[]? key = null)
    {
        var data = Canonical(prevHash, e);
        if (key is null) return Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant();
        if (key.Length < MinKeyBytes) throw new ArgumentException($"Audit key must be at least {MinKeyBytes} bytes.", nameof(key));
        return Convert.ToHexString(HMACSHA256.HashData(key, data)).ToLowerInvariant();
    }

    public static AuditEntry Seal(AuditEntry draft, string prevHash, byte[]? key = null) =>
        draft with { PrevHash = prevHash, Hash = ComputeHash(prevHash, draft with { PrevHash = prevHash }, key) };

    /// <summary>بيرجع null لو السلسلة سليمة، أو رقم (Seq) أول سجل مكسور. startSeq/startHash للتحقق من جزء بعد أرشفة القديم.</summary>
    public static long? FindFirstBreak(IReadOnlyList<AuditEntry> orderedBySeq, byte[]? key = null,
        string startHash = GenesisHash, long? startSeq = null)
    {
        string prev = startHash;
        long? expectedSeq = startSeq;
        foreach (var e in orderedBySeq)
        {
            if (expectedSeq is { } exp && e.Seq != exp) return e.Seq;      // سجل محذوف أو مكرر
            if (e.PrevHash != prev) return e.Seq;                          // الربط بالسابق مكسور
            if (!CryptographicOperations.FixedTimeEquals(
                    Encoding.ASCII.GetBytes(ComputeHash(prev, e, key)), Encoding.ASCII.GetBytes(e.Hash)))
                return e.Seq;                                              // محتوى اتغيّر
            prev = e.Hash;
            expectedSeq = e.Seq + 1;
        }
        return null;
    }
}
