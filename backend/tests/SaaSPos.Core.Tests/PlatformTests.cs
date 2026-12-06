using SaaSPos.Core.Audit;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;
using System.Text;

namespace SaaSPos.Core.Tests;

public static class PlatformTests
{
    private static DateTime U(int y, int m, int d, int h = 0) => new(y, m, d, h, 0, 0, DateTimeKind.Utc);

    public static void Run()
    {
        Subscriptions(); Licensing(); Passwords(); AccessTests(); Qr(); Audit(); Orders();
    }

    private static void Subscriptions()
    {
        Console.WriteLine("Subscriptions / Plans");
        var policy = new SubscriptionPolicy(graceDays: 7, warnDays: 14);
        var sub = new SubscriptionInfo(U(2027, 1, 1), U(2028, 1, 1));

        T.Test("Lifecycle boundaries", () =>
        {
            T.Eq(SubscriptionState.NotStarted, policy.Evaluate(sub, U(2026, 12, 31)).State, "before start");
            T.Eq(SubscriptionState.Active, policy.Evaluate(sub, U(2027, 6, 1)).State, "active");
            var soon = policy.Evaluate(sub, U(2027, 12, 25));
            T.True(soon.State == SubscriptionState.ExpiringSoon && soon.DaysRemaining == 7 && soon.CanOperate, "expiring soon");
            var atEnd = policy.Evaluate(sub, U(2028, 1, 1));
            T.True(atEnd.State == SubscriptionState.InGrace && atEnd.CanOperate && atEnd.DaysRemaining == 0, "grace starts at end");
            T.Eq(SubscriptionState.InGrace, policy.Evaluate(sub, U(2028, 1, 7, 23)).State, "last grace hour");
            var dead = policy.Evaluate(sub, U(2028, 1, 8));
            T.True(dead.State == SubscriptionState.Expired && !dead.CanOperate, "expired after grace");
            T.Eq(1, policy.Evaluate(sub, U(2027, 12, 31, 23)).DaysRemaining, "partial day rounds up");
        });

        T.Test("Suspended/cancelled never operate, even inside the dates", () =>
        {
            T.True(!policy.Evaluate(sub with { IsSuspended = true }, U(2027, 6, 1)).CanOperate, "suspended");
            T.True(!policy.Evaluate(sub with { IsCancelled = true }, U(2027, 6, 1)).CanOperate, "cancelled");
        });

        T.Test("Non-UTC and inverted dates are rejected", () =>
        {
            T.Throws<ArgumentException>(() => policy.Evaluate(sub, new DateTime(2027, 6, 1, 0, 0, 0, DateTimeKind.Local)), "local now");
            T.Throws<ArgumentException>(() => policy.Evaluate(new(U(2028, 1, 1), U(2027, 1, 1)), U(2027, 6, 1)), "end<start");
        });

        T.Test("Renew extends from end when active, from now when lapsed", () =>
        {
            var early = policy.Renew(sub, 12, U(2027, 6, 1));
            T.Eq(U(2029, 1, 1), early.EndUtc, "active renew end"); T.Eq(sub.StartUtc, early.StartUtc, "start kept");
            var late = policy.Renew(sub, 12, U(2028, 3, 15));
            T.Eq(U(2029, 3, 15), late.EndUtc, "lapsed renew end"); T.Eq(U(2028, 3, 15), late.StartUtc, "new period start");
            T.True(policy.Renew(sub with { IsSuspended = true }, 1, U(2027, 6, 1)).IsSuspended, "renew does not unsuspend");
            T.Throws<ArgumentOutOfRangeException>(() => policy.Renew(sub, 0, U(2027, 6, 1)), "0 months");
        });

        T.Test("Plan features, add-ons, disabled overrides, limits", () =>
        {
            T.True(!new Entitlements(PlanCatalog.Basic).Has(Features.Captain), "basic has no captain");
            T.True(new Entitlements(PlanCatalog.Pro).Has(Features.QrMenu), "pro qr");
            T.True(!new Entitlements(PlanCatalog.Pro).Has(Features.OnlineStore), "pro no online store");
            T.True(new Entitlements(PlanCatalog.Pro, addOns: [Features.OnlineStore]).Has(Features.OnlineStore), "add-on");
            T.True(!new Entitlements(PlanCatalog.Premium, disabled: [Features.Delivery]).Has(Features.Delivery), "disabled");
            T.Throws<FeatureNotAvailableException>(() => new Entitlements(PlanCatalog.Basic).Require(Features.QrMenu), "require");
            T.Throws<ArgumentException>(() => new Entitlements(PlanCatalog.Basic, addOns: ["nope"]), "unknown add-on");
            T.Throws<LimitExceededException>(() => Entitlements.EnsureCanAdd(5, 5, "users"), "at limit");
            Entitlements.EnsureCanAdd(4, 5, "users"); Entitlements.EnsureCanAdd(1_000_000, null, "users");
        });
    }

    private static void Licensing()
    {
        Console.WriteLine("Offline license");
        var (priv, pub) = LicenseSigner.GenerateKeyPair();
        var now = U(2027, 3, 1);
        var payload = new LicensePayload("t1", "dev-1", "pro", [Features.Captain], now, now.AddDays(10));
        var token = LicenseSigner.Sign(payload, priv);

        T.Test("Valid license verifies", () =>
        {
            var (r, p) = LicenseSigner.Verify(token, pub, "dev-1", now.AddDays(1), now);
            T.Eq(LicenseResult.Valid, r); T.Eq("t1", p!.TenantId);
        });
        T.Test("Tampered payload is rejected", () =>
        {
            var parts = token.Split('.');
            var body = Encoding.UTF8.GetString(Base64Url.Decode(parts[0])).Replace("\"pro\"", "\"max\"");
            var forged = Base64Url.Encode(Encoding.UTF8.GetBytes(body)) + "." + parts[1];
            T.Eq(LicenseResult.InvalidSignature, LicenseSigner.Verify(forged, pub, "dev-1", now, now).Result);
        });
        T.Test("Signature from another key is rejected", () =>
        {
            var (priv2, _) = LicenseSigner.GenerateKeyPair();
            var other = LicenseSigner.Sign(payload, priv2);
            T.Eq(LicenseResult.InvalidSignature, LicenseSigner.Verify(other, pub, "dev-1", now, now).Result);
        });
        T.Test("Wrong device, expiry, clock rollback, garbage", () =>
        {
            T.Eq(LicenseResult.WrongDevice, LicenseSigner.Verify(token, pub, "dev-2", now, now).Result, "device");
            T.Eq(LicenseResult.Expired, LicenseSigner.Verify(token, pub, "dev-1", now.AddDays(11), now).Result, "expired");
            T.Eq(LicenseResult.ClockTampered, LicenseSigner.Verify(token, pub, "dev-1", now.AddDays(1), now.AddDays(5)).Result, "rollback");
            T.Eq(LicenseResult.Valid, LicenseSigner.Verify(token, pub, "dev-1", now.AddDays(5).AddMinutes(-3), now.AddDays(5)).Result, "small drift ok");
            T.Eq(LicenseResult.Malformed, LicenseSigner.Verify("garbage", pub, "dev-1", now, now).Result, "garbage");
            T.Eq(LicenseResult.Malformed, LicenseSigner.Verify("a.b", pub, "dev-1", now, now).Result, "bad parts");
        });
        T.Test("ValidUntil is the earlier of subscription+grace and offline window", () =>
        {
            T.Eq(U(2027, 3, 11), LicenseTerms.ComputeValidUntil(U(2028, 1, 1), 7, U(2027, 3, 1), 10), "offline window wins");
            T.Eq(U(2027, 3, 8), LicenseTerms.ComputeValidUntil(U(2027, 3, 1), 7, U(2027, 3, 1), 30), "subscription wins");
        });
    }

    private static void Passwords()
    {
        Console.WriteLine("Passwords / PIN / throttle");
        T.Test("Password policy", () =>
        {
            T.Eq(0, PasswordPolicy.Validate("Tr0ub4dor&Horse9", "ahmed", "alamal").Count, "strong");
            T.True(PasswordPolicy.Validate("short1").Contains("too_short"), "short");
            T.True(PasswordPolicy.Validate("aaaaaaaaaaaa").Contains("too_repetitive"), "repetitive");
            T.True(PasswordPolicy.Validate("password1").Contains("too_short"), "common+short");
            T.True(PasswordPolicy.Validate("welcome123").Contains("too_common"), "common");
            T.True(PasswordPolicy.Validate("xxAhmedxx99!", "ahmed").Contains("contains_username"), "username");
            T.True(PasswordPolicy.Validate("alamal-2027-ok", null, "alamal").Contains("contains_company"), "company");
            T.True(PasswordPolicy.Validate(null).Contains("empty"), "null");
        });
        T.Test("Hasher: verify, salt, tamper, rehash", () =>
        {
            var h1 = SecretHasher.Hash("S3cret!pass"); var h2 = SecretHasher.Hash("S3cret!pass");
            T.True(h1 != h2, "random salt");
            T.True(SecretHasher.Verify("S3cret!pass", h1), "correct");
            T.True(!SecretHasher.Verify("S3cret!pasS", h1), "wrong");
            T.True(!SecretHasher.Verify("x", "garbage"), "garbage hash");
            T.True(!SecretHasher.Verify("x", "pbkdf2-sha256$abc$AA==$AA=="), "bad iterations");
            T.True(SecretHasher.NeedsRehash(SecretHasher.Hash("x", 1000)), "old iterations");
            T.True(!SecretHasher.NeedsRehash(h1), "current iterations");
        });
        T.Test("PIN policy", () =>
        {
            foreach (var ok in new[] { "4821", "270815", "9035" }) T.True(PinPolicy.IsAcceptable(ok), ok);
            foreach (var bad in new[] { "1234", "1111", "12345", "98765", "12a4", "123", "1234567", "", "0000" })
                T.True(!PinPolicy.IsAcceptable(bad), $"reject '{bad}'");
            T.True(!PinPolicy.IsAcceptable(null), "null");
        });
        T.Test("Throttle escalates and caps", () =>
        {
            var t0 = U(2027, 1, 1);
            T.True(LoginThrottle.LockedUntil(4, t0) is null, "4 fails free");
            T.Eq(t0.AddMinutes(1), LoginThrottle.LockedUntil(5, t0)!.Value, "5th = 1 min");
            T.Eq(t0.AddMinutes(2), LoginThrottle.LockedUntil(6, t0)!.Value, "6th = 2 min");
            T.Eq(t0.AddMinutes(30), LoginThrottle.LockedUntil(40, t0)!.Value, "capped");
            T.True(LoginThrottle.IsLocked(5, t0, t0.AddSeconds(30)), "locked");
            T.True(!LoginThrottle.IsLocked(5, t0, t0.AddSeconds(61)), "unlocked");
        });
    }

    private static void AccessTests()
    {
        Console.WriteLine("Permissions / company code");
        T.Test("Role permissions and supervisor gating", () =>
        {
            var cashier = Roles.PermissionsOf(Roles.Cashier);
            T.Eq(Access.Decision.Allowed, Access.Decide(cashier, Permission.OrdersCreate), "cashier sells");
            T.Eq(Access.Decision.NeedsSupervisor, Access.Decide(cashier, Permission.OrdersRefund), "cashier refund needs PIN");
            T.Eq(Access.Decision.Denied, Access.Decide(cashier, Permission.UsersManage), "cashier users denied");
            T.Eq(Access.Decision.Allowed, Access.Decide(Roles.PermissionsOf(Roles.Manager), Permission.OrdersRefund), "manager refund");
            T.Eq(Access.Decision.Denied, Access.Decide(Roles.PermissionsOf(Roles.Kitchen), Permission.OrdersCreate), "kitchen");
            T.Eq(Access.Decision.Denied, Access.Decide(Roles.PermissionsOf("Unknown"), Permission.OrdersCreate), "unknown role");
            T.True(!Roles.PermissionsOf(Roles.Manager).Contains(Permission.UsersManage), "manager cannot manage users");
        });
        T.Test("Company code validation", () =>
        {
            T.Eq("al-amal", CompanyCode.Normalize("  Al-Amal "), "normalize");
            foreach (var ok in new[] { "alamal", "al-amal", "r2d2", new string('a', 30) }) T.True(CompanyCode.IsValid(ok), ok);
            foreach (var bad in new[] { "ab", "admin", "a--b", "-abc", "abc-", "abc_d", new string('a', 31), "", "عربي" })
                T.True(!CompanyCode.IsValid(bad), $"reject '{bad}'");
        });
    }

    private static void Qr()
    {
        Console.WriteLine("QR tokens");
        var secret = new byte[32]; Random.Shared.NextBytes(secret);
        T.Test("QR token round-trip, tamper, version, wrong secret", () =>
        {
            var tok = QrToken.Create("t1", 7, 1, secret);
            var c = QrToken.Verify(tok, secret, 1);
            T.True(c is { TenantId: "t1", TableId: 7 }, "valid");
            T.True(QrToken.Verify(tok, secret, 2) is null, "revoked by version bump");
            var other = new byte[32]; Random.Shared.NextBytes(other);
            T.True(QrToken.Verify(tok, other, 1) is null, "wrong secret");
            var parts = tok.Split('.');
            var forged = $"v1.{Base64Url.Encode(Encoding.UTF8.GetBytes("t1|8|1"))}.{parts[2]}";
            T.True(QrToken.Verify(forged, secret, 1) is null, "changed table id");
            foreach (var junk in new[] { "", "x", "v1.a.b", "v2.a.b", "v1..", null }) T.True(QrToken.Verify(junk, secret, 1) is null, $"junk '{junk}'");
            T.Throws<ArgumentException>(() => QrToken.Create("t1", 1, 1, new byte[8]), "short secret");
        });
    }

    private static List<AuditEntry> BuildChain(int n)
    {
        var list = new List<AuditEntry>(); string prev = AuditChain.GenesisHash;
        for (int i = 1; i <= n; i++)
        {
            var e = AuditChain.Seal(new AuditEntry(i, "t1", "u1", "Update", "Product", $"{i}", "{\"price\":\"10\"}", "{\"price\":\"12\"}",
                null, U(2027, 1, 1, i), "", ""), prev);
            list.Add(e); prev = e.Hash;
        }
        return list;
    }

    private static void Audit()
    {
        Console.WriteLine("Audit");
        T.Test("Diff reports changes and masks secrets", () =>
        {
            var before = new Dictionary<string, object?> { ["Price"] = 10m, ["Name"] = "Tea", ["PasswordHash"] = "abc", ["Same"] = 1 };
            var after = new Dictionary<string, object?> { ["Price"] = 12.5m, ["Name"] = "Tea", ["PasswordHash"] = "xyz", ["Same"] = 1, ["New"] = true };
            var d = AuditDiff.Compute(before, after);
            T.Eq(3, d.Count, "changed fields");
            T.True(d.Any(x => x is { Field: "Price", Old: "10", New: "12.5" }), "price");
            T.True(d.Any(x => x is { Field: "PasswordHash", Old: "***", New: "***" }), "masked");
            T.True(d.Any(x => x is { Field: "New", Old: null, New: "True" }), "added field");
            T.True(!d.Any(x => x.Field is "Name" or "Same"), "unchanged excluded");
            T.True(AuditDiff.ToJson(d).NewJson!.Contains("12.5") && !AuditDiff.ToJson(d).NewJson!.Contains("xyz"), "no secret in json");
        });
        T.Test("Chain: intact, edited, deleted, reordered, truncated-head", () =>
        {
            var chain = BuildChain(6);
            T.True(AuditChain.FindFirstBreak(chain) is null, "intact");

            var edited = chain.ToList(); edited[2] = edited[2] with { NewJson = "{\"price\":\"1\"}" };
            T.Eq(3L, AuditChain.FindFirstBreak(edited), "edit detected at seq 3");

            var deleted = chain.ToList(); deleted.RemoveAt(2);
            T.Eq(4L, AuditChain.FindFirstBreak(deleted), "deletion detected");

            var reordered = chain.ToList(); (reordered[1], reordered[2]) = (reordered[2], reordered[1]);
            T.True(AuditChain.FindFirstBreak(reordered) is not null, "reorder detected");

            var rehashed = chain.ToList();
            rehashed[2] = rehashed[2] with { Reason = "x" };
            rehashed[2] = rehashed[2] with { Hash = AuditChain.ComputeHash(rehashed[2].PrevHash, rehashed[2]) };
            T.Eq(4L, AuditChain.FindFirstBreak(rehashed), "even a re-hashed edit breaks the next link");
        });
    }

    private static void Orders()
    {
        Console.WriteLine("Order state machine");
        T.Test("Initial status per source", () =>
        {
            T.Eq(OrderStatus.PendingApproval, OrderStateMachine.InitialStatus(OrderSource.QrMenu));
            T.Eq(OrderStatus.PendingApproval, OrderStateMachine.InitialStatus(OrderSource.OnlineWeb));
            T.Eq(OrderStatus.Confirmed, OrderStateMachine.InitialStatus(OrderSource.Captain));
            T.Eq(OrderStatus.Confirmed, OrderStateMachine.InitialStatus(OrderSource.Cashier));
        });
        T.Test("Transitions", () =>
        {
            T.True(OrderStateMachine.CanTransition(OrderStatus.PendingApproval, OrderStatus.Confirmed), "approve");
            T.True(!OrderStateMachine.CanTransition(OrderStatus.PendingApproval, OrderStatus.InKitchen), "no skip approval");
            T.True(!OrderStateMachine.CanTransition(OrderStatus.Completed, OrderStatus.InKitchen), "completed is final");
            T.True(!OrderStateMachine.CanTransition(OrderStatus.Cancelled, OrderStatus.Confirmed), "cancelled is final");
            T.Throws<InvalidOperationException>(() => OrderStateMachine.EnsureTransition(OrderStatus.Rejected, OrderStatus.Confirmed), "ensure");
            foreach (var s in Enum.GetValues<OrderStatus>()) _ = OrderStateMachine.CanTransition(s, OrderStatus.Completed); // كل حالة معرّفة
            foreach (var s in Enum.GetValues<PaymentStatus>()) _ = OrderStateMachine.CanTransition(s, PaymentStatus.Paid);
        });
        T.Test("Manual payment verification rules", () =>
        {
            T.True(OrderStateMachine.CanVerifyManualPayment(PaymentStatus.AwaitingVerification, true, "TX123"), "ok");
            T.True(!OrderStateMachine.CanVerifyManualPayment(PaymentStatus.AwaitingVerification, false, "TX123"), "no permission");
            T.True(!OrderStateMachine.CanVerifyManualPayment(PaymentStatus.AwaitingVerification, true, " "), "no reference");
            T.True(!OrderStateMachine.CanVerifyManualPayment(PaymentStatus.Paid, true, "TX123"), "already paid");
            T.True(!OrderStateMachine.CanTransition(PaymentStatus.Unpaid, PaymentStatus.Refunded), "cannot refund unpaid");
        });
    }
}
