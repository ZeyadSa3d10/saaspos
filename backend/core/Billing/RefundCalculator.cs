using SaaSPos.Core.Money;

namespace SaaSPos.Core.Billing;

public sealed record RefundLineRequest(string LineId, decimal Quantity);
public sealed record PriorRefund(string LineId, decimal Quantity, decimal Amount);
public sealed record LineRefund(string LineId, decimal Quantity, decimal Amount);
public sealed record RefundResult(IReadOnlyList<LineRefund> Lines, decimal Amount);

/// <summary>
/// مرتجع جزئي/كلي بدون أي فرق قروش: آخر مرتجع لبند بيأخد "الباقي" بالظبط،
/// فمجموع كل المرتجعات لبند = قيمته الكاملة (شاملة نصيبه من الخصم والخدمة والضريبة).
/// رسوم التوصيل مش بتدخل هنا (بتتعامل كمرتجع منفصل بقرار المدير).
/// </summary>
public static class RefundCalculator
{
    public static RefundResult Calculate(
        OrderTotals totals,
        IReadOnlyList<RefundLineRequest> requests,
        IReadOnlyList<PriorRefund>? prior = null)
    {
        prior ??= Array.Empty<PriorRefund>();
        if (requests.Count == 0) throw new ArgumentException("No refund lines.", nameof(requests));
        if (requests.Select(r => r.LineId).Distinct().Count() != requests.Count)
            throw new ArgumentException("Duplicate line in refund request.", nameof(requests));

        var result = new List<LineRefund>();
        foreach (var req in requests)
        {
            var line = totals.Lines.FirstOrDefault(l => l.Id == req.LineId)
                       ?? throw new ArgumentException($"Unknown line '{req.LineId}'.");
            if (req.Quantity <= 0 || !MoneyMath.HasValidScale(req.Quantity, 3))
                throw new ArgumentException($"Invalid refund quantity for '{req.LineId}'.");

            decimal priorQty = prior.Where(p => p.LineId == line.Id).Sum(p => p.Quantity);
            decimal priorAmt = prior.Where(p => p.LineId == line.Id).Sum(p => p.Amount);
            decimal remainingQty = line.Quantity - priorQty;
            decimal remainingValue = line.Value - priorAmt;

            if (remainingQty < 0 || remainingValue < 0) throw new InvalidOperationException("Prior refunds exceed the line.");
            if (req.Quantity > remainingQty) throw new ArgumentException($"Refund quantity exceeds remaining for '{req.LineId}'.");

            decimal amount = req.Quantity == remainingQty
                ? remainingValue
                : Math.Min(MoneyMath.Round(line.Value * req.Quantity / line.Quantity), remainingValue);

            result.Add(new LineRefund(line.Id, req.Quantity, amount));
        }

        return new RefundResult(result, result.Sum(r => r.Amount));
    }
}
