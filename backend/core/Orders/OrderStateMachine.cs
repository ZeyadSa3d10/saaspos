namespace SaaSPos.Core.Orders;

public enum OrderSource { Cashier, Captain, QrMenu, OnlineWeb }

public enum OrderStatus
{
    PendingApproval, Confirmed, InKitchen, Ready, Served, OutForDelivery, Completed, Cancelled, Rejected
}

public enum PaymentStatus { Unpaid, AwaitingVerification, Paid, PaymentRejected, PartiallyRefunded, Refunded }

public static class OrderStateMachine
{
    private static readonly IReadOnlyDictionary<OrderStatus, OrderStatus[]> Allowed =
        new Dictionary<OrderStatus, OrderStatus[]>
        {
            [OrderStatus.PendingApproval] = [OrderStatus.Confirmed, OrderStatus.Rejected, OrderStatus.Cancelled],
            [OrderStatus.Confirmed] = [OrderStatus.InKitchen, OrderStatus.Completed, OrderStatus.Cancelled],
            [OrderStatus.InKitchen] = [OrderStatus.Ready, OrderStatus.Completed, OrderStatus.Cancelled],
            [OrderStatus.Ready] = [OrderStatus.Served, OrderStatus.OutForDelivery, OrderStatus.Completed],
            [OrderStatus.Served] = [OrderStatus.Completed],
            [OrderStatus.OutForDelivery] = [OrderStatus.Completed, OrderStatus.Cancelled],
            [OrderStatus.Completed] = [],
            [OrderStatus.Cancelled] = [],
            [OrderStatus.Rejected] = []
        };

    public static OrderStatus InitialStatus(OrderSource source) =>
        source is OrderSource.QrMenu or OrderSource.OnlineWeb ? OrderStatus.PendingApproval : OrderStatus.Confirmed;

    public static bool CanTransition(OrderStatus from, OrderStatus to) => Allowed[from].Contains(to);

    public static void EnsureTransition(OrderStatus from, OrderStatus to)
    {
        if (!CanTransition(from, to)) throw new InvalidOperationException($"Order cannot move from {from} to {to}.");
    }

    private static readonly IReadOnlyDictionary<PaymentStatus, PaymentStatus[]> PayAllowed =
        new Dictionary<PaymentStatus, PaymentStatus[]>
        {
            [PaymentStatus.Unpaid] = [PaymentStatus.AwaitingVerification, PaymentStatus.Paid],
            [PaymentStatus.AwaitingVerification] = [PaymentStatus.Paid, PaymentStatus.PaymentRejected],
            [PaymentStatus.PaymentRejected] = [PaymentStatus.AwaitingVerification, PaymentStatus.Paid, PaymentStatus.Unpaid],
            [PaymentStatus.Paid] = [PaymentStatus.PartiallyRefunded, PaymentStatus.Refunded],
            [PaymentStatus.PartiallyRefunded] = [PaymentStatus.PartiallyRefunded, PaymentStatus.Refunded],
            [PaymentStatus.Refunded] = []
        };

    public static bool CanTransition(PaymentStatus from, PaymentStatus to) => PayAllowed[from].Contains(to);

    /// <summary>
    /// تحويل فودافون كاش/إنستا باي: مينفعش يتأكد تلقائيًا. لازم شخص بصلاحية payments.verify،
    /// ولازم رقم العملية، ومينفعش نفس الرقم يتكرر (التحقق من التكرار بيتم على مستوى الداتابيز بـ Unique Index).
    /// </summary>
    public static bool CanVerifyManualPayment(PaymentStatus current, bool verifierHasPermission, string? reference) =>
        current == PaymentStatus.AwaitingVerification && verifierHasPermission && !string.IsNullOrWhiteSpace(reference);
}
