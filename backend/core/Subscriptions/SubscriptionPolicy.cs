namespace SaaSPos.Core.Subscriptions;

public enum SubscriptionState { NotStarted, Active, ExpiringSoon, InGrace, Expired, Suspended, Cancelled }

/// <summary>كل التواريخ UTC. أي تاريخ بدون Kind=Utc بيترفض عشان مفيش أخطاء مناطق زمنية.</summary>
public sealed record SubscriptionInfo(DateTime StartUtc, DateTime EndUtc, bool IsSuspended = false, bool IsCancelled = false);

public sealed record SubscriptionStatus(
    SubscriptionState State, int DaysRemaining, bool CanOperate, DateTime GraceEndsUtc);

public sealed class SubscriptionPolicy
{
    public int GraceDays { get; }
    public int WarnDays { get; }

    public SubscriptionPolicy(int graceDays = 7, int warnDays = 14)
    {
        if (graceDays < 0 || graceDays > 60) throw new ArgumentOutOfRangeException(nameof(graceDays));
        if (warnDays < 0 || warnDays > 90) throw new ArgumentOutOfRangeException(nameof(warnDays));
        GraceDays = graceDays;
        WarnDays = warnDays;
    }

    public SubscriptionStatus Evaluate(SubscriptionInfo sub, DateTime nowUtc)
    {
        RequireUtc(sub.StartUtc, nameof(sub.StartUtc));
        RequireUtc(sub.EndUtc, nameof(sub.EndUtc));
        RequireUtc(nowUtc, nameof(nowUtc));
        if (sub.EndUtc <= sub.StartUtc) throw new ArgumentException("Subscription end must be after start.");

        var graceEnds = sub.EndUtc.AddDays(GraceDays);
        int daysLeft = nowUtc >= sub.EndUtc ? 0 : (int)Math.Ceiling((sub.EndUtc - nowUtc).TotalDays);

        if (sub.IsCancelled) return new(SubscriptionState.Cancelled, daysLeft, false, graceEnds);
        if (sub.IsSuspended) return new(SubscriptionState.Suspended, daysLeft, false, graceEnds);
        if (nowUtc < sub.StartUtc) return new(SubscriptionState.NotStarted, daysLeft, false, graceEnds);
        if (nowUtc < sub.EndUtc)
        {
            var state = daysLeft <= WarnDays ? SubscriptionState.ExpiringSoon : SubscriptionState.Active;
            return new(state, daysLeft, true, graceEnds);
        }
        if (nowUtc < graceEnds) return new(SubscriptionState.InGrace, 0, true, graceEnds);
        return new(SubscriptionState.Expired, 0, false, graceEnds);
    }

    /// <summary>
    /// تجديد: لو الاشتراك لسه ساري بنزوّد من تاريخ نهايته (العميل ميخسرش أيام)،
    /// ولو انتهى بنبدأ من دلوقتي. التجديد مش بيفك الإيقاف اليدوي (ده قرار منفصل منك).
    /// </summary>
    public SubscriptionInfo Renew(SubscriptionInfo current, int months, DateTime nowUtc)
    {
        RequireUtc(nowUtc, nameof(nowUtc));
        RequireUtc(current.EndUtc, nameof(current.EndUtc));
        if (months < 1 || months > 60) throw new ArgumentOutOfRangeException(nameof(months));

        bool stillRunning = current.EndUtc > nowUtc;
        var baseDate = stillRunning ? current.EndUtc : nowUtc;
        var start = stillRunning ? current.StartUtc : nowUtc;
        return current with { StartUtc = start, EndUtc = AddMonthsAnchored(start, baseDate, months), IsCancelled = false };
    }

    /// <summary>
    /// AddMonths alone drifts: Jan 31 + 1 month = Feb 28, then + 1 month = Mar 28. If the current end date is exactly
    /// (start + N months) we compute from the start instead, so the 31st returns when the month allows.
    /// </summary>
    internal static DateTime AddMonthsAnchored(DateTime anchorStart, DateTime from, int months)
    {
        int elapsed = (from.Year - anchorStart.Year) * 12 + from.Month - anchorStart.Month;
        if (elapsed >= 0 && anchorStart.AddMonths(elapsed) == from) return anchorStart.AddMonths(elapsed + months);
        return from.AddMonths(months);
    }

    private static void RequireUtc(DateTime d, string name)
    {
        if (d.Kind != DateTimeKind.Utc) throw new ArgumentException("DateTime must be UTC.", name);
    }
}

