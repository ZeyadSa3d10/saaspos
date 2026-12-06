using SaaSPos.Core.Money;

namespace SaaSPos.Core.Billing;

public enum PaymentMethod { Cash = 0, Card = 1, VodafoneCash = 2, InstaPay = 3, Other = 4 }

public sealed record PaymentInput(PaymentMethod Method, decimal Amount);
public sealed record AppliedPayment(PaymentMethod Method, decimal Amount);

public sealed record PaymentResult(
    decimal Total, decimal Applied, decimal Remaining, decimal Change,
    IReadOnlyList<AppliedPayment> Payments)
{
    public bool IsFullyPaid => Remaining == 0m;
}

/// <summary>
/// تقسيم الدفع على أكتر من وسيلة. القاعدة: الباقي (Change) بيتردّ من الكاش بس،
/// أما الكارت/فودافون كاش/إنستا باي مينفعش يزيدوا عن المطلوب.
/// </summary>
public static class PaymentAllocator
{
    public static PaymentResult Allocate(decimal total, IReadOnlyList<PaymentInput> payments)
    {
        if (total < 0 || !MoneyMath.HasValidScale(total)) throw new ArgumentException("Invalid total.", nameof(total));
        foreach (var p in payments)
            if (p.Amount <= 0 || !MoneyMath.HasValidScale(p.Amount))
                throw new ArgumentException("Payment amounts must be positive with at most 2 decimals.");

        decimal nonCash = payments.Where(p => p.Method != PaymentMethod.Cash).Sum(p => p.Amount);
        decimal cashTendered = payments.Where(p => p.Method == PaymentMethod.Cash).Sum(p => p.Amount);

        if (nonCash > total)
            throw new ArgumentException("Non-cash payments cannot exceed the amount due.");

        decimal cashDue = total - nonCash;
        decimal cashApplied = Math.Min(cashTendered, cashDue);
        decimal change = cashTendered - cashApplied;
        decimal remaining = cashDue - cashApplied;

        var applied = payments.Where(p => p.Method != PaymentMethod.Cash)
            .Select(p => new AppliedPayment(p.Method, p.Amount)).ToList();
        if (cashApplied > 0) applied.Add(new AppliedPayment(PaymentMethod.Cash, cashApplied));

        return new PaymentResult(total, nonCash + cashApplied, remaining, change, applied);
    }
}
