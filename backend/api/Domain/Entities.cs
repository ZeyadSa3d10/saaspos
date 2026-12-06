using SaaSPos.Core.Billing;
using SaaSPos.Core.Orders;

namespace SaaSPos.Api.Domain;

// ───────────────────────── base contracts ─────────────────────────

/// <summary>Every business table that belongs to one customer company. Isolation is enforced by a global query filter + a SaveChanges guard.</summary>
public interface ITenantScoped
{
    Guid TenantId { get; set; }
}

/// <summary>Rows are hidden instead of deleted (financial records are never soft-deleted at all).</summary>
public interface ISoftDeletable
{
    bool IsDeleted { get; set; }
}

/// <summary>Entities in this set are tracked by the automatic audit trail.</summary>
public interface IAudited { }

public abstract class Entity
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    public DateTime? UpdatedUtc { get; set; }
}

public abstract class TenantEntity : Entity, ITenantScoped, IAudited
{
    public Guid TenantId { get; set; }
}

// ───────────────────────── platform (not tenant filtered) ─────────────────────────

public enum DeploymentMode { Online, Offline, Hybrid }

public sealed class Tenant : Entity, IAudited
{
    public string Code { get; set; } = "";           // company code, lowercase, unique
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public string? ContactName { get; set; }
    public string? Notes { get; set; }
    public DeploymentMode Mode { get; set; } = DeploymentMode.Online;
    public int GraceDays { get; set; } = 7;

    // Feature overrides (comma separated feature keys)
    public string AddOns { get; set; } = "";
    public string DisabledFeatures { get; set; } = "";

    // Pricing rules used for every order of this company
    public decimal ServicePercent { get; set; }
    public decimal TaxPercent { get; set; } = 14m;
    public bool TaxOnService { get; set; } = true;
    public bool PricesIncludeTax { get; set; }

    // Manual payment details shown on the public store / QR menu
    public string? VodafoneCashNumber { get; set; }
    public string? InstaPayAddress { get; set; }
    public string? PaymentAccountName { get; set; }

    // Online store / QR
    public bool StoreEnabled { get; set; }
    public bool StoreOpen { get; set; } = true;
    public string? StoreTagline { get; set; }
    public string? LogoUrl { get; set; }
    public Guid? StoreBranchId { get; set; }
    public bool AutoApproveOnlineOrders { get; set; }
    public bool StartBeforePaymentVerified { get; set; }
    public byte[] QrSecret { get; set; } = [];
    public int QrVersion { get; set; } = 1;

    public int MaxDiscountPercentWithoutSupervisor { get; set; } = 10;

    public Subscription? Subscription { get; set; }
}

public sealed class Subscription : Entity, IAudited
{
    public Guid TenantId { get; set; }
    public Tenant? Tenant { get; set; }
    public string PlanKey { get; set; } = "basic";
    public DateTime StartUtc { get; set; }
    public DateTime EndUtc { get; set; }
    public bool IsSuspended { get; set; }
    public bool IsCancelled { get; set; }
    public string? SuspendReason { get; set; }
    public decimal PricePerMonth { get; set; }
}

public sealed class SubscriptionPayment : Entity
{
    public Guid TenantId { get; set; }
    public string PlanKey { get; set; } = "";
    public int Months { get; set; }
    public decimal Amount { get; set; }
    public string Method { get; set; } = "cash";
    public string? Reference { get; set; }
    public DateTime PeriodStartUtc { get; set; }
    public DateTime PeriodEndUtc { get; set; }
    public string RecordedBy { get; set; } = "";
}

public sealed class PlatformAdmin : Entity, IAudited
{
    public string UserName { get; set; } = "";
    public string NormalizedUserName { get; set; } = "";
    public string FullName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public bool MustChangePassword { get; set; }
    public bool IsActive { get; set; } = true;
    public string SecurityStamp { get; set; } = Guid.NewGuid().ToString("N");
    public DateTime? LastLoginUtc { get; set; }
}

public sealed class RefreshToken : Entity
{
    public string Realm { get; set; } = "tenant";   // tenant | platform
    public Guid SubjectId { get; set; }
    public Guid? TenantId { get; set; }
    public string TokenHash { get; set; } = "";
    public Guid FamilyId { get; set; }
    public DateTime ExpiresUtc { get; set; }
    public DateTime? RevokedUtc { get; set; }
    public DateTime? UsedUtc { get; set; }
    public string? Ip { get; set; }
    public string? UserAgent { get; set; }
    public Guid? ImpersonatedBy { get; set; }
}

/// <summary>Failed-login counters. Two scopes per login: per account (high threshold) and per account+IP (low threshold).</summary>
public sealed class LoginFailure
{
    public string Key { get; set; } = "";
    public int Count { get; set; }
    public DateTime LastUtc { get; set; }
}

public sealed class AuditLog
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    /// <summary>Tenant id, or Guid.Empty for platform-level events. Each value has its own hash chain.</summary>
    public Guid TenantId { get; set; }
    public long Seq { get; set; }
    public Guid? BranchId { get; set; }
    public string UserId { get; set; } = "";
    public string UserName { get; set; } = "";
    public string Role { get; set; } = "";
    public string Action { get; set; } = "";
    public string Entity { get; set; } = "";
    public string EntityId { get; set; } = "";
    public string? OldJson { get; set; }
    public string? NewJson { get; set; }
    public string? Reason { get; set; }
    public string? Ip { get; set; }
    public string? DeviceId { get; set; }
    public string? UserAgent { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    public string PrevHash { get; set; } = "";
    public string Hash { get; set; } = "";
}

// ───────────────────────── tenant data ─────────────────────────

public enum BranchKind { Restaurant, Cafe, Supermarket, Shop, CallCenter, Central, Butchery, Patisserie, Warehouse }
public enum BranchServiceType { CounterSale, TableService }
public enum BranchRole { Independent, Main, Sub, CashierScreen }

public sealed class Branch : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public string Code { get; set; } = "";           // short code used in order numbers
    public BranchKind Kind { get; set; } = BranchKind.Restaurant;
    public BranchRole Role { get; set; } = BranchRole.Independent;
    public BranchServiceType ServiceType { get; set; } = BranchServiceType.TableService;
    public bool HasKitchenPrinter { get; set; } = true;
    public decimal? ServicePercent { get; set; }
    public decimal? TaxPercent { get; set; }
    public Guid? ParentBranchId { get; set; }
    public Guid? CashierBranchId { get; set; }
    public string? ReceiptHeader { get; set; }
    public string? ReceiptFooter { get; set; }
    public string? Address { get; set; }
    public string? Phone { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class PosStation : TenantEntity, ISoftDeletable
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public string Code { get; set; } = "";
    public string? CashierPrinterName { get; set; }
    public string? KitchenPrinterName { get; set; }
    public int ReceiptCopies { get; set; } = 1;
    public int KitchenCopies { get; set; } = 1;
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class User : TenantEntity, ISoftDeletable
{
    public string UserName { get; set; } = "";
    public string NormalizedUserName { get; set; } = "";
    public string FullName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string? PinHash { get; set; }
    public string Role { get; set; } = SaaSPos.Core.Security.Roles.Cashier;
    /// <summary>Extra permissions on top of the role (comma separated).</summary>
    public string ExtraPermissions { get; set; } = "";
    public string DeniedPermissions { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
    public bool MustChangePassword { get; set; }
    public string SecurityStamp { get; set; } = Guid.NewGuid().ToString("N");
    public DateTime? LastLoginUtc { get; set; }
    public List<UserBranch> Branches { get; set; } = [];
}

public sealed class UserBranch : TenantEntity
{
    public Guid UserId { get; set; }
    public Guid BranchId { get; set; }
}

public sealed class MenuCategory : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public string? NameEn { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class MenuItem : TenantEntity, ISoftDeletable
{
    public Guid CategoryId { get; set; }
    public Guid? BranchId { get; set; }
    public string Name { get; set; } = "";
    public string? NameEn { get; set; }
    public string? Description { get; set; }
    public string? Sku { get; set; }
    public string? Barcode { get; set; }
    public string? ImageUrl { get; set; }
    public decimal Price { get; set; }
    public string Station { get; set; } = "kitchen";   // kitchen | bar | dessert | none (retail, no preparation)
    public int PrepMinutes { get; set; }
    public bool IsAvailable { get; set; } = true;
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class StockItem : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public string Unit { get; set; } = "unit";
    public decimal Quantity { get; set; }
    public decimal ReorderLevel { get; set; }
    public decimal CostPerUnit { get; set; }
    public bool IsDeleted { get; set; }
    public int Version { get; set; }
}

public sealed class RecipeLine : TenantEntity
{
    public Guid MenuItemId { get; set; }
    public Guid StockItemId { get; set; }
    public decimal Quantity { get; set; }
}

public enum StockReason { Purchase, Sale, Waste, Adjustment, Count }

/// <summary>Append-only ledger. Stock levels are the sum of movements, never edited directly.</summary>
public sealed class StockMovement : TenantEntity
{
    public Guid StockItemId { get; set; }
    public Guid? BranchId { get; set; }
    public decimal Delta { get; set; }
    public StockReason Reason { get; set; }
    public Guid? OrderId { get; set; }
    public Guid? UserId { get; set; }
    public string? Note { get; set; }
}

public sealed class DiningTable : TenantEntity, ISoftDeletable
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public int Capacity { get; set; } = 4;
    public string? Section { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public enum OrderType { DineIn, Takeaway, Delivery }

public sealed class Order : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid? PosStationId { get; set; }
    public string Number { get; set; } = "";
    public string? CouponCode { get; set; }
    public OrderSource Source { get; set; }
    public OrderType Type { get; set; }
    public OrderStatus Status { get; set; }
    public PaymentStatus PaymentStatus { get; set; } = PaymentStatus.Unpaid;
    public Guid? TableId { get; set; }
    public Guid? CustomerId { get; set; }
    public string? CustomerName { get; set; }
    public string? Phone { get; set; }
    public string? Address { get; set; }
    public Guid? DeliveryZoneId { get; set; }
    public Guid? DriverId { get; set; }
    public string TrackingCode { get; set; } = "";
    public string? Notes { get; set; }

    // Rules snapshot so old orders never change when settings change
    public decimal ServicePercent { get; set; }
    public decimal TaxPercent { get; set; }
    public bool TaxOnService { get; set; }
    public bool PricesIncludeTax { get; set; }

    public DiscountKind DiscountKind { get; set; }
    public decimal DiscountValue { get; set; }
    public string? DiscountReason { get; set; }
    public Guid? DiscountApprovedBy { get; set; }

    public decimal Subtotal { get; set; }
    public decimal Discount { get; set; }
    public decimal Service { get; set; }
    public decimal Tax { get; set; }
    public decimal DeliveryFee { get; set; }
    public decimal Total { get; set; }

    public decimal PaidAmount { get; set; }
    public decimal RefundedAmount { get; set; }

    public Guid? CreatedByUserId { get; set; }
    public Guid? ApprovedByUserId { get; set; }
    public DateTime? ApprovedUtc { get; set; }
    public DateTime? SentToKitchenUtc { get; set; }
    public DateTime? ReadyUtc { get; set; }
    public DateTime? CompletedUtc { get; set; }
    public string? CancelReason { get; set; }
    public bool StockDeducted { get; set; }
    public bool LoyaltyAwarded { get; set; }

    /// <summary>Optimistic concurrency: two cashiers can't overwrite each other.</summary>
    public int Version { get; set; }

    public List<OrderLine> Lines { get; set; } = [];
    public List<Payment> Payments { get; set; } = [];
    public List<Refund> Refunds { get; set; } = [];
}

public sealed class OrderLine : TenantEntity
{
    public Guid OrderId { get; set; }
    public Guid MenuItemId { get; set; }
    public string Name { get; set; } = "";
    public string Station { get; set; } = "kitchen";
    public decimal UnitPrice { get; set; }
    public decimal Quantity { get; set; }
    public string? Notes { get; set; }
    public bool IsVoided { get; set; }
    public string? VoidReason { get; set; }
    public decimal Gross { get; set; }
    public decimal DiscountShare { get; set; }
    public decimal ServiceShare { get; set; }
    public decimal TaxShare { get; set; }
    public decimal Value { get; set; }
    public decimal RefundedQuantity { get; set; }
    public decimal RefundedAmount { get; set; }
    public bool ReadyInKitchen { get; set; }
}

public enum PaymentRecordStatus { Pending, Verified, Rejected }

public sealed class Payment : TenantEntity
{
    public Guid OrderId { get; set; }
    public PaymentMethod Method { get; set; }
    public decimal Amount { get; set; }
    public string? Reference { get; set; }
    public PaymentRecordStatus Status { get; set; }
    public Guid? ShiftId { get; set; }
    public Guid? CreatedByUserId { get; set; }
    public Guid? VerifiedByUserId { get; set; }
    public DateTime? VerifiedUtc { get; set; }
    public string? RejectReason { get; set; }
    /// <summary>Change returned to the customer from this cash payment (informational).</summary>
    public decimal ChangeGiven { get; set; }
}

public sealed class Refund : TenantEntity
{
    public Guid OrderId { get; set; }
    public decimal Amount { get; set; }
    public string Reason { get; set; } = "";
    public Guid? ShiftId { get; set; }
    public Guid? UserId { get; set; }
    public Guid? ApprovedByUserId { get; set; }
    public PaymentMethod Method { get; set; } = PaymentMethod.Cash;
    public List<RefundLine> Lines { get; set; } = [];
}

public sealed class RefundLine : TenantEntity
{
    public Guid RefundId { get; set; }
    public Guid OrderLineId { get; set; }
    public decimal Quantity { get; set; }
    public decimal Amount { get; set; }
}

public enum ShiftStatus { Open, Closed }

public sealed class Shift : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid? PosStationId { get; set; }
    public Guid UserId { get; set; }
    public ShiftStatus Status { get; set; } = ShiftStatus.Open;
    public DateTime OpenedUtc { get; set; } = DateTime.UtcNow;
    public DateTime? ClosedUtc { get; set; }
    public Guid? ClosedByUserId { get; set; }
    public bool IsForceClosed { get; set; }
    public bool IsReconciled { get; set; }
    public decimal OpeningCash { get; set; }
    public decimal? CountedCash { get; set; }
    public decimal? ExpectedCash { get; set; }
    public decimal? Variance { get; set; }
    public string? Notes { get; set; }
    public int Version { get; set; }
}

public sealed class ShiftExpense : TenantEntity, ISoftDeletable
{
    public Guid ShiftId { get; set; }
    public Guid BranchId { get; set; }
    public Guid UserId { get; set; }
    public decimal Amount { get; set; }
    public string Category { get; set; } = "مصروفات عامة";
    public string Description { get; set; } = "";
    public bool IsDeleted { get; set; }
}

public sealed class Customer : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public string? Address { get; set; }
    public string? Notes { get; set; }
    public int Points { get; set; }
    public decimal TotalSpent { get; set; }
    public int OrdersCount { get; set; }
    public bool IsDeleted { get; set; }
}

public sealed class LoyaltyTransaction : TenantEntity
{
    public Guid CustomerId { get; set; }
    public int Points { get; set; }
    public string Reason { get; set; } = "";
    public Guid? OrderId { get; set; }
}

public sealed class DeliveryZone : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public decimal Fee { get; set; }
    public decimal MinOrder { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class Driver : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public enum ReservationStatus { Booked, Seated, Cancelled, NoShow }

public sealed class Reservation : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid? TableId { get; set; }
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public int PartySize { get; set; } = 2;
    public DateTime AtUtc { get; set; }
    public ReservationStatus Status { get; set; } = ReservationStatus.Booked;
    public string? Notes { get; set; }
}

/// <summary>Per-branch, per-day order counter (sequence is allocated inside the same transaction as the order).</summary>
public sealed class OrderCounter : TenantEntity
{
    public Guid BranchId { get; set; }
    public string DayKey { get; set; } = "";   // yyyyMMdd (business date in UTC+2 / configurable)
    public int Last { get; set; }
}

/// <summary>Registered POS / Local Node device for offline sync and signed licenses.</summary>
public sealed class DeviceRegistration : TenantEntity, ISoftDeletable
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public string ShortCode { get; set; } = "D1";
    public string? ActivationCodeHash { get; set; }
    public DateTime? ActivationExpiresUtc { get; set; }
    public string? ApiKeyHash { get; set; }
    public bool IsActivated { get; set; }
    public bool IsRevoked { get; set; }
    public DateTime? LastSyncUtc { get; set; }
    public DateTime? LastLicenseIssuedUtc { get; set; }
    public bool IsDeleted { get; set; }
}

public sealed class Coupon : TenantEntity, ISoftDeletable
{
    public string Code { get; set; } = "";
    public DiscountKind DiscountKind { get; set; } = DiscountKind.Percent;
    public decimal DiscountValue { get; set; }
    public decimal? MinOrderValue { get; set; }
    public decimal? MaxDiscountAmount { get; set; }
    public DateTime? ExpiryUtc { get; set; }
    public int? MaxUses { get; set; }
    public int UsedCount { get; set; }
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class SupervisorPin : TenantEntity, ISoftDeletable
{
    public string Label { get; set; } = "";
    public string PinHash { get; set; } = "";
    public Guid? CreatedByUserId { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public sealed class Supplier : TenantEntity, ISoftDeletable
{
    public string Name { get; set; } = "";
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Address { get; set; }
    public string? Notes { get; set; }
    public decimal Balance { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public enum SupplierTransactionType { Purchase, Payment, Return, Adjustment }

public sealed class SupplierTransaction : TenantEntity
{
    public Guid SupplierId { get; set; }
    public SupplierTransactionType Type { get; set; }
    public decimal Amount { get; set; }
    public decimal BalanceAfter { get; set; }
    public string? Reference { get; set; }
    public string? Notes { get; set; }
    public Guid? UserId { get; set; }
}

public sealed class BranchStockLevel : TenantEntity
{
    public Guid BranchId { get; set; }
    public Guid StockItemId { get; set; }
    public decimal Quantity { get; set; }
    public int Version { get; set; }
}

public enum StockVoucherType { IssueToBranch, Transfer, ReturnToWarehouse, Purchase }
public enum StockVoucherStatus { Pending, Confirmed, Cancelled }

public sealed class StockVoucher : TenantEntity
{
    public string VoucherNumber { get; set; } = "";
    public StockVoucherType Type { get; set; } = StockVoucherType.IssueToBranch;
    public Guid? FromBranchId { get; set; }
    public Guid? ToBranchId { get; set; }
    public Guid? SupplierId { get; set; }
    public StockVoucherStatus Status { get; set; } = StockVoucherStatus.Pending;
    public string? Notes { get; set; }
    public Guid? CreatedByUserId { get; set; }
    public Guid? ConfirmedByUserId { get; set; }
    public DateTime? ConfirmedUtc { get; set; }
    public List<StockVoucherItem> Items { get; set; } = [];
}

public sealed class StockVoucherItem : TenantEntity
{
    public Guid StockVoucherId { get; set; }
    public Guid StockItemId { get; set; }
    public decimal Quantity { get; set; }
    public decimal UnitCost { get; set; }
}

public enum MaintenanceStatus { Pending, InProgress, Ready, Delivered, Cancelled }

public sealed class MaintenanceRequest : TenantEntity, ISoftDeletable
{
    public Guid BranchId { get; set; }
    public string TicketNumber { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public string? CustomerPhone { get; set; }
    public string DeviceOrItem { get; set; } = "";
    public string Description { get; set; } = "";
    public decimal TotalCost { get; set; }
    public decimal PaidAmount { get; set; }
    public MaintenanceStatus Status { get; set; } = MaintenanceStatus.Pending;
    public DateTime? ScheduledUtc { get; set; }
    public DateTime? CompletedUtc { get; set; }
    public Guid? CreatedByUserId { get; set; }
    public bool IsDeleted { get; set; }
}

public sealed class TenantAlert : TenantEntity
{
    public Guid? BranchId { get; set; }
    public string Title { get; set; } = "";
    public string Message { get; set; } = "";
    public string Severity { get; set; } = "info";
    public bool IsRead { get; set; }
    public string? EntityType { get; set; }
    public string? EntityId { get; set; }
}

public sealed class CentralWallet : TenantEntity, ISoftDeletable
{
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public string Provider { get; set; } = "Cash"; // Cash | VodafoneCash | InstaPay | Fawry | Bank
    public string? AccountIdentifier { get; set; }
    public decimal Balance { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsDeleted { get; set; }
}

public enum WalletTxType { Deposit, Withdrawal, TransferIn, TransferOut }

public sealed class CentralWalletTransaction : TenantEntity
{
    public Guid WalletId { get; set; }
    public WalletTxType Type { get; set; }
    public decimal Amount { get; set; }
    public decimal Fee { get; set; }
    public decimal BalanceAfter { get; set; }
    public string? Reference { get; set; }
    public string? Notes { get; set; }
    public Guid? UserId { get; set; }
}
