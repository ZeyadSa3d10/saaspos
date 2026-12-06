using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using SaaSPos.Api.Domain;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Core.Audit;
using SaaSPos.Core.Billing;
using SaaSPos.Core.Orders;
using SaaSPos.Core.Security;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Services;

public sealed record ChainVerifyResult(bool Intact, int CheckedCount, long? BrokenAtSeq, string? LastHash);

public sealed class AuditVerifierService(AppDbContext db, AuditKey auditKey)
{
    public async Task<ChainVerifyResult> VerifyChainAsync(Guid tenantId, CancellationToken ct)
    {
        var logs = await db.AuditLogs.IgnoreQueryFilters().AsNoTracking()
            .Where(a => a.TenantId == tenantId)
            .OrderBy(a => a.Seq)
            .ToListAsync(ct);

        if (logs.Count == 0) return new ChainVerifyResult(true, 0, null, AuditChain.GenesisHash);
        var entries = logs.Select(AppDbContext.ToEntry).ToList();
        var broken = AuditChain.FindFirstBreak(entries, auditKey.Value);
        return new ChainVerifyResult(broken is null, logs.Count, broken, logs[^1].Hash);
    }
}

public static class SeedData
{
    public static async Task EnsureSeededAsync(IServiceProvider sp, IConfiguration cfg, IHostEnvironment env)
    {
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var current = scope.ServiceProvider.GetRequiredService<ICurrentContext>();

        await SchemaSynchronizer.EnsureSchemaAsync(db);

        // Ensure a platform admin always exists
        if (!await db.PlatformAdmins.AnyAsync())
        {
            var user = cfg["Seed:PlatformAdminUser"] ?? "superadmin";
            var pass = cfg["Seed:PlatformAdminPassword"] ?? "SuperAdmin#2027";
            db.PlatformAdmins.Add(new PlatformAdmin
            {
                UserName = user,
                NormalizedUserName = user.ToUpperInvariant(),
                FullName = "مدير المنصة / Platform Owner",
                PasswordHash = SecretHasher.Hash(pass),
                MustChangePassword = !env.IsDevelopment(),
                IsActive = true
            });
            db.Audit("SeedPlatformAdmin", "PlatformAdmin", user, "Initial platform bootstrap", tenantId: Guid.Empty, userName: "system");
            await db.SaveChangesAsync();
        }

        // In non-dev, only seed sample tenants when explicitly requested
        if (!env.IsDevelopment() && cfg["Seed:DemoData"] != "true") return;
        if (await db.Tenants.AnyAsync())
        {
            await SeedMallModulesIfNeededAsync(db, current);
            return;
        }

        using var cross = current.AllowCrossTenantWrites();
        var now = DateTime.UtcNow;

        // ───────── Tenant 1: Al-Amal Grill & Cafe (Pro + OnlineStore + Delivery) ─────────
        var t1 = new Tenant
        {
            Code = "alamal",
            Name = "مطعم وكافيه الأمل — Al-Amal Grill & Cafe",
            ContactName = "أحمد محمود",
            Phone = "01012345678",
            Notes = "عميل تجريبي متكامل (مطعم + كابتن + QR + موقع طلبات أونلاين)",
            Mode = DeploymentMode.Hybrid,
            GraceDays = 7,
            AddOns = $"{Features.OnlineStore},{Features.Delivery},{Features.Reservations},{Features.OwnerApp}",
            ServicePercent = 12m,
            TaxPercent = 14m,
            TaxOnService = true,
            PricesIncludeTax = false,
            VodafoneCashNumber = "01001234567",
            InstaPayAddress = "alamal@instapay",
            PaymentAccountName = "شركة الأمل للمطاعم",
            StoreEnabled = true,
            StoreOpen = true,
            StoreTagline = "أشهى المشويات والمشروبات الطازجة — توصيل سريع",
            AutoApproveOnlineOrders = false,
            StartBeforePaymentVerified = false,
            QrSecret = RandomNumberGenerator.GetBytes(32),
            QrVersion = 1,
            MaxDiscountPercentWithoutSupervisor = 10
        };
        db.Tenants.Add(t1);
        current.SetTenant(t1.Id);

        db.Subscriptions.Add(new Subscription
        {
            TenantId = t1.Id,
            PlanKey = "pro",
            StartUtc = now.AddDays(-25),
            EndUtc = now.AddDays(340),
            PricePerMonth = 1500m
        });
        db.SubscriptionPayments.Add(new SubscriptionPayment
        {
            TenantId = t1.Id, PlanKey = "pro", Months = 12, Amount = 15000m,
            Method = "bank_transfer", Reference = "TRX-9001", PeriodStartUtc = now.AddDays(-25),
            PeriodEndUtc = now.AddDays(340), RecordedBy = "superadmin"
        });

        var bMain = new Branch { TenantId = t1.Id, Name = "فرع المعادي الرئيسي", Code = "MAD", Kind = BranchKind.Restaurant, Address = "شارع 9 المعادي، القاهرة", Phone = "0223456789" };
        var bZam = new Branch { TenantId = t1.Id, Name = "فرع الزمالك كافيه", Code = "ZAM", Kind = BranchKind.Cafe, Address = "26 يوليو، الزمالك", Phone = "0227654321" };
        db.Branches.AddRange(bMain, bZam);
        t1.StoreBranchId = bMain.Id;

        var uAdmin = new User { TenantId = t1.Id, UserName = "admin", NormalizedUserName = "ADMIN", FullName = "أحمد محمود (المدير العام)", Role = Roles.CompanyAdmin, PasswordHash = SecretHasher.Hash("Admin#202700"), PinHash = SecretHasher.Hash("1973") };
        var uMgr = new User { TenantId = t1.Id, UserName = "manager", NormalizedUserName = "MANAGER", FullName = "سارة علي (مديرة الفرع)", Role = Roles.Manager, PasswordHash = SecretHasher.Hash("Manager#2027"), PinHash = SecretHasher.Hash("2580") };
        var uCash = new User { TenantId = t1.Id, UserName = "cashier1", NormalizedUserName = "CASHIER1", FullName = "كريم حسن (كاشير)", Role = Roles.Cashier, PasswordHash = SecretHasher.Hash("Cashier#2027"), PinHash = SecretHasher.Hash("1357") };
        var uCap = new User { TenantId = t1.Id, UserName = "captain1", NormalizedUserName = "CAPTAIN1", FullName = "عمر طارق (كابتن أوردر)", Role = Roles.Captain, PasswordHash = SecretHasher.Hash("Captain#2027"), PinHash = SecretHasher.Hash("2468") };
        var uKit = new User { TenantId = t1.Id, UserName = "kitchen1", NormalizedUserName = "KITCHEN1", FullName = "شيف خالد (المطبخ)", Role = Roles.Kitchen, PasswordHash = SecretHasher.Hash("Kitchen#2027") };
        db.Users.AddRange(uAdmin, uMgr, uCash, uCap, uKit);
        foreach (var u in new[] { uAdmin, uMgr, uCash, uCap, uKit })
        {
            db.UserBranches.Add(new UserBranch { TenantId = t1.Id, UserId = u.Id, BranchId = bMain.Id });
            if (u == uAdmin || u == uMgr)
                db.UserBranches.Add(new UserBranch { TenantId = t1.Id, UserId = u.Id, BranchId = bZam.Id });
        }

        // Tables
        var tables = new List<DiningTable>();
        for (int i = 1; i <= 8; i++)
        {
            tables.Add(new DiningTable
            {
                TenantId = t1.Id, BranchId = bMain.Id,
                Name = $"T{i}", Capacity = i <= 4 ? 4 : 6,
                Section = i <= 5 ? "الصالة الرئيسية" : "التراس"
            });
        }
        db.Tables.AddRange(tables);

        // Categories & Items
        var catGrill = new MenuCategory { TenantId = t1.Id, Name = "المشويات", NameEn = "Grills", SortOrder = 1 };
        var catApp = new MenuCategory { TenantId = t1.Id, Name = "المقبلات والسلطات", NameEn = "Appetizers & Salads", SortOrder = 2 };
        var catDrink = new MenuCategory { TenantId = t1.Id, Name = "المشروبات", NameEn = "Beverages", SortOrder = 3 };
        var catSweet = new MenuCategory { TenantId = t1.Id, Name = "الحلويات", NameEn = "Desserts", SortOrder = 4 };
        db.MenuCategories.AddRange(catGrill, catApp, catDrink, catSweet);

        var items = new[]
        {
            new MenuItem { TenantId = t1.Id, CategoryId = catGrill.Id, Name = "مشكل مشويات الأمل", NameEn = "Al-Amal Mixed Grill", Description = "كباب، كفتة، شيش طاووق مع أرز بسمتي وعيش", Sku = "GR-01", Price = 320m, Station = "kitchen", PrepMinutes = 18 },
            new MenuItem { TenantId = t1.Id, CategoryId = catGrill.Id, Name = "كفتة مشوية على الفحم", NameEn = "Charcoal Kofta", Description = "نصف كيلو كفتة بلدي مشوية", Sku = "GR-02", Price = 240m, Station = "kitchen", PrepMinutes = 15 },
            new MenuItem { TenantId = t1.Id, CategoryId = catGrill.Id, Name = "شيش طاووق", NameEn = "Shish Tawook", Description = "صدور دجاج متبلة مشوية", Sku = "GR-03", Price = 195m, Station = "kitchen", PrepMinutes = 14 },
            new MenuItem { TenantId = t1.Id, CategoryId = catGrill.Id, Name = "برجر لحم أنجوس", NameEn = "Angus Beef Burger", Description = "200 جم لحم أنجوس مع جبنة شيدر وبطاطس", Sku = "GR-04", Price = 175m, Station = "kitchen", PrepMinutes = 12 },
            new MenuItem { TenantId = t1.Id, CategoryId = catApp.Id, Name = "حمص بالطحينة", NameEn = "Hummus Tahina", Description = "حمص كريمي بزيت الزيتون", Sku = "AP-01", Price = 55m, Station = "kitchen", PrepMinutes = 5 },
            new MenuItem { TenantId = t1.Id, CategoryId = catApp.Id, Name = "سلطة فتوش", NameEn = "Fattoush Salad", Description = "خضار طازج مع دبس الرمان", Sku = "AP-02", Price = 65m, Station = "kitchen", PrepMinutes = 6 },
            new MenuItem { TenantId = t1.Id, CategoryId = catApp.Id, Name = "سمبوسك لحمة (4 قطع)", NameEn = "Beef Sambousek (4pcs)", Description = "مقرمشة ومحشوة لحم مفروم", Sku = "AP-03", Price = 75m, Station = "kitchen", PrepMinutes = 8 },
            new MenuItem { TenantId = t1.Id, CategoryId = catDrink.Id, Name = "عصير مانجو فريش", NameEn = "Fresh Mango Juice", Description = "مانجو طبيعي بدون سكر مضاف", Sku = "DR-01", Price = 60m, Station = "bar", PrepMinutes = 4 },
            new MenuItem { TenantId = t1.Id, CategoryId = catDrink.Id, Name = "آيس لاتيه كراميل", NameEn = "Iced Caramel Latte", Description = "إسبريسو مزدوج مع حليب وكراميل", Sku = "DR-02", Price = 70m, Station = "bar", PrepMinutes = 4 },
            new MenuItem { TenantId = t1.Id, CategoryId = catDrink.Id, Name = "شاي بالنعناع", NameEn = "Mint Tea", Description = "شاي أحمر طازج مع نعناع أخضر", Sku = "DR-03", Price = 30m, Station = "bar", PrepMinutes = 3 },
            new MenuItem { TenantId = t1.Id, CategoryId = catSweet.Id, Name = "أم علي بالمكسرات", NameEn = "Om Ali Nuts", Description = "طاجن ساخن بالكريمة والمكسرات", Sku = "SW-01", Price = 85m, Station = "dessert", PrepMinutes = 7 },
            new MenuItem { TenantId = t1.Id, CategoryId = catSweet.Id, Name = "تشيز كيك لوتس", NameEn = "Lotus Cheesecake", Description = "تشيز كيك بارد بصوص اللوتس", Sku = "SW-02", Price = 95m, Station = "dessert", PrepMinutes = 4 }
        };
        db.MenuItems.AddRange(items);

        // Inventory + Recipes
        var stMeat = new StockItem { TenantId = t1.Id, Name = "لحم مفروم بلدي", Unit = "kg", Quantity = 35m, ReorderLevel = 8m, CostPerUnit = 340m };
        var stChick = new StockItem { TenantId = t1.Id, Name = "صدور دجاج", Unit = "kg", Quantity = 24m, ReorderLevel = 6m, CostPerUnit = 190m };
        var stMango = new StockItem { TenantId = t1.Id, Name = "مانجو طازج", Unit = "kg", Quantity = 4.5m, ReorderLevel = 5m, CostPerUnit = 45m }; // low stock alert!
        var stBeans = new StockItem { TenantId = t1.Id, Name = "بن إسبريسو", Unit = "kg", Quantity = 7m, ReorderLevel = 2m, CostPerUnit = 580m };
        db.StockItems.AddRange(stMeat, stChick, stMango, stBeans);

        db.RecipeLines.AddRange(
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[0].Id, StockItemId = stMeat.Id, Quantity = 0.25m },
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[0].Id, StockItemId = stChick.Id, Quantity = 0.20m },
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[1].Id, StockItemId = stMeat.Id, Quantity = 0.45m },
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[2].Id, StockItemId = stChick.Id, Quantity = 0.30m },
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[3].Id, StockItemId = stMeat.Id, Quantity = 0.20m },
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[7].Id, StockItemId = stMango.Id, Quantity = 0.35m },
            new RecipeLine { TenantId = t1.Id, MenuItemId = items[8].Id, StockItemId = stBeans.Id, Quantity = 0.02m }
        );
        db.StockMovements.AddRange(
            new StockMovement { TenantId = t1.Id, StockItemId = stMeat.Id, BranchId = bMain.Id, Delta = 35m, Reason = StockReason.Purchase, UserId = uAdmin.Id, Note = "رصيد افتتاحي" },
            new StockMovement { TenantId = t1.Id, StockItemId = stChick.Id, BranchId = bMain.Id, Delta = 24m, Reason = StockReason.Purchase, UserId = uAdmin.Id, Note = "رصيد افتتاحي" },
            new StockMovement { TenantId = t1.Id, StockItemId = stMango.Id, BranchId = bMain.Id, Delta = 4.5m, Reason = StockReason.Purchase, UserId = uAdmin.Id, Note = "رصيد افتتاحي" },
            new StockMovement { TenantId = t1.Id, StockItemId = stBeans.Id, BranchId = bMain.Id, Delta = 7m, Reason = StockReason.Purchase, UserId = uAdmin.Id, Note = "رصيد افتتاحي" }
        );

        // Delivery zones & drivers
        var z1 = new DeliveryZone { TenantId = t1.Id, Name = "المعادي ودجلة", Fee = 25m, MinOrder = 100m };
        var z2 = new DeliveryZone { TenantId = t1.Id, Name = "زهراء المعادي", Fee = 35m, MinOrder = 150m };
        var z3 = new DeliveryZone { TenantId = t1.Id, Name = "المقطم / حلوان", Fee = 50m, MinOrder = 250m };
        db.DeliveryZones.AddRange(z1, z2, z3);

        var dr1 = new Driver { TenantId = t1.Id, Name = "إسلام محسن", Phone = "01112223334" };
        var dr2 = new Driver { TenantId = t1.Id, Name = "محمد سمير", Phone = "01223334445" };
        db.Drivers.AddRange(dr1, dr2);

        // Customers & Reservations
        var c1 = new Customer { TenantId = t1.Id, Name = "يوسف نبيل", Phone = "01099887766", Address = "14 ش 9 المعادي", Points = 180, OrdersCount = 5, TotalSpent = 1850m };
        var c2 = new Customer { TenantId = t1.Id, Name = "نور الهدى", Phone = "01155443322", Address = "شارع النصر، المعادي", Points = 95, OrdersCount = 2, TotalSpent = 920m };
        db.Customers.AddRange(c1, c2);

        db.Reservations.Add(new Reservation
        {
            TenantId = t1.Id, BranchId = bMain.Id, TableId = tables[4].Id, Name = "طارق الشريف",
            Phone = "01066554433", PartySize = 6, AtUtc = now.AddHours(3), Status = ReservationStatus.Booked, Notes = "عيد ميلاد"
        });

        // Open Shift for cashier1
        var shift = new Shift { TenantId = t1.Id, BranchId = bMain.Id, UserId = uCash.Id, OpeningCash = 1000m, OpenedUtc = now.AddHours(-4) };
        db.Shifts.Add(shift);

        // Sample Orders (1 completed paid, 1 in-kitchen DineIn on T2, 1 pending online verification!)
        var pricing = new PricingRules(12m, 14m, true, false);
        var o1Lines = new[] { new OrderLineInput("1", items[0].Price, 1m), new OrderLineInput("2", items[7].Price, 2m) };
        var o1Tot = OrderCalculator.Calculate(o1Lines, pricing);
        var o1 = new Order
        {
            TenantId = t1.Id, BranchId = bMain.Id, Number = "MAD-0001", TrackingCode = "AMAL01",
            Source = OrderSource.Cashier, Type = OrderType.DineIn, Status = OrderStatus.Completed,
            PaymentStatus = PaymentStatus.Paid, TableId = tables[0].Id, CustomerId = c1.Id, CustomerName = c1.Name, Phone = c1.Phone,
            ServicePercent = 12m, TaxPercent = 14m, TaxOnService = true,
            Subtotal = o1Tot.Subtotal, Discount = 0m, Service = o1Tot.Service, Tax = o1Tot.Tax, Total = o1Tot.Total, PaidAmount = o1Tot.Total,
            CreatedByUserId = uCash.Id, ApprovedByUserId = uCash.Id, ApprovedUtc = now.AddHours(-3), CompletedUtc = now.AddHours(-2), StockDeducted = true, LoyaltyAwarded = true,
            CreatedUtc = now.AddHours(-3)
        };
        o1.Lines.Add(new OrderLine { TenantId = t1.Id, OrderId = o1.Id, MenuItemId = items[0].Id, Name = items[0].Name, Station = "kitchen", UnitPrice = items[0].Price, Quantity = 1m, Gross = o1Tot.Lines[0].Gross, ServiceShare = o1Tot.Lines[0].ServiceShare, TaxShare = o1Tot.Lines[0].TaxShare, Value = o1Tot.Lines[0].Value, ReadyInKitchen = true });
        o1.Lines.Add(new OrderLine { TenantId = t1.Id, OrderId = o1.Id, MenuItemId = items[7].Id, Name = items[7].Name, Station = "bar", UnitPrice = items[7].Price, Quantity = 2m, Gross = o1Tot.Lines[1].Gross, ServiceShare = o1Tot.Lines[1].ServiceShare, TaxShare = o1Tot.Lines[1].TaxShare, Value = o1Tot.Lines[1].Value, ReadyInKitchen = true });
        o1.Payments.Add(new Payment { TenantId = t1.Id, OrderId = o1.Id, Method = PaymentMethod.Cash, Amount = o1Tot.Total, Status = PaymentRecordStatus.Verified, ShiftId = shift.Id, CreatedByUserId = uCash.Id, VerifiedByUserId = uCash.Id, VerifiedUtc = now.AddHours(-2) });

        var o2Lines = new[] { new OrderLineInput("1", items[1].Price, 1m), new OrderLineInput("2", items[8].Price, 2m) };
        var o2Tot = OrderCalculator.Calculate(o2Lines, pricing);
        var o2 = new Order
        {
            TenantId = t1.Id, BranchId = bMain.Id, Number = "MAD-0002", TrackingCode = "AMAL02",
            Source = OrderSource.Captain, Type = OrderType.DineIn, Status = OrderStatus.InKitchen,
            PaymentStatus = PaymentStatus.Unpaid, TableId = tables[1].Id,
            ServicePercent = 12m, TaxPercent = 14m, TaxOnService = true,
            Subtotal = o2Tot.Subtotal, Service = o2Tot.Service, Tax = o2Tot.Tax, Total = o2Tot.Total,
            CreatedByUserId = uCap.Id, ApprovedByUserId = uCap.Id, ApprovedUtc = now.AddMinutes(-18), SentToKitchenUtc = now.AddMinutes(-17), StockDeducted = true,
            CreatedUtc = now.AddMinutes(-18)
        };
        o2.Lines.Add(new OrderLine { TenantId = t1.Id, OrderId = o2.Id, MenuItemId = items[1].Id, Name = items[1].Name, Station = "kitchen", UnitPrice = items[1].Price, Quantity = 1m, Notes = "استواء وسط", Gross = o2Tot.Lines[0].Gross, ServiceShare = o2Tot.Lines[0].ServiceShare, TaxShare = o2Tot.Lines[0].TaxShare, Value = o2Tot.Lines[0].Value });
        o2.Lines.Add(new OrderLine { TenantId = t1.Id, OrderId = o2.Id, MenuItemId = items[8].Id, Name = items[8].Name, Station = "bar", UnitPrice = items[8].Price, Quantity = 2m, Gross = o2Tot.Lines[1].Gross, ServiceShare = o2Tot.Lines[1].ServiceShare, TaxShare = o2Tot.Lines[1].TaxShare, Value = o2Tot.Lines[1].Value, ReadyInKitchen = true });

        var o3Lines = new[] { new OrderLineInput("1", items[3].Price, 2m), new OrderLineInput("2", items[11].Price, 1m) };
        var o3Tot = OrderCalculator.Calculate(o3Lines, pricing, null, z1.Fee);
        var o3 = new Order
        {
            TenantId = t1.Id, BranchId = bMain.Id, Number = "MAD-0003", TrackingCode = "AMAL03",
            Source = OrderSource.OnlineWeb, Type = OrderType.Delivery, Status = OrderStatus.PendingApproval,
            PaymentStatus = PaymentStatus.AwaitingVerification, CustomerId = c2.Id, CustomerName = c2.Name, Phone = c2.Phone, Address = c2.Address, DeliveryZoneId = z1.Id,
            ServicePercent = 12m, TaxPercent = 14m, TaxOnService = true,
            Subtotal = o3Tot.Subtotal, Service = o3Tot.Service, Tax = o3Tot.Tax, DeliveryFee = o3Tot.Delivery, Total = o3Tot.Total,
            CreatedUtc = now.AddMinutes(-5)
        };
        o3.Lines.Add(new OrderLine { TenantId = t1.Id, OrderId = o3.Id, MenuItemId = items[3].Id, Name = items[3].Name, Station = "kitchen", UnitPrice = items[3].Price, Quantity = 2m, Gross = o3Tot.Lines[0].Gross, ServiceShare = o3Tot.Lines[0].ServiceShare, TaxShare = o3Tot.Lines[0].TaxShare, Value = o3Tot.Lines[0].Value });
        o3.Lines.Add(new OrderLine { TenantId = t1.Id, OrderId = o3.Id, MenuItemId = items[11].Id, Name = items[11].Name, Station = "dessert", UnitPrice = items[11].Price, Quantity = 1m, Gross = o3Tot.Lines[1].Gross, ServiceShare = o3Tot.Lines[1].ServiceShare, TaxShare = o3Tot.Lines[1].TaxShare, Value = o3Tot.Lines[1].Value });
        o3.Payments.Add(new Payment { TenantId = t1.Id, OrderId = o3.Id, Method = PaymentMethod.VodafoneCash, Amount = o3Tot.Total, Reference = "VF-8841209", Status = PaymentRecordStatus.Pending });

        var dayKey = now.AddHours(2).ToString("yyyyMMdd");
        db.OrderCounters.Add(new OrderCounter { TenantId = t1.Id, BranchId = bMain.Id, DayKey = dayKey, Last = 3 });
        db.Orders.AddRange(o1, o2, o3);

        // One registered device for hybrid offline mode
        var dev1 = new DeviceRegistration
        {
            TenantId = t1.Id, BranchId = bMain.Id, Name = "كاشير الصالة 1", ShortCode = "C1",
            IsActivated = true, LastSyncUtc = now.AddMinutes(-3), LastLicenseIssuedUtc = now.AddDays(-1)
        };
        db.Devices.Add(dev1);
        await db.SaveChangesAsync();

        // ───────── Tenant 2: Nile Supermarket (Basic, Tax-Inclusive Prices) ─────────
        var t2 = new Tenant
        {
            Code = "nilemart",
            Name = "سوبرماركت النيل — Nile Market",
            ContactName = "كريم فؤاد",
            Phone = "01200001111",
            Mode = DeploymentMode.Online,
            GraceDays = 7,
            ServicePercent = 0m,
            TaxPercent = 14m,
            TaxOnService = false,
            PricesIncludeTax = true,
            StoreEnabled = true,
            StoreOpen = true,
            QrSecret = RandomNumberGenerator.GetBytes(32),
            QrVersion = 1
        };
        db.Tenants.Add(t2);
        current.SetTenant(t2.Id);

        db.Subscriptions.Add(new Subscription
        {
            TenantId = t2.Id, PlanKey = "basic", StartUtc = now.AddMonths(-11), EndUtc = now.AddDays(5), PricePerMonth = 650m // ExpiringSoon!
        });
        var b2 = new Branch { TenantId = t2.Id, Name = "فرع مدينة نصر", Code = "NSR", Kind = BranchKind.Supermarket, Address = "عباس العقاد، مدينة نصر" };
        db.Branches.Add(b2);
        t2.StoreBranchId = b2.Id;
        var u2 = new User { TenantId = t2.Id, UserName = "admin", NormalizedUserName = "ADMIN", FullName = "كريم فؤاد", Role = Roles.CompanyAdmin, PasswordHash = SecretHasher.Hash("Admin#202700"), PinHash = SecretHasher.Hash("4569") };
        db.Users.Add(u2);
        db.UserBranches.Add(new UserBranch { TenantId = t2.Id, UserId = u2.Id, BranchId = b2.Id });
        var catGroc = new MenuCategory { TenantId = t2.Id, Name = "بقالة ومشروبات", NameEn = "Groceries", SortOrder = 1 };
        db.MenuCategories.Add(catGroc);
        db.MenuItems.AddRange(
            new MenuItem { TenantId = t2.Id, CategoryId = catGroc.Id, Name = "حليب كامل الدسم 1 لتر", NameEn = "Full Cream Milk 1L", Barcode = "6221000001012", Sku = "MK-01", Price = 45m, Station = "none" },
            new MenuItem { TenantId = t2.Id, CategoryId = catGroc.Id, Name = "أرز مصري فاخر 1 كجم", NameEn = "Egyptian Rice 1kg", Barcode = "6221000001029", Sku = "RC-01", Price = 38m, Station = "none" },
            new MenuItem { TenantId = t2.Id, CategoryId = catGroc.Id, Name = "زيت عباد شمس 800 مل", NameEn = "Sunflower Oil 800ml", Barcode = "6221000001036", Sku = "OL-01", Price = 82m, Station = "none" }
        );
        await db.SaveChangesAsync();

        await SeedMallModulesIfNeededAsync(db, current);
    }

    private static async Task SeedMallModulesIfNeededAsync(AppDbContext db, ICurrentContext current)
    {
        var t1 = await db.Tenants.IgnoreQueryFilters().FirstOrDefaultAsync(t => t.Code == "alamal");
        if (t1 is null) return;

        using var cross = current.AllowCrossTenantWrites();
        current.SetTenant(t1.Id);

        if (await db.PosStations.AnyAsync()) return;

        var branches = await db.Branches.OrderBy(b => b.CreatedUtc).ToListAsync();
        var bMain = branches.FirstOrDefault(b => b.Code == "MAD") ?? branches.FirstOrDefault();
        var bZam = branches.FirstOrDefault(b => b.Code == "ZAM");
        if (bMain is null) return;

        // Extra Gazala-Mall-style branches (Warehouse, Patisserie/Vitrine, Central)
        var bWh = await db.Branches.FirstOrDefaultAsync(b => b.Code == "WH1");
        if (bWh is null)
        {
            bWh = new Branch
            {
                TenantId = t1.Id, Name = "المخزن الرئيسي للتوريد", Code = "WH1",
                Kind = BranchKind.Warehouse, ServiceType = BranchServiceType.CounterSale,
                HasKitchenPrinter = false, ServicePercent = 0m, TaxPercent = 0m,
                Address = "المنطقة الصناعية — مخزن مركزي"
            };
            db.Branches.Add(bWh);
        }
        var bVit = await db.Branches.FirstOrDefaultAsync(b => b.Code == "VIT");
        if (bVit is null)
        {
            bVit = new Branch
            {
                TenantId = t1.Id, Name = "باترينة الحلواني", Code = "VIT",
                Kind = BranchKind.Patisserie, ServiceType = BranchServiceType.CounterSale,
                HasKitchenPrinter = false, ServicePercent = 0m, TaxPercent = 14m,
                ParentBranchId = bMain.Id, Address = "مدخل المول الرئيسي"
            };
            db.Branches.Add(bVit);
        }
        var bCen = await db.Branches.FirstOrDefaultAsync(b => b.Code == "CNT");
        if (bCen is null)
        {
            bCen = new Branch
            {
                TenantId = t1.Id, Name = "السنترال والصيانة", Code = "CNT",
                Kind = BranchKind.Central, ServiceType = BranchServiceType.CounterSale,
                HasKitchenPrinter = false, ServicePercent = 0m, TaxPercent = 14m,
                Address = "بوابة 2 — خدمات مالية وصيانة"
            };
            db.Branches.Add(bCen);
        }

        // Multiple POS Stations per branch
        var ps1 = new PosStation { TenantId = t1.Id, BranchId = bMain.Id, Name = "كاشير الصالة 1", Code = "MAD-POS1", ReceiptCopies = 1, KitchenCopies = 1 };
        var ps2 = new PosStation { TenantId = t1.Id, BranchId = bMain.Id, Name = "كاشير الصالة 2", Code = "MAD-POS2", ReceiptCopies = 1, KitchenCopies = 1 };
        var ps3 = new PosStation { TenantId = t1.Id, BranchId = bMain.Id, Name = "كاشير التيك أواي", Code = "MAD-TK1", ReceiptCopies = 1, KitchenCopies = 1 };
        db.PosStations.AddRange(ps1, ps2, ps3);
        if (bZam is not null)
        {
            db.PosStations.Add(new PosStation { TenantId = t1.Id, BranchId = bZam.Id, Name = "كاشير الزمالك 1", Code = "ZAM-POS1" });
        }
        db.PosStations.Add(new PosStation { TenantId = t1.Id, BranchId = bVit.Id, Name = "كاشير الباترينة 1", Code = "VIT-POS1" });
        db.PosStations.Add(new PosStation { TenantId = t1.Id, BranchId = bCen.Id, Name = "شباك السنترال 1", Code = "CNT-POS1" });

        // Link cashier1 open shift to ps1 + add sample shift expense
        var openShift = await db.Shifts.FirstOrDefaultAsync(s => s.Status == ShiftStatus.Open);
        var adminUser = await db.Users.FirstOrDefaultAsync(u => u.UserName == "admin");
        if (openShift is not null)
        {
            openShift.PosStationId ??= ps1.Id;
            if (!await db.ShiftExpenses.AnyAsync(e => e.ShiftId == openShift.Id))
            {
                db.ShiftExpenses.Add(new ShiftExpense
                {
                    TenantId = t1.Id, ShiftId = openShift.Id, BranchId = openShift.BranchId,
                    UserId = openShift.UserId, Amount = 75m, Category = "مستلزمات تشغيل",
                    Description = "شراء ثلج ومستلزمات نظافة للبار"
                });
            }
        }

        // Dedicated Supervisor PIN
        if (!await db.SupervisorPins.AnyAsync())
        {
            db.SupervisorPins.Add(new SupervisorPin
            {
                TenantId = t1.Id, Label = "مشرف الصالة المسائي",
                PinHash = SecretHasher.Hash("9512"), CreatedByUserId = adminUser?.Id, IsActive = true
            });
        }

        // Coupons
        if (!await db.Coupons.AnyAsync())
        {
            db.Coupons.AddRange(
                new Coupon
                {
                    TenantId = t1.Id, Code = "WELCOME10", DiscountKind = DiscountKind.Percent,
                    DiscountValue = 10m, MinOrderValue = 100m, MaxDiscountAmount = 80m,
                    MaxUses = 200, Description = "خصم ترحيبي 10% بحد أقصى 80 ج.م", IsActive = true
                },
                new Coupon
                {
                    TenantId = t1.Id, Code = "ALAMAL50", DiscountKind = DiscountKind.Fixed,
                    DiscountValue = 50m, MinOrderValue = 300m,
                    MaxUses = 100, Description = "خصم 50 ج.م للطلبات فوق 300 ج.م", IsActive = true
                }
            );
        }

        // Suppliers + Ledger
        if (!await db.Suppliers.AnyAsync())
        {
            var sup1 = new Supplier { TenantId = t1.Id, Name = "شركة النيل للحوم والدواجن", Phone = "01022334455", Address = "سوق العبور", Balance = 4500m };
            var sup2 = new Supplier { TenantId = t1.Id, Name = "مؤسسة الدلتا للمشروبات", Phone = "01133445566", Address = "مدينة نصر", Balance = 1200m };
            db.Suppliers.AddRange(sup1, sup2);
            db.SupplierTransactions.AddRange(
                new SupplierTransaction { TenantId = t1.Id, SupplierId = sup1.Id, Type = SupplierTransactionType.Purchase, Amount = 8500m, BalanceAfter = 8500m, Reference = "INV-441", Notes = "توريد لحوم ودواجن أسبوعي", UserId = adminUser?.Id },
                new SupplierTransaction { TenantId = t1.Id, SupplierId = sup1.Id, Type = SupplierTransactionType.Payment, Amount = 4000m, BalanceAfter = 4500m, Reference = "PAY-109", Notes = "دفعة نقدية", UserId = adminUser?.Id },
                new SupplierTransaction { TenantId = t1.Id, SupplierId = sup2.Id, Type = SupplierTransactionType.Purchase, Amount = 1200m, BalanceAfter = 1200m, Reference = "INV-208", Notes = "بن إسبريسو ومانجو", UserId = adminUser?.Id }
            );
        }

        // Branch stock levels + pending voucher for cashier receipt confirmation
        var stocks = await db.StockItems.ToListAsync();
        if (stocks.Count > 0 && !await db.BranchStockLevels.AnyAsync())
        {
            foreach (var st in stocks)
            {
                db.BranchStockLevels.Add(new BranchStockLevel { TenantId = t1.Id, BranchId = bWh.Id, StockItemId = st.Id, Quantity = st.Quantity });
                db.BranchStockLevels.Add(new BranchStockLevel { TenantId = t1.Id, BranchId = bMain.Id, StockItemId = st.Id, Quantity = Math.Round(st.Quantity / 2m, 2) });
            }
            var v = new StockVoucher
            {
                TenantId = t1.Id, VoucherNumber = "SV-DEMO-001", Type = StockVoucherType.IssueToBranch,
                FromBranchId = bWh.Id, ToBranchId = bMain.Id, Status = StockVoucherStatus.Pending,
                Notes = "صرف دفعة لحوم ومانجو لفرع المعادي", CreatedByUserId = adminUser?.Id,
                Items =
                [
                    new StockVoucherItem { TenantId = t1.Id, StockItemId = stocks[0].Id, Quantity = 10m, UnitCost = stocks[0].CostPerUnit },
                    new StockVoucherItem { TenantId = t1.Id, StockItemId = stocks.Count > 2 ? stocks[2].Id : stocks[0].Id, Quantity = 8m, UnitCost = stocks.Count > 2 ? stocks[2].CostPerUnit : stocks[0].CostPerUnit }
                ]
            };
            db.StockVouchers.Add(v);
        }

        // Maintenance request
        if (!await db.MaintenanceRequests.AnyAsync())
        {
            db.MaintenanceRequests.Add(new MaintenanceRequest
            {
                TenantId = t1.Id, BranchId = bCen.Id, TicketNumber = "MNT-1001",
                CustomerName = "محمود حسن", CustomerPhone = "01098765432",
                DeviceOrItem = "iPhone 14 Pro", Description = "تغيير شاشة أصلية + فحص البطارية",
                TotalCost = 3500m, PaidAmount = 1000m, Status = MaintenanceStatus.InProgress,
                ScheduledUtc = DateTime.UtcNow.AddDays(1), CreatedByUserId = adminUser?.Id
            });
        }

        // Central wallets
        if (!await db.CentralWallets.AnyAsync())
        {
            var wCash = new CentralWallet { TenantId = t1.Id, BranchId = bCen.Id, Name = "خزينة السنترال الرئيسية", Provider = "Cash", Balance = 12500m };
            var wVf = new CentralWallet { TenantId = t1.Id, BranchId = bCen.Id, Name = "محفظة فودافون كاش", Provider = "VodafoneCash", AccountIdentifier = "01001234567", Balance = 8400m };
            var wIp = new CentralWallet { TenantId = t1.Id, BranchId = bCen.Id, Name = "حساب إنستا باي", Provider = "InstaPay", AccountIdentifier = "alamal@instapay", Balance = 15200m };
            db.CentralWallets.AddRange(wCash, wVf, wIp);
            db.CentralWalletTransactions.AddRange(
                new CentralWalletTransaction { TenantId = t1.Id, WalletId = wVf.Id, Type = WalletTxType.Deposit, Amount = 8400m, BalanceAfter = 8400m, Notes = "رصيد افتتاحي" },
                new CentralWalletTransaction { TenantId = t1.Id, WalletId = wIp.Id, Type = WalletTxType.Deposit, Amount = 15200m, BalanceAfter = 15200m, Notes = "رصيد افتتاحي" }
            );
        }

        // POS station for Tenant 2 (Nile Market) too
        var t2 = await db.Tenants.IgnoreQueryFilters().FirstOrDefaultAsync(t => t.Code == "nilemart");
        if (t2 is not null)
        {
            current.SetTenant(t2.Id);
            if (!await db.PosStations.AnyAsync())
            {
                var b2 = await db.Branches.FirstOrDefaultAsync();
                if (b2 is not null)
                {
                    db.PosStations.AddRange(
                        new PosStation { TenantId = t2.Id, BranchId = b2.Id, Name = "كاشير السوبرماركت 1", Code = "NSR-POS1" },
                        new PosStation { TenantId = t2.Id, BranchId = b2.Id, Name = "كاشير السوبرماركت 2", Code = "NSR-POS2" }
                    );
                }
            }
        }

        await db.SaveChangesAsync();
    }
}
