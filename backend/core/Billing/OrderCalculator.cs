using SaaSPos.Core.Money;

namespace SaaSPos.Core.Billing;

public enum DiscountKind { None = 0, Percent = 1, Fixed = 2 }

public sealed record OrderLineInput(string Id, decimal UnitPrice, decimal Quantity);

public sealed record DiscountInput(DiscountKind Kind, decimal Value)
{
    public static DiscountInput None { get; } = new(DiscountKind.None, 0m);
}

/// <param name="ServicePercent">نسبة الخدمة % (مثلًا 12)</param>
/// <param name="TaxPercent">نسبة الضريبة % (مثلًا 14)</param>
/// <param name="TaxOnService">لو true الضريبة بتتحسب على (الصافي + الخدمة) وده المعمول به عادة.</param>
/// <param name="PricesIncludeTax">When true, item prices already include tax (supermarket/retail). Not supported together with a service charge.</param>
public sealed record PricingRules(decimal ServicePercent, decimal TaxPercent, bool TaxOnService = true, bool PricesIncludeTax = false);

public sealed record LineAmount(
    string Id, decimal Quantity, decimal UnitPrice,
    decimal Gross, decimal DiscountShare, decimal ServiceShare, decimal TaxShare, bool TaxIncludedInGross = false)
{
    /// <summary>القيمة النهائية للبند شاملة نصيبه من الخصم والخدمة والضريبة.</summary>
    public decimal Value => Gross - DiscountShare + ServiceShare + (TaxIncludedInGross ? 0m : TaxShare);
}

public sealed record OrderTotals(
    decimal Subtotal, decimal Discount, decimal NetAfterDiscount,
    decimal Service, decimal TaxableBase, decimal Tax,
    decimal Delivery, decimal Total, IReadOnlyList<LineAmount> Lines);

/// <summary>
/// ترتيب الحساب (ثابت وموثّق):
///  1) إجمالي كل بند = تقريب(السعر × الكمية)           → Subtotal = مجموع البنود
///  2) الخصم: نسبة من Subtotal أو مبلغ ثابت (لا يتعدى Subtotal) → Net = Subtotal − الخصم
///  3) الخدمة = تقريب(Net × نسبة الخدمة)
///  4) الضريبة = تقريب((Net + الخدمة) × نسبة الضريبة)   (أو على Net فقط لو TaxOnService=false)
///  5) التوصيل بيتضاف بعد كده: لا خصم عليه ولا ضريبة ولا خدمة
///  6) Total = Net + الخدمة + الضريبة + التوصيل
/// </summary>
public static class OrderCalculator
{
    public const decimal MaxUnitPrice = 1_000_000m;
    public const decimal MaxQuantity = 100_000m;
    public const int MaxLines = 500;

    public static OrderTotals Calculate(
        IReadOnlyList<OrderLineInput> lines,
        PricingRules rules,
        DiscountInput? discount = null,
        decimal deliveryFee = 0m)
    {
        discount ??= DiscountInput.None;
        Validate(lines, rules, discount, deliveryFee);

        var gross = lines.Select(l => MoneyMath.Round(l.UnitPrice * l.Quantity)).ToArray();
        decimal subtotal = gross.Sum();

        decimal discountAmount = discount.Kind switch
        {
            DiscountKind.None => 0m,
            DiscountKind.Percent => MoneyMath.PercentOf(subtotal, discount.Value),
            DiscountKind.Fixed => Math.Min(discount.Value, subtotal),
            _ => throw new ArgumentOutOfRangeException(nameof(discount))
        };

        bool inclusive = rules.PricesIncludeTax;
        decimal payable = subtotal - discountAmount;                 // tax-inclusive when PricesIncludeTax
        decimal service, taxableBase, tax, net, total;
        if (inclusive)
        {
            // Tax is extracted from the inclusive price: tax = payable x t / (100 + t). No service charge in this mode.
            service = 0m;
            tax = MoneyMath.Round(payable * rules.TaxPercent / (100m + rules.TaxPercent));
            net = payable - tax;
            taxableBase = net;
            total = payable + deliveryFee;
        }
        else
        {
            net = payable;
            service = MoneyMath.PercentOf(net, rules.ServicePercent);
            taxableBase = rules.TaxOnService ? net + service : net;
            tax = MoneyMath.PercentOf(taxableBase, rules.TaxPercent);
            total = net + service + tax + deliveryFee;
        }

        // Distribute discount/service/tax over the lines (sums must match to the cent for refunds)
        var discShares = MoneyMath.Allocate(discountAmount, gross);
        var netPerLine = gross.Select((g, i) => g - discShares[i]).ToArray();
        var svcShares = MoneyMath.Allocate(service, netPerLine);
        var taxWeights = inclusive || !rules.TaxOnService
            ? netPerLine
            : netPerLine.Select((n, i) => n + svcShares[i]).ToArray();
        var taxShares = MoneyMath.Allocate(tax, taxWeights);

        var lineAmounts = lines.Select((l, i) =>
            new LineAmount(l.Id, l.Quantity, l.UnitPrice, gross[i], discShares[i], svcShares[i], taxShares[i], inclusive)).ToArray();

        // Internal invariants: if any fails it is a programming error and we must stop rather than print a wrong invoice
        if (lineAmounts.Sum(l => l.Value) + deliveryFee != total)
            throw new InvalidOperationException("Invariant violated: line values + delivery != total.");
        if (total != net + service + tax + deliveryFee)
            throw new InvalidOperationException("Invariant violated: total components mismatch.");
        return new OrderTotals(subtotal, discountAmount, net, service, taxableBase, tax, deliveryFee, total, lineAmounts);
    }

    private static void Validate(IReadOnlyList<OrderLineInput> lines, PricingRules rules, DiscountInput discount, decimal delivery)
    {
        if (lines.Count == 0) throw new ArgumentException("Order has no lines.", nameof(lines));
        if (lines.Count > MaxLines) throw new ArgumentException($"Too many lines (max {MaxLines}).", nameof(lines));
        if (lines.Select(l => l.Id).Distinct().Count() != lines.Count)
            throw new ArgumentException("Duplicate line ids.", nameof(lines));

        foreach (var l in lines)
        {
            if (string.IsNullOrWhiteSpace(l.Id)) throw new ArgumentException("Line id is required.");
            if (l.UnitPrice < 0 || l.UnitPrice > MaxUnitPrice || !MoneyMath.HasValidScale(l.UnitPrice))
                throw new ArgumentException($"Invalid unit price on line '{l.Id}'.");
            if (l.Quantity <= 0 || l.Quantity > MaxQuantity || !MoneyMath.HasValidScale(l.Quantity, 3))
                throw new ArgumentException($"Invalid quantity on line '{l.Id}'.");
        }

        if (rules.ServicePercent < 0 || rules.ServicePercent > 100) throw new ArgumentException("Invalid service percent.");
        if (rules.TaxPercent < 0 || rules.TaxPercent > 100) throw new ArgumentException("Invalid tax percent.");
        if (rules.PricesIncludeTax && rules.ServicePercent != 0) throw new ArgumentException("Tax-inclusive pricing does not support a service charge.");

        if (discount.Kind == DiscountKind.Percent && (discount.Value < 0 || discount.Value > 100))
            throw new ArgumentException("Invalid discount percent.");
        if (discount.Kind == DiscountKind.Fixed && (discount.Value < 0 || !MoneyMath.HasValidScale(discount.Value)))
            throw new ArgumentException("Invalid fixed discount.");
        if (discount.Kind == DiscountKind.None && discount.Value != 0)
            throw new ArgumentException("Discount value given without a discount kind.");

        if (delivery < 0 || delivery > MaxUnitPrice || !MoneyMath.HasValidScale(delivery))
            throw new ArgumentException("Invalid delivery fee.");
    }
}

