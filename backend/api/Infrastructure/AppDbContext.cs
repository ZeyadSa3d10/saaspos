using System.Linq.Expressions;
using System.Reflection;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using SaaSPos.Api.Domain;
using SaaSPos.Core.Audit;

namespace SaaSPos.Api.Infrastructure;

/// <summary>HMAC key for the audit hash chain. Must live outside the database (config / secret store).</summary>
public sealed record AuditKey(byte[] Value);

public sealed class AppDbContext(DbContextOptions<AppDbContext> options, ICurrentContext current, AuditKey auditKey)
    : DbContext(options)
{
    // platform
    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<Subscription> Subscriptions => Set<Subscription>();
    public DbSet<SubscriptionPayment> SubscriptionPayments => Set<SubscriptionPayment>();
    public DbSet<PlatformAdmin> PlatformAdmins => Set<PlatformAdmin>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<LoginFailure> LoginFailures => Set<LoginFailure>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    // tenant data
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<PosStation> PosStations => Set<PosStation>();
    public DbSet<User> Users => Set<User>();
    public DbSet<UserBranch> UserBranches => Set<UserBranch>();
    public DbSet<MenuCategory> MenuCategories => Set<MenuCategory>();
    public DbSet<MenuItem> MenuItems => Set<MenuItem>();
    public DbSet<StockItem> StockItems => Set<StockItem>();
    public DbSet<RecipeLine> RecipeLines => Set<RecipeLine>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<BranchStockLevel> BranchStockLevels => Set<BranchStockLevel>();
    public DbSet<StockVoucher> StockVouchers => Set<StockVoucher>();
    public DbSet<StockVoucherItem> StockVoucherItems => Set<StockVoucherItem>();
    public DbSet<DiningTable> Tables => Set<DiningTable>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderLine> OrderLines => Set<OrderLine>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Refund> Refunds => Set<Refund>();
    public DbSet<RefundLine> RefundLines => Set<RefundLine>();
    public DbSet<Shift> Shifts => Set<Shift>();
    public DbSet<ShiftExpense> ShiftExpenses => Set<ShiftExpense>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<SupervisorPin> SupervisorPins => Set<SupervisorPin>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<SupplierTransaction> SupplierTransactions => Set<SupplierTransaction>();
    public DbSet<MaintenanceRequest> MaintenanceRequests => Set<MaintenanceRequest>();
    public DbSet<TenantAlert> TenantAlerts => Set<TenantAlert>();
    public DbSet<CentralWallet> CentralWallets => Set<CentralWallet>();
    public DbSet<CentralWalletTransaction> CentralWalletTransactions => Set<CentralWalletTransaction>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<LoyaltyTransaction> LoyaltyTransactions => Set<LoyaltyTransaction>();
    public DbSet<DeliveryZone> DeliveryZones => Set<DeliveryZone>();
    public DbSet<Driver> Drivers => Set<Driver>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<OrderCounter> OrderCounters => Set<OrderCounter>();
    public DbSet<DeviceRegistration> Devices => Set<DeviceRegistration>();

    /// <summary>Referenced by the global query filters. Guid.Empty matches nothing, so "no tenant" = "no data" (deny by default).</summary>
    public Guid CurrentTenantId => current.TenantId ?? Guid.Empty;

    /// <summary>Reason attached to the audit rows produced by the next SaveChanges (set by sensitive operations).</summary>
    public string? AuditReason { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        b.Properties<DateTime>().HaveConversion<UtcConverter>();
        b.Properties<DateTime?>().HaveConversion<NullableUtcConverter>();
        b.Properties<decimal>().HavePrecision(18, 3);
        b.Properties<Enum>().HaveConversion<string>().HaveMaxLength(40);
    }

    private sealed class UtcConverter() : ValueConverter<DateTime, DateTime>(
        v => v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));

    private sealed class NullableUtcConverter() : ValueConverter<DateTime?, DateTime?>(
        v => v.HasValue && v.Value.Kind == DateTimeKind.Local ? v.Value.ToUniversalTime() : v,
        v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);

    private void TenantFilter<T>(ModelBuilder mb) where T : class, ITenantScoped =>
        mb.Entity<T>().HasQueryFilter(e => e.TenantId == CurrentTenantId);

    private void TenantSoftFilter<T>(ModelBuilder mb) where T : class, ITenantScoped, ISoftDeletable =>
        mb.Entity<T>().HasQueryFilter(e => e.TenantId == CurrentTenantId && !e.IsDeleted);

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);

        var tenantFilter = GetType().GetMethod(nameof(TenantFilter), BindingFlags.Instance | BindingFlags.NonPublic)!;
        var softFilter = GetType().GetMethod(nameof(TenantSoftFilter), BindingFlags.Instance | BindingFlags.NonPublic)!;
        foreach (var et in mb.Model.GetEntityTypes().ToList())
        {
            var clr = et.ClrType;
            if (!typeof(ITenantScoped).IsAssignableFrom(clr) || et.BaseType is not null) continue;
            var m = typeof(ISoftDeletable).IsAssignableFrom(clr) ? softFilter : tenantFilter;
            m.MakeGenericMethod(clr).Invoke(this, [mb]);
        }
        // Audit rows are scoped too: platform code must opt out explicitly with IgnoreQueryFilters().
        mb.Entity<AuditLog>().HasQueryFilter(a => a.TenantId == CurrentTenantId);

        // ── platform ──
        mb.Entity<Tenant>(e =>
        {
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.Code).HasMaxLength(30);
            e.Property(x => x.Name).HasMaxLength(150);
            e.HasOne(x => x.Subscription).WithOne(s => s.Tenant).HasForeignKey<Subscription>(s => s.TenantId);
        });
        mb.Entity<Subscription>().HasIndex(x => x.TenantId).IsUnique();
        mb.Entity<SubscriptionPayment>().HasIndex(x => x.TenantId);
        mb.Entity<PlatformAdmin>().HasIndex(x => x.NormalizedUserName).IsUnique();
        mb.Entity<RefreshToken>(e =>
        {
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => new { x.Realm, x.SubjectId });
        });
        mb.Entity<LoginFailure>().HasKey(x => x.Key);
        mb.Entity<AuditLog>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.Seq }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.CreatedUtc });
            e.HasIndex(x => new { x.TenantId, x.Entity, x.EntityId });
            e.Property(x => x.Hash).HasMaxLength(64);
            e.Property(x => x.PrevHash).HasMaxLength(64);
        });

        // ── tenant data ──
        mb.Entity<Branch>().HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
        mb.Entity<User>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.NormalizedUserName }).IsUnique();
            e.HasMany(x => x.Branches).WithOne().HasForeignKey(b => b.UserId);
        });
        mb.Entity<UserBranch>().HasIndex(x => new { x.UserId, x.BranchId }).IsUnique();
        mb.Entity<MenuItem>().HasIndex(x => new { x.TenantId, x.CategoryId });
        mb.Entity<MenuItem>().HasIndex(x => new { x.TenantId, x.Barcode });
        mb.Entity<StockItem>().Property(x => x.Version).IsConcurrencyToken();
        mb.Entity<RecipeLine>().HasIndex(x => new { x.TenantId, x.MenuItemId });
        mb.Entity<StockMovement>().HasIndex(x => new { x.TenantId, x.StockItemId });
        mb.Entity<DiningTable>().HasIndex(x => new { x.TenantId, x.BranchId, x.Name }).IsUnique();
        mb.Entity<Order>(e =>
        {
            e.Property(x => x.Version).IsConcurrencyToken();
            e.HasIndex(x => new { x.TenantId, x.BranchId, x.Number }).IsUnique();
            e.HasIndex(x => x.TrackingCode).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.Status });
            e.HasIndex(x => new { x.TenantId, x.CreatedUtc });
            e.HasIndex(x => new { x.TenantId, x.TableId });
            e.HasMany(x => x.Lines).WithOne().HasForeignKey(l => l.OrderId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Payments).WithOne().HasForeignKey(p => p.OrderId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Refunds).WithOne().HasForeignKey(r => r.OrderId).OnDelete(DeleteBehavior.Restrict);
        });
        mb.Entity<Refund>().HasMany(x => x.Lines).WithOne().HasForeignKey(l => l.RefundId).OnDelete(DeleteBehavior.Restrict);
        mb.Entity<Payment>(e =>
        {
            // A transfer reference can be used once per company (stops "same screenshot, two orders").
            e.HasIndex(x => new { x.TenantId, x.Method, x.Reference }).IsUnique().HasFilter("\"Reference\" IS NOT NULL");
            e.HasIndex(x => new { x.TenantId, x.ShiftId });
        });
        mb.Entity<Shift>(e =>
        {
            e.Property(x => x.Version).IsConcurrencyToken();
            // One open shift per user.
            e.HasIndex(x => new { x.TenantId, x.UserId }).IsUnique().HasFilter("\"Status\" = 'Open'");
        });
        mb.Entity<Customer>().HasIndex(x => new { x.TenantId, x.Phone }).IsUnique();
        mb.Entity<OrderCounter>().HasIndex(x => new { x.TenantId, x.BranchId, x.DayKey }).IsUnique();
        mb.Entity<Reservation>().HasIndex(x => new { x.TenantId, x.AtUtc });
        mb.Entity<DeviceRegistration>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.ShortCode }).IsUnique();
            e.HasIndex(x => x.ApiKeyHash).IsUnique().HasFilter("\"ApiKeyHash\" IS NOT NULL");
            e.HasIndex(x => x.ActivationCodeHash);
        });
        mb.Entity<PosStation>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.BranchId });
        });
        mb.Entity<ShiftExpense>().HasIndex(x => new { x.TenantId, x.ShiftId });
        mb.Entity<Coupon>().HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
        mb.Entity<SupervisorPin>().HasIndex(x => x.TenantId);
        mb.Entity<Supplier>().HasIndex(x => new { x.TenantId, x.Name });
        mb.Entity<SupplierTransaction>().HasIndex(x => new { x.TenantId, x.SupplierId, x.CreatedUtc });
        mb.Entity<BranchStockLevel>(e =>
        {
            e.Property(x => x.Version).IsConcurrencyToken();
            e.HasIndex(x => new { x.TenantId, x.BranchId, x.StockItemId }).IsUnique();
        });
        mb.Entity<StockVoucher>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.VoucherNumber }).IsUnique();
            e.HasMany(x => x.Items).WithOne().HasForeignKey(i => i.StockVoucherId).OnDelete(DeleteBehavior.Restrict);
        });
        mb.Entity<MaintenanceRequest>().HasIndex(x => new { x.TenantId, x.TicketNumber }).IsUnique();
        mb.Entity<TenantAlert>().HasIndex(x => new { x.TenantId, x.IsRead, x.CreatedUtc });
        mb.Entity<CentralWallet>().HasIndex(x => new { x.TenantId, x.BranchId });
        mb.Entity<CentralWalletTransaction>().HasIndex(x => new { x.TenantId, x.WalletId, x.CreatedUtc });
    }

    // ─────────────────────────── saving: tenant guard + audit trail ───────────────────────────

    public override int SaveChanges(bool acceptAllChangesOnSuccess) =>
        throw new NotSupportedException("Use SaveChangesAsync so that the audit trail and tenant guard always run.");

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken ct = default)
    {
        for (int attempt = 1; ; attempt++)
        {
            ChangeTracker.DetectChanges();
            GuardTenantAndStamp();
            var autoDrafts = BuildAuditDrafts();
            await SealAuditChainAsync(autoDrafts, ct);
            try
            {
                var n = await base.SaveChangesAsync(acceptAllChangesOnSuccess, ct);
                AuditReason = null;
                return n;
            }
            catch (DbUpdateException ex) when (attempt < 6 && IsAuditSeqConflict(ex))
            {
                // Another writer took our sequence numbers. Drop the generated rows and rebuild the chain.
                foreach (var d in autoDrafts) Entry(d).State = EntityState.Detached;
                foreach (var e in ChangeTracker.Entries<AuditLog>().Where(x => x.State == EntityState.Added)) e.Entity.Hash = "";
            }
        }
    }

    private static bool IsAuditSeqConflict(DbUpdateException ex) =>
        ex.InnerException?.Message.Contains("AuditLogs.TenantId", StringComparison.OrdinalIgnoreCase) == true &&
        ex.InnerException.Message.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase);

    private void GuardTenantAndStamp()
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries().Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted).ToList())
        {
            if (entry.Entity is AuditLog && entry.State != EntityState.Added)
                throw new InvalidOperationException("Audit rows are append-only.");

            if (entry.Entity is ITenantScoped scoped)
            {
                if (entry.State == EntityState.Added)
                {
                    if (scoped.TenantId == Guid.Empty)
                    {
                        scoped.TenantId = current.TenantId
                            ?? throw new InvalidOperationException($"Cannot create {entry.Metadata.ClrType.Name} without a tenant.");
                    }
                    else if (scoped.TenantId != current.TenantId && !current.CrossTenantWritesAllowed)
                    {
                        throw new InvalidOperationException("Cross-tenant write blocked.");
                    }
                }
                else
                {
                    var original = entry.OriginalValues.GetValue<Guid>(nameof(ITenantScoped.TenantId));
                    if (original != scoped.TenantId) throw new InvalidOperationException("TenantId cannot be changed.");
                    if (original != current.TenantId && !current.CrossTenantWritesAllowed)
                        throw new InvalidOperationException("Cross-tenant write blocked.");
                }
            }

            if (entry.State == EntityState.Modified)
            {
                if (entry.Entity is Entity) entry.Property(nameof(Entity.UpdatedUtc)).CurrentValue = now;
                var version = entry.Properties.FirstOrDefault(p => p.Metadata.Name == "Version" && p.Metadata.IsConcurrencyToken);
                if (version is not null) version.CurrentValue = (int)version.OriginalValue! + 1;
            }
        }
    }

    private static readonly HashSet<string> NoisyProps = new(StringComparer.Ordinal)
    { nameof(Entity.UpdatedUtc), "Version", "SecurityStamp", "LastLoginUtc" };

    private static Guid ScopeOf(object entity) => entity switch
    {
        ITenantScoped t => t.TenantId,
        Tenant t => t.Id,
        Subscription s => s.TenantId,
        _ => Guid.Empty
    };

    private List<AuditLog> BuildAuditDrafts()
    {
        var drafts = new List<AuditLog>();
        foreach (var e in ChangeTracker.Entries().Where(x => x.State is EntityState.Added or EntityState.Modified or EntityState.Deleted).ToList())
        {
            if (e.Entity is not IAudited || e.Entity is OrderCounter) continue;

            var props = e.Properties.Where(p => !p.Metadata.IsShadowProperty() && p.Metadata.ClrType != typeof(byte[])
                                                && !NoisyProps.Contains(p.Metadata.Name)).ToList();
            string action; string? oldJson = null, newJson = null;

            if (e.State == EntityState.Added)
            {
                action = "Create";
                var after = props.ToDictionary(p => p.Metadata.Name, p => p.CurrentValue);
                var ch = AuditDiff.Compute(null, after).Where(c => c.New is not null).ToList();
                newJson = ToJsonObject(ch.ToDictionary(c => c.Field, c => c.New));
            }
            else if (e.State == EntityState.Deleted)
            {
                action = "Delete";
                var before = props.ToDictionary(p => p.Metadata.Name, p => p.OriginalValue);
                var ch = AuditDiff.Compute(before, null).Where(c => c.Old is not null).ToList();
                oldJson = ToJsonObject(ch.ToDictionary(c => c.Field, c => c.Old));
            }
            else
            {
                var changed = props.Where(p => p.IsModified).ToList();
                var before = changed.ToDictionary(p => p.Metadata.Name, p => p.OriginalValue);
                var after = changed.ToDictionary(p => p.Metadata.Name, p => p.CurrentValue);
                var changes = AuditDiff.Compute(before, after);
                if (changes.Count == 0) continue;
                (oldJson, newJson) = AuditDiff.ToJson(changes);
                action = e.Entity is ISoftDeletable && changes.Any(c => c.Field == nameof(ISoftDeletable.IsDeleted) && c.New == "True")
                    ? "Delete" : "Update";
            }

            var idProp = e.Properties.FirstOrDefault(p => p.Metadata.Name == "Id");
            var d = new AuditLog
            {
                TenantId = ScopeOf(e.Entity),
                Action = action,
                Entity = e.Metadata.ClrType.Name,
                EntityId = idProp?.CurrentValue?.ToString() ?? "",
                OldJson = oldJson,
                NewJson = newJson,
                Reason = AuditReason,
                BranchId = e.Entity switch { Order o => o.BranchId, Shift s => s.BranchId, _ => null }
            };
            drafts.Add(d);
            AuditLogs.Add(d);
        }
        return drafts;
    }

    private static string ToJsonObject(Dictionary<string, string?> d) => JsonSerializer.Serialize(d);

    public static AuditEntry ToEntry(AuditLog a) => new(
        a.Seq, a.TenantId.ToString("N"), $"{a.UserId}|{a.UserName}|{a.Role}", a.Action, a.Entity, a.EntityId,
        a.OldJson, a.NewJson, a.Reason, a.CreatedUtc, a.PrevHash, a.Hash);

    private async Task SealAuditChainAsync(List<AuditLog> autoDrafts, CancellationToken ct)
    {
        var added = ChangeTracker.Entries<AuditLog>().Where(x => x.State == EntityState.Added).Select(x => x.Entity).ToList();
        if (added.Count == 0) return;

        var now = DateTime.UtcNow;
        foreach (var a in added)
        {
            if (string.IsNullOrEmpty(a.UserId))
            {
                a.UserId = current.UserId?.ToString() ?? "system";
                a.UserName = current.UserName;
                a.Role = current.Role;
            }
            if (current.ImpersonatedBy is { } imp && !a.UserName.Contains("(via ")) a.UserName += $" (via {imp:N})";
            a.Ip ??= current.Ip; a.UserAgent ??= current.UserAgent; a.DeviceId ??= current.DeviceId;
            if (a.CreatedUtc == default) a.CreatedUtc = now;
        }

        foreach (var group in added.GroupBy(a => a.TenantId))
        {
            var last = await AuditLogs.IgnoreQueryFilters().AsNoTracking().Where(a => a.TenantId == group.Key)
                .OrderByDescending(a => a.Seq).Select(a => new { a.Seq, a.Hash }).FirstOrDefaultAsync(ct);
            long seq = last?.Seq ?? 0;
            string prev = last?.Hash ?? AuditChain.GenesisHash;
            foreach (var a in group.OrderBy(a => a.CreatedUtc).ThenBy(a => a.Id))
            {
                a.Seq = ++seq;
                var sealedEntry = AuditChain.Seal(ToEntry(a), prev, auditKey.Value);
                a.PrevHash = sealedEntry.PrevHash; a.Hash = sealedEntry.Hash;
                prev = a.Hash;
            }
        }
    }

    /// <summary>Adds an explicit business event (login, refund, override...). Saved with the next SaveChanges.</summary>
    public AuditLog Audit(string action, string entity, string entityId, string? reason = null, string? detailsJson = null,
        Guid? tenantId = null, Guid? branchId = null, string? userName = null)
    {
        var a = new AuditLog
        {
            TenantId = tenantId ?? current.TenantId ?? Guid.Empty,
            Action = action, Entity = entity, EntityId = entityId, Reason = reason, NewJson = detailsJson, BranchId = branchId
        };
        if (userName is not null) { a.UserName = userName; a.UserId = "anonymous"; a.Role = "-"; }
        AuditLogs.Add(a);
        return a;
    }
}
