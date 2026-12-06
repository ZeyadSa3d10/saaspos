# SaaS POS Platform

نظام نقاط بيع وإدارة مطاعم وكافيهات ومتاجر متعدد العملاء (**Multi-tenant SaaS POS**) مبني بـ **.NET 10 + EF Core + SQLite/SQL Server** و**React + TypeScript + Vite**.

## المزايا المنفّذة
- **نواة مالية وأمنية مختبرة (46 اختبارًا)**:
  - حساب الفواتير (`OrderCalculator`): بنود ← خصم ← خدمة ← ضريبة ← توصيل ← إجمالي، مع دعم الأسعار **غير شاملة** و**شاملة الضريبة** (للسوبرماركت والمحلات).
  - المرتجعات الجزئية والكلية (`RefundCalculator`) بدون فرق قرش واحد.
  - الدفع المقسّم (`PaymentAllocator`): كاش / بطاقة / فودافون كاش / إنستا باي، ورد الباقي من الكاش فقط.
  - سياسات الاشتراكات (`SubscriptionPolicy`) + الباقات والمزايا (`Basic` / `Pro` / `Premium` + Add-ons) + الترخيص الموقّع للأجهزة الأوفلاين (`ECDSA P-256` مع تدوير المفاتيح).
  - سلسلة تجزئة الرقابة (`AuditChain` بـ HMAC-SHA256) غير قابلة للتعديل وتكشف أي حذف أو تعديل أو إعادة ترتيب.
- **API متكامل (`backend/api`)**:
  - عزل العملاء الإلزامي (Global Query Filters + حارس `SaveChangesAsync`).
  - تسجيل دخول بكود الشركة + كلمة مرور أو دخول سريع للكاشير بـ **PIN**، وRefresh Token Rotation مع كشف إعادة الاستخدام، وحماية من التخمين (Rate/Throttle).
  - لوحة **Super Admin**: إنشاء شركة + اشتراك + فرع + مدير في Transaction واحدة، التجديد، الإيقاف/التفعيل، Impersonation مسجّل السبب، أكواد تفعيل الأجهزة الأوفلاين، والرقابة المركزية.
  - كاشير POS (مع طابور أوفلاين يرفع الطلبات تلقائيًا عند عودة النت)، الكابتن، شاشة المطبخ KDS، الطاولات وتوليد QR موقّع، المنيو والوصفات وتكلفة الطعام، المخزون بجدول حركات Append-only، العملاء والولاء، التوصيل والمندوبين، الحجوزات، الورديات والخزينة، التقارير الذكية وكشف التلاعب، والموقع العام للطلب الأونلاين + تتبع الطلبات.
- **واجهة React ريسبونسف (`frontend/`)**:
  - تصميم أبيض أساسي هادئ + **Dark Mode** كامل (بدون وميض عند التحميل) + ترجمة **عربي (RTL) / إنجليزي (LTR)**.
  - يعمل على الكمبيوتر والتابلت والموبايل (Bottom Nav + Bottom Sheet Modals + جداول تتحول لكروت على الموبايل).

## تشغيل النظام محليًا

### 1. تشغيل الباك إند (API)
```powershell
cd backend/api
dotnet run
```
يعمل على `http://localhost:5080`. عند التشغيل الأول في بيئة `Development` يتم إنشاء قاعدة البيانات `App_Data/saaspos.db` ومفاتيح التطوير `App_Data/dev-secrets.json` تلقائيًا مع بيانات تجريبية.

### 2. تشغيل الواجهة (Frontend)
```powershell
cd frontend
npm install
npm run dev
```
افتح `http://localhost:5173`.

أو لتشغيل الاثنين معًا مباشرة:
```powershell
.\start-dev.ps1
```

## حسابات التجربة (Development Seed)
- **لوحة Super Admin** (`/platform/login`):
  - المستخدم: `superadmin` | كلمة المرور: `SuperAdmin#2027`
- **شركة 1: مطعم وكافيه الأمل** (كود الشركة: `alamal`) — باقة `Pro` + توصيل + موقع أونلاين:
  - مدير الشركة: `admin` / `Admin#202700`
  - كاشير (دخول بـ PIN): `cashier1` / PIN `1357` (أو كلمة المرور `Cashier#2027`)
  - كابتن: `captain1` / PIN `2468`
  - مطبخ: `kitchen1` / `Kitchen#2027`
  - رابط الموقع الأونلاين العام: `/r/alamal`
- **شركة 2: سوبرماركت النيل** (كود الشركة: `nilemart`) — باقة `Basic` + أسعار شاملة الضريبة:
  - مدير الشركة: `admin` / `Admin#202700`

## الاختبارات
```powershell
cd backend
dotnet run --project tests/SaaSPos.Core.Tests
```
```powershell
cd frontend
npm run typecheck
npm run build
```

## إعدادات الإنتاج (Production)
في بيئة غير `Development` يرفض السيرفر البدء إذا لم تُضبط المتغيرات البيئية التالية:
- `Jwt__Key` (32 حرفًا على الأقل)
- `Audit__Key` (Base64 بطول 32 بايت على الأقل)
- `License__PrivateKey` و`License__PublicKey` (مفاتيح ECDSA P-256 بصيغة Base64)
- `Cors__AllowedOrigins__0`
