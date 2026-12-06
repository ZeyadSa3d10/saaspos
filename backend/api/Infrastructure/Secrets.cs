using System.Security.Cryptography;
using System.Text.Json;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Infrastructure;

public sealed class JwtOptions
{
    public string Issuer { get; set; } = "saaspos";
    public string Audience { get; set; } = "saaspos-clients";
    public string Key { get; set; } = "";
    public int AccessMinutes { get; set; } = 15;
    public int RefreshDays { get; set; } = 14;
    public int ImpersonationMinutes { get; set; } = 30;
}

public sealed class LicenseKeys
{
    public string KeyId { get; set; } = "k1";
    public string PrivateKeyPkcs8 { get; set; } = "";
    public string PublicKeySpki { get; set; } = "";
}

public sealed class AppSecrets
{
    public required string JwtKey { get; init; }
    public required byte[] AuditKey { get; init; }
    public required LicenseKeys License { get; init; }
}

/// <summary>
/// Production: secrets MUST come from configuration / environment / a secret store (the app refuses to start otherwise).
/// Development: they are generated once and kept in App_Data/dev-secrets.json (git-ignored) so restarts keep sessions and the audit chain valid.
/// </summary>
public static class SecretsLoader
{
    private sealed class DevFile
    {
        public string JwtKey { get; set; } = "";
        public string AuditKey { get; set; } = "";
        public LicenseKeys License { get; set; } = new();
    }

    public static AppSecrets Load(IConfiguration cfg, IHostEnvironment env)
    {
        string? jwt = cfg["Jwt:Key"], audit = cfg["Audit:Key"];
        var lic = new LicenseKeys
        {
            KeyId = cfg["License:KeyId"] ?? "k1",
            PrivateKeyPkcs8 = cfg["License:PrivateKey"] ?? "",
            PublicKeySpki = cfg["License:PublicKey"] ?? ""
        };

        bool missing = string.IsNullOrWhiteSpace(jwt) || string.IsNullOrWhiteSpace(audit) ||
                       string.IsNullOrWhiteSpace(lic.PrivateKeyPkcs8) || string.IsNullOrWhiteSpace(lic.PublicKeySpki);

        if (missing)
        {
            if (!env.IsDevelopment())
                throw new InvalidOperationException(
                    "Missing secrets. Set Jwt__Key, Audit__Key, License__PrivateKey and License__PublicKey " +
                    "(environment variables or a secret store). See README → Configuration.");

            var dir = Path.Combine(env.ContentRootPath, "App_Data");
            Directory.CreateDirectory(dir);
            var path = Path.Combine(dir, "dev-secrets.json");
            DevFile file = File.Exists(path) ? JsonSerializer.Deserialize<DevFile>(File.ReadAllText(path)) ?? new() : new();
            bool changed = false;
            if (string.IsNullOrWhiteSpace(file.JwtKey)) { file.JwtKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)); changed = true; }
            if (string.IsNullOrWhiteSpace(file.AuditKey)) { file.AuditKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)); changed = true; }
            if (string.IsNullOrWhiteSpace(file.License.PrivateKeyPkcs8))
            {
                var (priv, pub) = LicenseSigner.GenerateKeyPair();
                file.License = new LicenseKeys { KeyId = "k1", PrivateKeyPkcs8 = priv, PublicKeySpki = pub };
                changed = true;
            }
            if (changed) File.WriteAllText(path, JsonSerializer.Serialize(file, new JsonSerializerOptions { WriteIndented = true }));

            jwt = string.IsNullOrWhiteSpace(jwt) ? file.JwtKey : jwt;
            audit = string.IsNullOrWhiteSpace(audit) ? file.AuditKey : audit;
            if (string.IsNullOrWhiteSpace(lic.PrivateKeyPkcs8) || string.IsNullOrWhiteSpace(lic.PublicKeySpki)) lic = file.License;
        }

        if (jwt!.Length < 32) throw new InvalidOperationException("Jwt:Key must be at least 32 characters.");
        byte[] auditBytes;
        try { auditBytes = Convert.FromBase64String(audit!); }
        catch (FormatException) { throw new InvalidOperationException("Audit:Key must be base64."); }
        if (auditBytes.Length < 32) throw new InvalidOperationException("Audit:Key must decode to at least 32 bytes.");

        return new AppSecrets { JwtKey = jwt, AuditKey = auditBytes, License = lic };
    }
}
