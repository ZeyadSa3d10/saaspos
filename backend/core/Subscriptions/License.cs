using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace SaaSPos.Core.Subscriptions;

public sealed record LicensePayload(
    string TenantId, string DeviceId, string PlanKey, string[] Features,
    DateTime IssuedUtc, DateTime ValidUntilUtc, string KeyId = "k1");

public enum LicenseResult { Valid, Malformed, InvalidSignature, WrongDevice, Expired, ClockTampered }

/// <summary>
/// ترخيص موقّع للأجهزة الأوفلاين. السحابة بتوقّع بمفتاح خاص (ECDSA P-256)، والجهاز بيتحقق
/// بالمفتاح العام بس، فمحدش يقدر يزوّر أو يمدّد ترخيصه من غير المفتاح الخاص.
/// الصلاحية = الأقل بين (نهاية الاشتراك + السماح) و(تاريخ الإصدار + أقصى أيام أوفلاين).
/// </summary>
public static class LicenseTerms
{
    public static DateTime ComputeValidUntil(DateTime subscriptionEndUtc, int graceDays, DateTime issuedUtc, int maxOfflineDays)
    {
        if (graceDays < 0 || maxOfflineDays < 1) throw new ArgumentOutOfRangeException();
        var bySub = subscriptionEndUtc.AddDays(graceDays);
        var byOffline = issuedUtc.AddDays(maxOfflineDays);
        return bySub < byOffline ? bySub : byOffline;
    }
}

public static class LicenseSigner
{
    public const int ClockSkewMinutes = 5;

    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public static (string PrivateKeyPkcs8, string PublicKeySpki) GenerateKeyPair()
    {
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        return (Convert.ToBase64String(ec.ExportPkcs8PrivateKey()), Convert.ToBase64String(ec.ExportSubjectPublicKeyInfo()));
    }

    public static string Sign(LicensePayload payload, string privateKeyPkcs8)
    {
        using var ec = ECDsa.Create();
        ec.ImportPkcs8PrivateKey(Convert.FromBase64String(privateKeyPkcs8), out _);
        var body = JsonSerializer.SerializeToUtf8Bytes(payload, Json);
        var sig = ec.SignData(body, HashAlgorithmName.SHA256);
        return Base64Url.Encode(body) + "." + Base64Url.Encode(sig);
    }

    /// <summary>Key rotation: the device keeps several public keys and the license names its key by KeyId (the signature is still verified before any decision).</summary>
    public static (LicenseResult Result, LicensePayload? Payload) Verify(
        string token, IReadOnlyDictionary<string, string> publicKeysByKeyId, string expectedDeviceId, DateTime nowUtc, DateTime lastSeenUtc)
    {
        try
        {
            var parts = token.Split('.');
            if (parts.Length != 2) return (LicenseResult.Malformed, null);
            var claimed = JsonSerializer.Deserialize<LicensePayload>(Base64Url.Decode(parts[0]), Json);
            if (claimed is null || !publicKeysByKeyId.TryGetValue(claimed.KeyId ?? string.Empty, out var key))
                return (LicenseResult.InvalidSignature, null);
            return Verify(token, key, expectedDeviceId, nowUtc, lastSeenUtc);
        }
        catch (Exception e) when (e is FormatException or JsonException or ArgumentException)
        {
            return (LicenseResult.Malformed, null);
        }
    }

    public static (LicenseResult Result, LicensePayload? Payload) Verify(
        string token, string publicKeySpki, string expectedDeviceId, DateTime nowUtc, DateTime lastSeenUtc)
    {
        try
        {
            var parts = token.Split('.');
            if (parts.Length != 2) return (LicenseResult.Malformed, null);
            var body = Base64Url.Decode(parts[0]);
            var sig = Base64Url.Decode(parts[1]);

            using var ec = ECDsa.Create();
            ec.ImportSubjectPublicKeyInfo(Convert.FromBase64String(publicKeySpki), out _);
            if (!ec.VerifyData(body, sig, HashAlgorithmName.SHA256)) return (LicenseResult.InvalidSignature, null);

            var payload = JsonSerializer.Deserialize<LicensePayload>(body, Json);
            if (payload is null) return (LicenseResult.Malformed, null);

            // بعد التوقيع نتحقق من المحتوى (التوقيع لوحده مش كفاية)
            if (!CryptographicOperations.FixedTimeEquals(
                    Encoding.UTF8.GetBytes(payload.DeviceId), Encoding.UTF8.GetBytes(expectedDeviceId)))
                return (LicenseResult.WrongDevice, payload);

            // رجوع ساعة الجهاز لورا = محاولة إطالة الترخيص. بنسمح بفرق 5 دقايق لضبط الساعة.
            // The clock must also not be before the license issue date (even if lastSeen was edited locally).
            if (nowUtc < lastSeenUtc.AddMinutes(-ClockSkewMinutes) || nowUtc < payload.IssuedUtc.AddMinutes(-ClockSkewMinutes))
                return (LicenseResult.ClockTampered, payload);
            if (nowUtc > payload.ValidUntilUtc) return (LicenseResult.Expired, payload);
            return (LicenseResult.Valid, payload);
        }
        catch (Exception e) when (e is FormatException or JsonException or CryptographicException or ArgumentException)
        {
            return (LicenseResult.Malformed, null);
        }
    }
}

public static class Base64Url
{
    public static string Encode(byte[] data) =>
        Convert.ToBase64String(data).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static byte[] Decode(string s)
    {
        s = s.Replace('-', '+').Replace('_', '/');
        s = s.PadRight(s.Length + (4 - s.Length % 4) % 4, '=');
        return Convert.FromBase64String(s);
    }
}


