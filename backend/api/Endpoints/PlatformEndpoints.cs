using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Api.Services;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Endpoints;

public sealed record CreateTenantReq(
    string Code, string Name, string? ContactName, string? Phone,
    DeploymentMode Mode, string PlanKey, int Months, decimal PricePerMonth,
    string BranchName, string BranchCode, BranchKind BranchKind,
    string AdminUserName, string AdminFullName, string AdminPassword,
    string[]? AddOns = null, string? Notes = null);

public sealed record UpdateTenantReq(
    string? Name, string? ContactName, string? Phone, string? Notes,
    DeploymentMode? Mode, int? GraceDays, string? PlanKey,
    string[]? AddOns, string[]? DisabledFeatures, decimal? PricePerMonth,
    DateTime? EndUtc = null);

public sealed record RenewTenantReq(int Months, decimal Amount, string Method, string? Reference);
public sealed record SuspendTenantReq(string Reason);
public sealed record ImpersonateReq(string Reason);
public sealed record CreateDeviceReq(Guid BranchId, string Name, string ShortCode);

public static class PlatformEndpoints
{
    public static void MapPlatformEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/platform").RequirePlatform();

        g.MapGet("/dashboard", async (AppDbContext db, CancellationToken ct) =>
        {
            var now = DateTime.UtcNow;
            var tenants = await db.Tenants.AsNoTracking().Include(t => t.Subscription)
                .OrderByDescending(t => t.CreatedUtc).ToListAsync(ct);
            var devices = await db.Devices.IgnoreQueryFilters().AsNoTracking().Where(d => !d.IsDeleted).ToListAsync(ct);
            var allPayments = await db.SubscriptionPayments.AsNoTracking().OrderByDescending(p => p.CreatedUtc).ToListAsync(ct);

            var branchCounts = await db.Branches.IgnoreQueryFilters().AsNoTracking().Where(b => !b.IsDeleted)
                .GroupBy(b => b.TenantId).Select(gr => new { gr.Key, Count = gr.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var stationCounts = await db.PosStations.IgnoreQueryFilters().AsNoTracking().Where(s => !s.IsDeleted)
                .GroupBy(s => s.TenantId).Select(gr => new { gr.Key, Count = gr.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var userCounts = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => !u.IsDeleted)
                .GroupBy(u => u.TenantId).Select(gr => new { gr.Key, Count = gr.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var orderStats = await db.Orders.IgnoreQueryFilters().AsNoTracking()
                .GroupBy(o => o.TenantId)
                .Select(gr => new { gr.Key, Count = gr.Count(), Sales = gr.Sum(x => x.Total) })
                .ToDictionaryAsync(x => x.Key, ct);

            var paymentsByTenant = allPayments.GroupBy(p => p.TenantId)
                .ToDictionary(gr => gr.Key, gr => gr.OrderByDescending(x => x.CreatedUtc).ToList());
            var tenantMap = tenants.ToDictionary(t => t.Id);

            var built = tenants.Select(t => new { Tenant = t, State = TenantStateService.Build(t) }).ToList();
            int active = built.Count(x => x.State.State is SubscriptionState.Active or SubscriptionState.ExpiringSoon);
            int inGrace = built.Count(x => x.State.State == SubscriptionState.InGrace);
            int expiring7 = built.Count(x => x.State.CanOperate && x.State.Status.DaysRemaining <= 7 && x.State.State != SubscriptionState.InGrace);
            int expiring30 = built.Count(x => x.State.CanOperate && x.State.Status.DaysRemaining <= 30 && x.State.State != SubscriptionState.InGrace);
            int suspended = built.Count(x => x.State.State is SubscriptionState.Suspended or SubscriptionState.Cancelled);
            int expired = built.Count(x => x.State.State == SubscriptionState.Expired);
            decimal mrr = built.Where(x => x.State.CanOperate).Sum(x => x.Tenant.Subscription?.PricePerMonth ?? 0m);
            decimal totalCollectedRevenue = allPayments.Sum(p => p.Amount);

            var alerts = built.Where(x => !x.State.CanOperate || x.State.State is SubscriptionState.InGrace or SubscriptionState.ExpiringSoon)
                .Select(x => new
                {
                    tenantId = x.Tenant.Id, code = x.Tenant.Code, name = x.Tenant.Name,
                    state = x.State.State.ToString(), daysRemaining = x.State.Status.DaysRemaining, endUtc = x.State.EndUtc
                }).ToList();

            var upcomingPayments = built
                .Where(x => x.Tenant.Subscription is not null)
                .OrderBy(x => x.State.EndUtc)
                .Select(x =>
                {
                    var t = x.Tenant;
                    var sub = t.Subscription!;
                    var pays = paymentsByTenant.GetValueOrDefault(t.Id) ?? [];
                    var lastPay = pays.FirstOrDefault();
                    var firstPay = pays.OrderBy(p => p.PeriodStartUtc).FirstOrDefault();
                    int daysLeft = x.State.Status.DaysRemaining;
                    string urgency = sub.IsSuspended ? "suspended"
                        : x.State.State == SubscriptionState.Expired ? "overdue"
                        : x.State.State == SubscriptionState.InGrace ? "grace"
                        : daysLeft <= 7 ? "due_7d"
                        : daysLeft <= 30 ? "due_30d"
                        : "scheduled";
                    return new
                    {
                        tenantId = t.Id,
                        code = t.Code,
                        name = t.Name,
                        contactName = t.ContactName,
                        phone = t.Phone,
                        planKey = x.State.PlanKey,
                        state = x.State.State.ToString(),
                        isSuspended = sub.IsSuspended,
                        urgency,
                        firstStartedUtc = firstPay?.PeriodStartUtc ?? sub.StartUtc,
                        nextPaymentDate = sub.EndUtc,
                        graceEndsUtc = x.State.Status.GraceEndsUtc,
                        daysRemaining = daysLeft,
                        monthlyAmount = sub.PricePerMonth,
                        totalPaid = pays.Sum(p => p.Amount),
                        lastPaidAmount = lastPay?.Amount ?? 0m,
                        lastPaidUtc = lastPay?.CreatedUtc
                    };
                }).ToList();

            var tenantsOverview = built.Select(x =>
            {
                var t = x.Tenant;
                var sub = t.Subscription;
                var pays = paymentsByTenant.GetValueOrDefault(t.Id) ?? [];
                var firstPay = pays.OrderBy(p => p.PeriodStartUtc).FirstOrDefault();
                orderStats.TryGetValue(t.Id, out var os);
                return new
                {
                    id = t.Id,
                    code = t.Code,
                    name = t.Name,
                    contactName = t.ContactName,
                    phone = t.Phone,
                    mode = t.Mode.ToString(),
                    planKey = x.State.PlanKey,
                    state = x.State.State.ToString(),
                    canOperate = x.State.CanOperate,
                    isSuspended = sub?.IsSuspended ?? false,
                    suspendReason = sub?.SuspendReason,
                    firstStartedUtc = firstPay?.PeriodStartUtc ?? sub?.StartUtc ?? t.CreatedUtc,
                    startUtc = sub?.StartUtc,
                    endUtc = x.State.EndUtc,
                    graceEndsUtc = x.State.Status.GraceEndsUtc,
                    daysRemaining = x.State.Status.DaysRemaining,
                    pricePerMonth = sub?.PricePerMonth ?? 0m,
                    totalPaid = pays.Sum(p => p.Amount),
                    paymentsCount = pays.Count,
                    branchesCount = branchCounts.GetValueOrDefault(t.Id),
                    posStationsCount = stationCounts.GetValueOrDefault(t.Id),
                    usersCount = userCounts.GetValueOrDefault(t.Id),
                    ordersCount = os?.Count ?? 0,
                    totalSales = os?.Sales ?? 0m
                };
            }).ToList();

            var staleDevices = devices.Where(d => d.IsActivated && !d.IsRevoked && d.LastSyncUtc < now.AddDays(-3))
                .Select(d => new
                {
                    d.Id, d.TenantId,
                    tenantName = tenantMap.GetValueOrDefault(d.TenantId)?.Name ?? "",
                    d.Name, d.LastSyncUtc
                }).ToList();

            var planBreakdown = built.GroupBy(x => x.State.PlanKey)
                .Select(gr => new { plan = gr.Key, count = gr.Count() }).ToList();

            var recentPayments = allPayments.Take(20).Select(p =>
            {
                tenantMap.TryGetValue(p.TenantId, out var tn);
                return new
                {
                    p.Id, p.TenantId,
                    tenantName = tn?.Name ?? "",
                    tenantCode = tn?.Code ?? "",
                    p.PlanKey, p.Months, p.Amount, p.Method, p.Reference,
                    p.PeriodStartUtc, p.PeriodEndUtc, p.RecordedBy, p.CreatedUtc
                };
            }).ToList();

            return Results.Ok(new
            {
                totalTenants = tenants.Count,
                activeTenants = active,
                inGraceTenants = inGrace,
                expiringIn7Days = expiring7,
                expiringIn30Days = expiring30,
                suspendedTenants = suspended,
                expiredTenants = expired,
                mrr,
                totalCollectedRevenue,
                totalBranches = branchCounts.Values.Sum(),
                totalPosStations = stationCounts.Values.Sum(),
                totalUsers = userCounts.Values.Sum(),
                totalOrdersCount = orderStats.Values.Sum(o => o.Count),
                totalOrdersSales = orderStats.Values.Sum(o => o.Sales),
                alerts,
                upcomingPayments,
                tenantsOverview,
                staleDevices,
                planBreakdown,
                recentPayments
            });
        });

        g.MapGet("/tenants", async (string? q, string? state, AppDbContext db, CancellationToken ct) =>
        {
            var tenants = await db.Tenants.AsNoTracking().Include(t => t.Subscription)
                .OrderByDescending(t => t.CreatedUtc).ToListAsync(ct);

            var userCounts = await db.Users.IgnoreQueryFilters().AsNoTracking()
                .Where(u => !u.IsDeleted).GroupBy(u => u.TenantId).Select(gr => new { gr.Key, Count = gr.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var branchCounts = await db.Branches.IgnoreQueryFilters().AsNoTracking()
                .Where(b => !b.IsDeleted).GroupBy(b => b.TenantId).Select(gr => new { gr.Key, Count = gr.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var stationCounts = await db.PosStations.IgnoreQueryFilters().AsNoTracking()
                .Where(s => !s.IsDeleted).GroupBy(s => s.TenantId).Select(gr => new { gr.Key, Count = gr.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var paymentTotals = await db.SubscriptionPayments.AsNoTracking()
                .GroupBy(p => p.TenantId)
                .Select(gr => new
                {
                    gr.Key,
                    TotalPaid = gr.Sum(x => x.Amount),
                    FirstStart = gr.Min(x => x.PeriodStartUtc),
                    LastPaidAt = gr.Max(x => x.CreatedUtc)
                })
                .ToDictionaryAsync(x => x.Key, ct);

            var rows = tenants.Select(t =>
            {
                var s = TenantStateService.Build(t);
                paymentTotals.TryGetValue(t.Id, out var pt);
                return new
                {
                    id = t.Id, code = t.Code, name = t.Name, contactName = t.ContactName, phone = t.Phone,
                    mode = t.Mode.ToString(), planKey = s.PlanKey,
                    firstStartedUtc = pt?.FirstStart ?? t.Subscription?.StartUtc ?? t.CreatedUtc,
                    startUtc = t.Subscription?.StartUtc, endUtc = s.EndUtc,
                    graceEndsUtc = s.Status.GraceEndsUtc,
                    daysRemaining = s.Status.DaysRemaining, state = s.State.ToString(), canOperate = s.CanOperate,
                    isSuspended = t.Subscription?.IsSuspended ?? false,
                    suspendReason = t.Subscription?.SuspendReason,
                    pricePerMonth = t.Subscription?.PricePerMonth ?? 0m,
                    totalPaid = pt?.TotalPaid ?? 0m,
                    lastPaidUtc = pt?.LastPaidAt,
                    usersCount = userCounts.GetValueOrDefault(t.Id),
                    maxUsers = s.Plan.MaxUsers,
                    branchesCount = branchCounts.GetValueOrDefault(t.Id),
                    maxBranches = s.Plan.MaxBranches,
                    posStationsCount = stationCounts.GetValueOrDefault(t.Id)
                };
            }).Where(r =>
                (string.IsNullOrWhiteSpace(q) || r.name.Contains(q, StringComparison.OrdinalIgnoreCase) || r.code.Contains(q, StringComparison.OrdinalIgnoreCase)) &&
                (string.IsNullOrWhiteSpace(state) || r.state.Equals(state, StringComparison.OrdinalIgnoreCase))
            ).ToList();

            return Results.Ok(rows);
        });

        g.MapPost("/tenants", async (CreateTenantReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            var code = CompanyCode.Normalize(req.Code);
            if (!CompanyCode.IsValid(code))
                throw AppException.BadRequest("invalid_company_code", "Company code must be 3-30 lowercase letters/digits/hyphens and not reserved.");

            var plan = PlanCatalog.Find(req.PlanKey) ?? throw AppException.BadRequest("invalid_plan", "Unknown plan key.");
            if (req.Months is < 1 or > 60) throw AppException.BadRequest("invalid_months", "Months must be between 1 and 60.");

            var pErrs = PasswordPolicy.Validate(req.AdminPassword, req.AdminUserName, code);
            if (pErrs.Count > 0)
                throw AppException.BadRequest("weak_password", "Admin password does not meet security policy.", new { rules = pErrs });

            if (await db.Tenants.AnyAsync(t => t.Code == code, ct))
                throw AppException.Conflict("company_code_taken", "This company code is already in use.");

            var addOns = (req.AddOns ?? []).Where(Features.All.Contains).Distinct().ToArray();
            var now = DateTime.UtcNow;
            var end = now.AddMonths(req.Months);

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            using var cross = current.AllowCrossTenantWrites();

            var tenant = new Tenant
            {
                Code = code, Name = req.Name.Trim(), ContactName = req.ContactName?.Trim(), Phone = req.Phone?.Trim(),
                Notes = req.Notes?.Trim(), Mode = req.Mode, AddOns = string.Join(",", addOns),
                QrSecret = RandomNumberGenerator.GetBytes(32), QrVersion = 1,
                PricesIncludeTax = req.BranchKind is BranchKind.Supermarket or BranchKind.Shop,
                ServicePercent = req.BranchKind is BranchKind.Restaurant or BranchKind.Cafe ? 12m : 0m
            };
            db.Tenants.Add(tenant);
            current.SetTenant(tenant.Id);

            var sub = new Subscription
            {
                TenantId = tenant.Id, PlanKey = plan.Key, StartUtc = now, EndUtc = end, PricePerMonth = req.PricePerMonth
            };
            db.Subscriptions.Add(sub);
            db.SubscriptionPayments.Add(new SubscriptionPayment
            {
                TenantId = tenant.Id, PlanKey = plan.Key, Months = req.Months,
                Amount = req.PricePerMonth * req.Months, Method = "manual",
                PeriodStartUtc = now, PeriodEndUtc = end, RecordedBy = current.UserName
            });

            var branch = new Branch
            {
                TenantId = tenant.Id, Name = req.BranchName.Trim(),
                Code = string.IsNullOrWhiteSpace(req.BranchCode) ? "MAIN" : req.BranchCode.Trim().ToUpperInvariant(),
                Kind = req.BranchKind
            };
            db.Branches.Add(branch);
            tenant.StoreBranchId = branch.Id;

            var adminUser = new User
            {
                TenantId = tenant.Id,
                UserName = req.AdminUserName.Trim(),
                NormalizedUserName = req.AdminUserName.Trim().ToUpperInvariant(),
                FullName = req.AdminFullName.Trim(),
                Role = Roles.CompanyAdmin,
                PasswordHash = SecretHasher.Hash(req.AdminPassword),
                MustChangePassword = true
            };
            db.Users.Add(adminUser);
            db.UserBranches.Add(new UserBranch { TenantId = tenant.Id, UserId = adminUser.Id, BranchId = branch.Id });

            db.Audit("CreateTenant", "Tenant", tenant.Id.ToString(), $"Provisioned {code} ({plan.Key})", tenantId: tenant.Id);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            states.Invalidate(tenant.Id);

            return Results.Created($"/api/platform/tenants/{tenant.Id}", new { id = tenant.Id, code = tenant.Code, name = tenant.Name });
        });

        g.MapGet("/tenants/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var t = await db.Tenants.AsNoTracking().Include(x => x.Subscription).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("Tenant");
            var state = TenantStateService.Build(t);

            var branches = await db.Branches.IgnoreQueryFilters().AsNoTracking()
                .Where(b => b.TenantId == id && !b.IsDeleted).OrderBy(b => b.Name).ToListAsync(ct);
            var posStations = await db.PosStations.IgnoreQueryFilters().AsNoTracking()
                .Where(s => s.TenantId == id && !s.IsDeleted).OrderBy(s => s.Name).ToListAsync(ct);
            var users = await db.Users.IgnoreQueryFilters().AsNoTracking()
                .Where(u => u.TenantId == id && !u.IsDeleted)
                .Select(u => new { u.Id, u.UserName, u.FullName, u.Role, u.IsActive, u.LastLoginUtc }).ToListAsync(ct);
            var devices = await db.Devices.IgnoreQueryFilters().AsNoTracking()
                .Where(d => d.TenantId == id && !d.IsDeleted)
                .Select(d => new { d.Id, d.BranchId, d.Name, d.ShortCode, d.IsActivated, d.IsRevoked, d.LastSyncUtc, d.LastLicenseIssuedUtc }).ToListAsync(ct);
            var payments = await db.SubscriptionPayments.AsNoTracking()
                .Where(p => p.TenantId == id).OrderByDescending(p => p.CreatedUtc).ToListAsync(ct);

            var ordersSummary = await db.Orders.IgnoreQueryFilters().AsNoTracking()
                .Where(o => o.TenantId == id)
                .GroupBy(_ => 1)
                .Select(gr => new
                {
                    count = gr.Count(),
                    sales = gr.Sum(o => o.Total),
                    lastOrderUtc = gr.Max(o => (DateTime?)o.CreatedUtc)
                })
                .FirstOrDefaultAsync(ct);
            int openShiftsCount = await db.Shifts.IgnoreQueryFilters().AsNoTracking()
                .CountAsync(s => s.TenantId == id && s.Status == ShiftStatus.Open, ct);
            var recentAudit = await db.AuditLogs.IgnoreQueryFilters().AsNoTracking()
                .Where(a => a.TenantId == id)
                .OrderByDescending(a => a.Seq)
                .Take(25)
                .Select(a => new { a.Id, a.Seq, a.UserName, a.Role, a.Action, a.Entity, a.Reason, a.CreatedUtc })
                .ToListAsync(ct);

            var firstStartedUtc = payments.Count > 0
                ? payments.Min(p => p.PeriodStartUtc)
                : t.Subscription?.StartUtc ?? t.CreatedUtc;
            decimal totalPaid = payments.Sum(p => p.Amount);
            var lastPay = payments.FirstOrDefault();

            return Results.Ok(new
            {
                id = t.Id, code = t.Code, name = t.Name, contactName = t.ContactName, phone = t.Phone, notes = t.Notes,
                createdUtc = t.CreatedUtc,
                mode = t.Mode.ToString(), graceDays = t.GraceDays,
                planKey = state.PlanKey,
                addOns = t.AddOns.Split(',', StringSplitOptions.RemoveEmptyEntries),
                disabledFeatures = t.DisabledFeatures.Split(',', StringSplitOptions.RemoveEmptyEntries),
                effectiveFeatures = Features.All.Where(state.Entitlements.Has).ToArray(),
                limits = new { maxUsers = state.Plan.MaxUsers, maxBranches = state.Plan.MaxBranches, maxCaptainDevices = state.Plan.MaxCaptainDevices },
                billingSummary = new
                {
                    firstStartedUtc,
                    totalPaid,
                    paymentsCount = payments.Count,
                    nextPaymentDate = t.Subscription?.EndUtc,
                    nextDueAmount = t.Subscription?.PricePerMonth ?? 0m,
                    lastPaidAmount = lastPay?.Amount ?? 0m,
                    lastPaidUtc = lastPay?.CreatedUtc,
                    lastPaidMethod = lastPay?.Method,
                    lastPaidReference = lastPay?.Reference
                },
                stats = new
                {
                    branchesCount = branches.Count,
                    posStationsCount = posStations.Count,
                    usersCount = users.Count,
                    devicesCount = devices.Count,
                    ordersCount = ordersSummary?.count ?? 0,
                    totalSales = ordersSummary?.sales ?? 0m,
                    lastOrderUtc = ordersSummary?.lastOrderUtc,
                    openShiftsCount
                },
                subscription = t.Subscription is null ? null : new
                {
                    t.Subscription.PlanKey, t.Subscription.StartUtc, t.Subscription.EndUtc,
                    t.Subscription.IsSuspended, t.Subscription.IsCancelled, t.Subscription.SuspendReason, t.Subscription.PricePerMonth,
                    state = state.State.ToString(), daysRemaining = state.Status.DaysRemaining, canOperate = state.CanOperate, graceEndsUtc = state.Status.GraceEndsUtc
                },
                branches, posStations, users, devices, payments, recentAudit
            });
        });

        g.MapPatch("/tenants/{id:guid}", async (Guid id, UpdateTenantReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            using var cross = current.AllowCrossTenantWrites();
            var t = await db.Tenants.Include(x => x.Subscription).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("Tenant");

            if (req.Name is not null) t.Name = req.Name.Trim();
            if (req.ContactName is not null) t.ContactName = req.ContactName.Trim();
            if (req.Phone is not null) t.Phone = req.Phone.Trim();
            if (req.Notes is not null) t.Notes = req.Notes.Trim();
            if (req.Mode.HasValue) t.Mode = req.Mode.Value;
            if (req.GraceDays.HasValue) t.GraceDays = Math.Clamp(req.GraceDays.Value, 0, 60);
            if (req.AddOns is not null) t.AddOns = string.Join(",", req.AddOns.Where(Features.All.Contains).Distinct());
            if (req.DisabledFeatures is not null) t.DisabledFeatures = string.Join(",", req.DisabledFeatures.Where(Features.All.Contains).Distinct());

            if (t.Subscription is not null)
            {
                if (req.PlanKey is not null)
                {
                    var p = PlanCatalog.Find(req.PlanKey) ?? throw AppException.BadRequest("invalid_plan", "Unknown plan key.");
                    t.Subscription.PlanKey = p.Key;
                }
                if (req.PricePerMonth.HasValue) t.Subscription.PricePerMonth = req.PricePerMonth.Value;
                if (req.EndUtc.HasValue) t.Subscription.EndUtc = req.EndUtc.Value.ToUniversalTime();
            }

            await db.SaveChangesAsync(ct);
            states.Invalidate(t.Id);
            return Results.Ok(new { updated = true });
        });

        g.MapPost("/tenants/{id:guid}/renew", async (Guid id, RenewTenantReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            using var cross = current.AllowCrossTenantWrites();
            var t = await db.Tenants.Include(x => x.Subscription).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("Tenant");
            var sub = t.Subscription ?? throw AppException.NotFound("Subscription");

            var policy = new SubscriptionPolicy(t.GraceDays);
            var renewed = policy.Renew(new SubscriptionInfo(sub.StartUtc, sub.EndUtc, sub.IsSuspended, sub.IsCancelled), req.Months, DateTime.UtcNow);
            sub.StartUtc = renewed.StartUtc;
            sub.EndUtc = renewed.EndUtc;
            sub.IsCancelled = false;

            db.SubscriptionPayments.Add(new SubscriptionPayment
            {
                TenantId = t.Id, PlanKey = sub.PlanKey, Months = req.Months, Amount = req.Amount,
                Method = req.Method, Reference = req.Reference,
                PeriodStartUtc = renewed.StartUtc, PeriodEndUtc = renewed.EndUtc, RecordedBy = current.UserName
            });
            db.Audit("RenewSubscription", "Subscription", sub.Id.ToString(), $"Renewed +{req.Months}m", tenantId: t.Id);
            await db.SaveChangesAsync(ct);
            states.Invalidate(t.Id);
            return Results.Ok(new { startUtc = sub.StartUtc, endUtc = sub.EndUtc });
        });

        g.MapPost("/tenants/{id:guid}/suspend", async (Guid id, SuspendTenantReq req, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Reason)) throw AppException.BadRequest("reason_required", "Reason is required.");
            using var cross = current.AllowCrossTenantWrites();
            var sub = await db.Subscriptions.FirstOrDefaultAsync(s => s.TenantId == id, ct) ?? throw AppException.NotFound("Subscription");
            sub.IsSuspended = true;
            sub.SuspendReason = req.Reason.Trim();
            db.AuditReason = req.Reason.Trim();
            await db.SaveChangesAsync(ct);
            states.Invalidate(id);
            return Results.Ok(new { suspended = true });
        });

        g.MapPost("/tenants/{id:guid}/unsuspend", async (Guid id, AppDbContext db, ICurrentContext current, ITenantStateService states, CancellationToken ct) =>
        {
            using var cross = current.AllowCrossTenantWrites();
            var sub = await db.Subscriptions.FirstOrDefaultAsync(s => s.TenantId == id, ct) ?? throw AppException.NotFound("Subscription");
            sub.IsSuspended = false;
            sub.SuspendReason = null;
            db.AuditReason = "Reactivated by platform admin";
            await db.SaveChangesAsync(ct);
            states.Invalidate(id);
            return Results.Ok(new { suspended = false });
        });

        g.MapPost("/tenants/{id:guid}/impersonate", async (Guid id, ImpersonateReq req, AppDbContext db, ICurrentContext current,
            ITenantStateService states, JwtService jwt, JwtOptions opts, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Reason)) throw AppException.BadRequest("reason_required", "Impersonation reason is required.");
            var state = await states.GetAsync(id, ct) ?? throw AppException.NotFound("Tenant");

            using var cross = current.AllowCrossTenantWrites();
            current.SetTenant(id);
            var admin = await db.Users.Include(u => u.Branches)
                .FirstOrDefaultAsync(u => u.Role == Roles.CompanyAdmin && u.IsActive, ct)
                ?? await db.Users.Include(u => u.Branches).FirstOrDefaultAsync(u => u.IsActive, ct)
                ?? throw AppException.NotFound("Tenant admin user");

            db.Audit("PlatformImpersonation", "Tenant", id.ToString(), req.Reason.Trim(), tenantId: Guid.Empty);
            return Results.Ok(await AuthEndpoints.IssueTenantSessionAsync(db, current, jwt, opts, admin, state, current.UserId, "ImpersonatedLogin", ct));
        });

        // Devices for offline/hybrid tenants
        g.MapPost("/tenants/{id:guid}/devices", async (Guid id, CreateDeviceReq req, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            using var cross = current.AllowCrossTenantWrites();
            current.SetTenant(id);
            var branchExists = await db.Branches.AnyAsync(b => b.Id == req.BranchId, ct);
            if (!branchExists) throw AppException.NotFound("Branch");

            var activationCode = $"{req.ShortCode.Trim().ToUpperInvariant()}-{Convert.ToHexString(RandomNumberGenerator.GetBytes(4))}";
            var dev = new DeviceRegistration
            {
                TenantId = id, BranchId = req.BranchId, Name = req.Name.Trim(),
                ShortCode = req.ShortCode.Trim().ToUpperInvariant(),
                ActivationCodeHash = JwtService.HashToken(activationCode),
                ActivationExpiresUtc = DateTime.UtcNow.AddHours(48)
            };
            db.Devices.Add(dev);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/platform/devices/{dev.Id}", new { id = dev.Id, activationCode, expiresUtc = dev.ActivationExpiresUtc });
        });

        g.MapPost("/devices/{deviceId:guid}/revoke", async (Guid deviceId, AppDbContext db, ICurrentContext current, CancellationToken ct) =>
        {
            using var cross = current.AllowCrossTenantWrites();
            var dev = await db.Devices.IgnoreQueryFilters().FirstOrDefaultAsync(d => d.Id == deviceId && !d.IsDeleted, ct)
                ?? throw AppException.NotFound("Device");
            dev.IsRevoked = true;
            db.Audit("RevokeDevice", "DeviceRegistration", dev.Id.ToString(), "Revoked by platform admin", tenantId: dev.TenantId);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { revoked = true });
        });

        // Central platform audit + chain verify
        g.MapGet("/audit", async (Guid? tenantId, string? action, string? entity, int? page, int? pageSize, AppDbContext db, CancellationToken ct) =>
        {
            int p = Math.Max(1, page ?? 1);
            int ps = Math.Clamp(pageSize ?? 40, 1, 200);

            var q = db.AuditLogs.IgnoreQueryFilters().AsNoTracking().AsQueryable();
            if (tenantId.HasValue) q = q.Where(a => a.TenantId == tenantId.Value);
            if (!string.IsNullOrWhiteSpace(action)) q = q.Where(a => a.Action == action);
            if (!string.IsNullOrWhiteSpace(entity)) q = q.Where(a => a.Entity == entity);

            var total = await q.CountAsync(ct);
            var items = await q.OrderByDescending(a => a.CreatedUtc).ThenByDescending(a => a.Seq)
                .Skip((p - 1) * ps).Take(ps).ToListAsync(ct);
            return Results.Ok(new { total, page = p, pageSize = ps, items });
        });

        g.MapPost("/audit/verify", async (Guid? tenantId, AuditVerifierService verifier, CancellationToken ct) =>
        {
            var res = await verifier.VerifyChainAsync(tenantId ?? Guid.Empty, ct);
            return Results.Ok(res);
        });
    }
}
