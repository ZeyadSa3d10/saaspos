using SaaSPos.Core.Billing;
using SaaSPos.Core.Money;

namespace SaaSPos.Core.Tests;

public static class BillingTests
{
    private static readonly PricingRules Std = new(12m, 14m);

    private static OrderTotals Sample() => OrderCalculator.Calculate(
        [new("A", 45.50m, 2m), new("B", 30.00m, 1m)], Std, new DiscountInput(DiscountKind.Percent, 10m), 15m);

    public static void Run()
    {
        Console.WriteLine("Money / Billing");

        T.Test("Round is half-away-from-zero", () =>
        {
            T.Eq(0.01m, MoneyMath.Round(0.005m)); T.Eq(-0.01m, MoneyMath.Round(-0.005m));
            T.Eq(2.68m, MoneyMath.Round(2.675m)); T.Eq(2.67m, MoneyMath.Round(2.674m));
        });

        T.Test("Worked example matches hand calculation", () =>
        {
            var t = Sample();
            T.Eq(121.00m, t.Subtotal, "subtotal"); T.Eq(12.10m, t.Discount, "discount");
            T.Eq(108.90m, t.NetAfterDiscount, "net"); T.Eq(13.07m, t.Service, "service");
            T.Eq(121.97m, t.TaxableBase, "taxable base"); T.Eq(17.08m, t.Tax, "tax");
            T.Eq(154.05m, t.Total, "total");
        });

        T.Test("Tax only, no discount or service", () =>
        {
            var t = OrderCalculator.Calculate([new("A", 100m, 1m)], new(0m, 14m));
            T.Eq(14.00m, t.Tax); T.Eq(114.00m, t.Total);
        });

        T.Test("TaxOnService=false taxes net only", () =>
        {
            var t = OrderCalculator.Calculate([new("A", 100m, 1m)], new(10m, 14m, false));
            T.Eq(14.00m, t.Tax); T.Eq(124.00m, t.Total);
        });

        T.Test("Fractional quantity rounds per line", () =>
        {
            var t = OrderCalculator.Calculate([new("A", 0.01m, 0.5m)], new(0m, 0m));
            T.Eq(0.01m, t.Subtotal);
        });

        T.Test("Fixed discount is capped at subtotal; delivery untouched", () =>
        {
            var t = OrderCalculator.Calculate([new("A", 50m, 1m)], Std, new DiscountInput(DiscountKind.Fixed, 80m), 10m);
            T.Eq(50m, t.Discount); T.Eq(0m, t.Service); T.Eq(0m, t.Tax); T.Eq(10m, t.Total);
        });

        T.Test("Invalid inputs are rejected", () =>
        {
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([], Std), "empty");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 10m, 0m)], Std), "zero qty");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 10m, -1m)], Std), "negative qty");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 10.001m, 1m)], Std), "3-decimal price");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", -1m, 1m)], Std), "negative price");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 1m, 1m), new("A", 1m, 1m)], Std), "dup ids");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 1m, 1m)], Std, new(DiscountKind.Percent, 101m)), "discount>100");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 1m, 1m)], new(-1m, 14m)), "neg service");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 1m, 1m)], Std, null, -5m), "neg delivery");
            T.Throws<ArgumentException>(() => OrderCalculator.Calculate([new("A", 2_000_000m, 1m)], Std), "price too large");
        });

        T.Test("Allocate never loses or creates a cent", () =>
        {
            var a = MoneyMath.Allocate(10.00m, [1m, 1m, 1m]);
            T.Eq(10.00m, a.Sum()); T.Eq(3.34m, a[0]); T.Eq(3.33m, a[1]);
            var b = MoneyMath.Allocate(0.01m, [1m, 1m]);
            T.Eq(0.01m, b.Sum());
            T.Eq(0m, MoneyMath.Allocate(0m, [0m, 0m]).Sum());
            T.Throws<InvalidOperationException>(() => MoneyMath.Allocate(1m, [0m, 0m]), "money over zero weights");
        });

        T.Test("PROPERTY: 5000 random orders keep every invariant", () =>
        {
            var rnd = new Random(42);
            for (int n = 0; n < 5000; n++)
            {
                int count = rnd.Next(1, 9);
                var lines = Enumerable.Range(0, count)
                    .Select(i => new OrderLineInput($"L{i}", rnd.Next(0, 100000) / 100m, rnd.Next(1, 5000) / 1000m)).ToList();
                var rules = new PricingRules(rnd.Next(0, 201) / 10m, rnd.Next(0, 201) / 10m, rnd.Next(2) == 0);
                var disc = rnd.Next(3) switch
                {
                    0 => DiscountInput.None,
                    1 => new DiscountInput(DiscountKind.Percent, rnd.Next(0, 1001) / 10m),
                    _ => new DiscountInput(DiscountKind.Fixed, rnd.Next(0, 200000) / 100m)
                };
                decimal delivery = rnd.Next(0, 5000) / 100m;
                var t = OrderCalculator.Calculate(lines, rules, disc, delivery);

                T.Eq(t.Total, t.NetAfterDiscount + t.Service + t.Tax + t.Delivery, "total=components");
                T.Eq(t.Total - t.Delivery, t.Lines.Sum(l => l.Value), "lines sum");
                T.Eq(t.Discount, t.Lines.Sum(l => l.DiscountShare), "discount shares");
                T.Eq(t.Service, t.Lines.Sum(l => l.ServiceShare), "service shares");
                T.Eq(t.Tax, t.Lines.Sum(l => l.TaxShare), "tax shares");
                T.True(t.Total >= 0 && t.Discount <= t.Subtotal, "non-negative");
                T.True(t.Lines.All(l => l.Value >= 0 && l.DiscountShare <= l.Gross), "line sanity");
            }
        });

        T.Test("Refund: two halves of a line equal the full line value", () =>
        {
            var t = Sample();
            var lineA = t.Lines.First(l => l.Id == "A");
            var r1 = RefundCalculator.Calculate(t, [new("A", 1m)]);
            var r2 = RefundCalculator.Calculate(t, [new("A", 1m)], [new("A", 1m, r1.Amount)]);
            T.Eq(lineA.Value, r1.Amount + r2.Amount, "line A total refunded");
        });

        T.Test("Refund: all lines refunded = order total minus delivery", () =>
        {
            var t = Sample();
            var r = RefundCalculator.Calculate(t, [new("A", 2m), new("B", 1m)]);
            T.Eq(t.Total - t.Delivery, r.Amount);
        });

        T.Test("Refund: over-refund and unknown line are rejected", () =>
        {
            var t = Sample();
            T.Throws<ArgumentException>(() => RefundCalculator.Calculate(t, [new("A", 3m)]), "qty too high");
            T.Throws<ArgumentException>(() => RefundCalculator.Calculate(t, [new("Z", 1m)]), "unknown");
            T.Throws<ArgumentException>(() => RefundCalculator.Calculate(t, [new("A", 1m), new("A", 1m)]), "duplicate");
            T.Throws<ArgumentException>(() => RefundCalculator.Calculate(t, [new("A", 2m)], [new("A", 1m, 10m)]), "exceeds remaining");
        });

        T.Test("PROPERTY: random partial refunds always sum to the exact total", () =>
        {
            var rnd = new Random(7);
            for (int n = 0; n < 1500; n++)
            {
                var lines = Enumerable.Range(0, rnd.Next(1, 6))
                    .Select(i => new OrderLineInput($"L{i}", rnd.Next(1, 50000) / 100m, rnd.Next(1, 8))).ToList();
                var t = OrderCalculator.Calculate(lines, new(12m, 14m), new(DiscountKind.Percent, rnd.Next(0, 300) / 10m), 0m);

                var prior = new List<PriorRefund>();
                decimal refunded = 0;
                foreach (var line in t.Lines)
                {
                    decimal left = line.Quantity;
                    while (left > 0)
                    {
                        decimal take = left == 1 ? 1 : rnd.Next(1, (int)left + 1);
                        var r = RefundCalculator.Calculate(t, [new(line.Id, take)], prior);
                        prior.Add(new(line.Id, take, r.Amount));
                        refunded += r.Amount;
                        left -= take;
                    }
                }
                T.Eq(t.Total, refunded, "sum of all partial refunds");
            }
        });

        T.Test("Payments: exact split, change, underpay", () =>
        {
            var exact = PaymentAllocator.Allocate(154.05m, [new(PaymentMethod.VodafoneCash, 54.05m), new(PaymentMethod.Cash, 100m)]);
            T.True(exact.IsFullyPaid && exact.Change == 0m, "exact");

            var change = PaymentAllocator.Allocate(154.05m, [new(PaymentMethod.Cash, 200m)]);
            T.Eq(45.95m, change.Change, "change"); T.Eq(154.05m, change.Applied, "applied");

            var split = PaymentAllocator.Allocate(154.05m, [new(PaymentMethod.InstaPay, 50m), new(PaymentMethod.Cash, 120m)]);
            T.Eq(15.95m, split.Change, "split change"); T.Eq(154.05m, split.Applied, "split applied");

            var under = PaymentAllocator.Allocate(154.05m, [new(PaymentMethod.Cash, 100m)]);
            T.True(!under.IsFullyPaid && under.Remaining == 54.05m && under.Change == 0m, "under");
        });

        T.Test("Payments: invalid payments are rejected", () =>
        {
            T.Throws<ArgumentException>(() => PaymentAllocator.Allocate(100m, [new(PaymentMethod.Card, 120m)]), "card overpay");
            T.Throws<ArgumentException>(() => PaymentAllocator.Allocate(100m, [new(PaymentMethod.Cash, 0m)]), "zero");
            T.Throws<ArgumentException>(() => PaymentAllocator.Allocate(100m, [new(PaymentMethod.Cash, 10.001m)]), "3 decimals");
        });
    }
}
