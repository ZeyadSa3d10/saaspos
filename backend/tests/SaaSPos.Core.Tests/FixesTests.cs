using SaaSPos.Core.Audit;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;
using System.Security.Cryptography;

namespace SaaSPos.Core.Tests;

/// <summary>اختبارات الإصلاحات اللي اتعملت بعد المراجعة.</summary>
public static class FixesTests
{
    private static DateTime U(int y, int m, int d, int h = 0) => new(y, m, d, h, 0, 0, DateTimeKind.Utc);

    public static void Run()
    {
        Console.WriteLine("Review fixes");

        T.Test("Tax-inclusive: 114 includes 14 tax", () =>
        {
            var t = OrderCalculator.Calculate([new("A", 114m, 1m)], new PricingRules(0m, 14m, true, PricesIncludeTax: true));
            T.Eq(114m, t.Total); T.Eq(14m, t.Tax); T.Eq(100m, t.NetAfterDiscount); T.Eq(114m, t.Lines[0].Value);
        });

        T.Test("Tax-inclusive: discount reduces the extracted tax", () =>
        {
            var t = OrderCalculator.Calculate([new("A", 114m, 2m)], new PricingRules(0m, 14m, true, true),
                new DiscountInput(DiscountKind.Percent, 50m), 10m);
            T.Eq(114m + 10m, t.Total); T.Eq(14m, t.Tax); T.Eq(124m, t.Total, "delivery added after");
        });

        T.Test("Tax-inclusive with a service charge is rejected", () =>
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 10m, 1m)], new PricingRules(12m, 14m, true, true)), "service+inclusive"));

        T.Test("PROPERTY: tax-inclusive orders keep every invariant and refunds sum exactly", () =>
        {
            var rnd = new Random(99);
            for (int n = 0; n < 3000; n++)
            {
                var lines = Enumerable.Range(0, rnd.Next(1, 9))
                    .Select(i => new OrderLineInput($"L{i}", rnd.Next(1, 100000) / 100m, rnd.Next(1, 5000) / 1000m)).ToList();
                var rules = new PricingRules(0m, rnd.Next(0, 201) / 10m, true, true);
                var disc = rnd.Next(3) switch
                {
                    0 => DiscountInput.None,
                    1 => new DiscountInput(DiscountKind.Percent, rnd.Next(0, 1001) / 10m),
                    _ => new DiscountInput(DiscountKind.Fixed, rnd.Next(0, 200000) / 100m)
                };
                decimal delivery = rnd.Next(0, 5000) / 100m;
                var t = OrderCalculator.Calculate(lines, rules, disc, delivery);
                T.Eq(t.Total, t.Subtotal - t.Discount + t.Delivery, "inclusive total");
                T.Eq(t.Total, t.NetAfterDiscount + t.Service + t.Tax + t.Delivery, "components");
                T.Eq(t.Total - t.Delivery, t.Lines.Sum(l => l.Value), "lines sum");
                T.Eq(t.Tax, t.Lines.Sum(l => l.TaxShare), "tax shares");
                var all = RefundCalculator.Calculate(t, t.Lines.Select(l => new RefundLineRequest(l.Id, l.Quantity)).ToList());
                T.Eq(t.Total - t.Delivery, all.Amount, "full refund");
            }
        });

        T.Test("Audit: hash does not depend on DateTime.Kind or machine time zone", () =>
        {
            var utc = new AuditEntry(1, "t", "u", "Create", "X", "1", null, null, null, U(2027, 5, 1, 10), "", "");
            var unspecified = utc with { CreatedUtc = DateTime.SpecifyKind(utc.CreatedUtc, DateTimeKind.Unspecified) };
            T.Eq(AuditChain.ComputeHash(AuditChain.GenesisHash, utc), AuditChain.ComputeHash(AuditChain.GenesisHash, unspecified));
        });

        T.Test("Audit: keyed chain resists a DB-side re-hash", () =>
        {
            var key = RandomNumberGenerator.GetBytes(32);
            var list = new List<AuditEntry>(); string prev = AuditChain.GenesisHash;
            for (int i = 1; i <= 4; i++)
            {
                var e = AuditChain.Seal(new AuditEntry(i, "t", "u", "Update", "P", $"{i}", null, "{}", null, U(2027, 1, i), "", ""), prev, key);
                list.Add(e); prev = e.Hash;
            }
            T.True(AuditChain.FindFirstBreak(list, key) is null, "intact with key");
            T.True(AuditChain.FindFirstBreak(list) is not null, "wrong (null) key does not validate");

            // مهاجم بيعدّل السجل 2 ويعيد حساب كل السلسلة بـ SHA256 العادي (من غير المفتاح)
            var forged = new List<AuditEntry>(); string p = AuditChain.GenesisHash;
            foreach (var e in list)
            {
                var edit = e.Seq == 2 ? e with { NewJson = "{\"hacked\":1}" } : e;
                var s = AuditChain.Seal(edit, p); forged.Add(s); p = s.Hash;
            }
            T.Eq(1L, AuditChain.FindFirstBreak(forged, key), "forged chain rejected");
            T.Throws<ArgumentException>(() => AuditChain.ComputeHash(prev, list[0], new byte[8]), "short key");
        });

        T.Test("License: clock before issue date is tampering; key rotation by KeyId", () =>
        {
            var (priv1, pub1) = LicenseSigner.GenerateKeyPair();
            var (priv2, pub2) = LicenseSigner.GenerateKeyPair();
            var now = U(2027, 3, 1);
            var p1 = new LicensePayload("t", "d", "pro", [], now, now.AddDays(10), "k1");
            var p2 = p1 with { KeyId = "k2" };
            var keys = new Dictionary<string, string> { ["k1"] = pub1, ["k2"] = pub2 };
            T.Eq(LicenseResult.Valid, LicenseSigner.Verify(LicenseSigner.Sign(p1, priv1), keys, "d", now.AddDays(1), now).Result, "k1");
            T.Eq(LicenseResult.Valid, LicenseSigner.Verify(LicenseSigner.Sign(p2, priv2), keys, "d", now.AddDays(1), now).Result, "k2");
            T.Eq(LicenseResult.InvalidSignature, LicenseSigner.Verify(LicenseSigner.Sign(p2, priv1), keys, "d", now, now).Result, "kid/key mismatch");
            T.Eq(LicenseResult.InvalidSignature, LicenseSigner.Verify(LicenseSigner.Sign(p1 with { KeyId = "k9" }, priv1), keys, "d", now, now).Result, "unknown kid");
            // lastSeen اتعدّل محليًا لتاريخ قديم، بس الساعة لسه قبل تاريخ الإصدار
            T.Eq(LicenseResult.ClockTampered, LicenseSigner.Verify(LicenseSigner.Sign(p1, priv1), pub1, "d", now.AddDays(-3), now.AddDays(-30)).Result, "before issue");
        });

        T.Test("Renew: end-of-month anchor does not drift", () =>
        {
            var policy = new SubscriptionPolicy();
            var sub = new SubscriptionInfo(U(2027, 1, 31), U(2027, 2, 28));
            var r = policy.Renew(sub, 1, U(2027, 2, 10));
            T.Eq(U(2027, 3, 31), r.EndUtc, "back to the 31st");
            T.Eq(U(2027, 4, 30), policy.Renew(r, 1, U(2027, 3, 10)).EndUtc, "April has 30");
            var unrelated = policy.Renew(new SubscriptionInfo(U(2027, 1, 1), U(2027, 2, 14)), 1, U(2027, 2, 1));
            T.Eq(U(2027, 3, 14), unrelated.EndUtc, "non-anchored end falls back to plain AddMonths");
        });

        T.Test("Password policy: digits-only and a bigger common list", () =>
        {
            T.True(PasswordPolicy.Validate("8392017465").Contains("digits_only"), "digits");
            T.True(PasswordPolicy.Validate("changeme123").Contains("too_common"), "common");
            T.True(PasswordPolicy.Validate("Tr0ub4dor&3xyz").Count == 0, "good password");
        });
    }
}
