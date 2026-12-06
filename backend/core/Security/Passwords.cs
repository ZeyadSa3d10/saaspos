using System.Security.Cryptography;

namespace SaaSPos.Core.Security;

public static class PasswordPolicy
{
    private static readonly HashSet<string> Common = new(StringComparer.OrdinalIgnoreCase)
    {
        "password", "password1", "password12", "password123", "password1234", "passw0rd123", "p@ssw0rd123", "p@ssword123",
        "12345678", "123456789", "1234567890", "12345678910", "0123456789", "9876543210", "1q2w3e4r5t", "1qaz2wsx3edc",
        "qwertyuiop", "qwerty123456", "qwertyuiop123", "asdfghjkl1", "asdfghjkl123", "zxcvbnm123", "abcdefghij", "abcd123456",
        "admin12345", "admin123456", "administrator", "welcome123", "welcome1234", "iloveyou12", "iloveyou123", "letmein123",
        "letmein1234", "changeme123", "changeme1234", "default1234", "test123456", "testing1234", "monkey1234", "dragon12345",
        "football123", "baseball123", "master12345", "login12345", "princess123", "sunshine123", "superman123", "trustno1234",
        "restaurant1", "restaurant123", "cashier123", "cashier1234", "manager123", "manager1234", "company123", "company1234",
        "pos12345678", "pos123456", "saaspos123", "saaspos1234", "egypt12345", "egypt123456", "cairo12345", "cairo123456",
        "0000000000", "1111111111", "1234512345", "1122334455", "5555555555", "0123456789a", "11111111", "00000000"
    };
    public static IReadOnlyList<string> Validate(string? password, string? userName = null, string? companyCode = null)
    {
        var errors = new List<string>();
        if (string.IsNullOrEmpty(password)) { errors.Add("empty"); return errors; }
        if (password.Length < 10) errors.Add("too_short");
        if (password.Length > 128) errors.Add("too_long");
        if (password.Distinct().Count() < 4) errors.Add("too_repetitive");
        if (password.All(char.IsAsciiDigit)) errors.Add("digits_only");
        if (Common.Contains(password)) errors.Add("too_common");
        if (userName is { Length: >= 3 } && password.Contains(userName, StringComparison.OrdinalIgnoreCase)) errors.Add("contains_username");
        if (companyCode is { Length: >= 3 } && password.Contains(companyCode, StringComparison.OrdinalIgnoreCase)) errors.Add("contains_company");
        return errors;
    }
}

/// <summary>PBKDF2-SHA256 بملح عشوائي ومقارنة ثابتة الزمن. بيستخدم للباسورد والـ PIN.</summary>
public static class SecretHasher
{
    public const int DefaultIterations = 210_000;
    private const int SaltSize = 16, HashSize = 32;

    public static string Hash(string secret, int iterations = DefaultIterations)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var hash = Rfc2898DeriveBytes.Pbkdf2(secret, salt, iterations, HashAlgorithmName.SHA256, HashSize);
        return $"pbkdf2-sha256${iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string secret, string stored)
    {
        var p = stored.Split('$');
        if (p.Length != 4 || p[0] != "pbkdf2-sha256" || !int.TryParse(p[1], out int iter) || iter < 1) return false;
        try
        {
            var salt = Convert.FromBase64String(p[2]);
            var expected = Convert.FromBase64String(p[3]);
            var actual = Rfc2898DeriveBytes.Pbkdf2(secret, salt, iter, HashAlgorithmName.SHA256, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (FormatException) { return false; }
    }

    public static bool NeedsRehash(string stored) =>
        !int.TryParse(stored.Split('$').ElementAtOrDefault(1), out int i) || i < DefaultIterations;
}

public static class PinPolicy
{
    /// <summary>PIN من 4 لـ 6 أرقام، ومش أرقام متكررة أو متسلسلة واضحة.</summary>
    public static bool IsAcceptable(string? pin)
    {
        if (pin is null || pin.Length is < 4 or > 6 || !pin.All(char.IsAsciiDigit)) return false;
        if (pin.Distinct().Count() == 1) return false;
        bool asc = true, desc = true;
        for (int i = 1; i < pin.Length; i++)
        {
            if (pin[i] - pin[i - 1] != 1) asc = false;
            if (pin[i - 1] - pin[i] != 1) desc = false;
        }
        return !asc && !desc;
    }
}

/// <summary>
/// قفل تدريجي بعد المحاولات الفاشلة: بعد 5 محاولات القفل دقيقة، وبيتضاعف لحد 30 دقيقة.
/// مهم خصوصًا للـ PIN لأن عدد احتمالاته قليل، فمن غير القفل ممكن يتخمن بسهولة.
/// </summary>
public static class LoginThrottle
{
    public const int FreeAttempts = 5;
    public static readonly TimeSpan MaxLock = TimeSpan.FromMinutes(30);

    public static DateTime? LockedUntil(int failedCount, DateTime lastFailedUtc, int freeAttempts = FreeAttempts)
    {
        if (failedCount < freeAttempts) return null;
        int exp = Math.Min(failedCount - freeAttempts, 10);
        var lockFor = TimeSpan.FromMinutes(Math.Pow(2, exp));
        if (lockFor > MaxLock) lockFor = MaxLock;
        return lastFailedUtc + lockFor;
    }

    public static bool IsLocked(int failedCount, DateTime lastFailedUtc, DateTime nowUtc, int freeAttempts = FreeAttempts) =>
        LockedUntil(failedCount, lastFailedUtc, freeAttempts) is { } until && nowUtc < until;
}

