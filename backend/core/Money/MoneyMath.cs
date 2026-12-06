namespace SaaSPos.Core.Money;

/// <summary>
/// كل الحسابات المالية في النظام بتعدي من هنا. decimal فقط (مفيش double/float أبدًا)،
/// والتقريب دايمًا "نصف لأعلى بعيدًا عن الصفر" (0.005 → 0.01) زي الفواتير المعتادة.
/// </summary>
public static class MoneyMath
{
    public const int Scale = 2;

    public static decimal Round(decimal value) =>
        Math.Round(value, Scale, MidpointRounding.AwayFromZero);

    public static decimal PercentOf(decimal amount, decimal percent) =>
        Round(amount * percent / 100m);

    /// <summary>هل القيمة عدد صحيح من الـ scale المطلوب (مثلًا قرشين)؟</summary>
    public static bool HasValidScale(decimal value, int scale = Scale) =>
        value == decimal.Round(value, scale);

    public static long ToMinorUnits(decimal value)
    {
        if (!HasValidScale(value)) throw new ArgumentException("Amount has more than 2 decimal places.", nameof(value));
        return decimal.ToInt64(value * 100m);
    }

    public static decimal FromMinorUnits(long minor) => minor / 100m;

    /// <summary>
    /// توزيع مبلغ على أوزان بطريقة "أكبر باقي" (Largest Remainder): مجموع الأجزاء = المبلغ بالقرش بالظبط،
    /// فمفيش قرش بيضيع أو بيزيد (مهم للمرتجعات الجزئية وتوزيع الضريبة/الخدمة على البنود).
    /// </summary>
    public static decimal[] Allocate(decimal total, IReadOnlyList<decimal> weights)
    {
        if (total < 0) throw new ArgumentOutOfRangeException(nameof(total), "Total must not be negative.");
        if (weights.Count == 0) throw new ArgumentException("No weights.", nameof(weights));
        if (weights.Any(w => w < 0)) throw new ArgumentException("Weights must not be negative.", nameof(weights));

        long cents = ToMinorUnits(total);
        decimal sumW = weights.Sum();
        var result = new long[weights.Count];

        if (sumW == 0)
        {
            if (cents != 0) throw new InvalidOperationException("Cannot allocate a non-zero amount over zero weights.");
            return new decimal[weights.Count];
        }

        var fractions = new decimal[weights.Count];
        long assigned = 0;
        for (int i = 0; i < weights.Count; i++)
        {
            decimal exact = cents * weights[i] / sumW;
            long floor = decimal.ToInt64(decimal.Floor(exact));
            result[i] = floor;
            fractions[i] = exact - floor;
            assigned += floor;
        }

        long leftover = cents - assigned;
        if (leftover < 0 || leftover > weights.Count)
            throw new InvalidOperationException("Allocation invariant violated.");

        // أكبر الكسور أولًا، ولو تساوت نبدأ بالأقل ترتيبًا (قرار ثابت وقابل للتكرار)
        foreach (int idx in Enumerable.Range(0, weights.Count)
                     .OrderByDescending(i => fractions[i]).ThenBy(i => i).Take((int)leftover))
            result[idx]++;

        return result.Select(FromMinorUnits).ToArray();
    }
}
