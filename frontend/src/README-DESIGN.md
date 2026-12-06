# SaaS POS Design System & Architecture

## Theme Tokens (`src/ui/tokens.css`)
- **Primary Light Theme**: White surfaces (`--bg-surface: #ffffff`) over soft off-white canvas (`--bg-page: #f5f7fa`), calm teal accent (`--accent: #0f766e`), subtle borders, rounded 12–16px cards.
- **Dark Mode**: Controlled by `<html data-theme="dark">` (set inline in `index.html` before React mounts to prevent FOUC). Persisted in `localStorage['pos.theme']`.
- **RTL/LTR**: Uses CSS logical properties (`margin-inline`, `padding-inline`, `inset-inline-*`, `text-align: start`) everywhere so Arabic (`dir="rtl"`) and English (`dir="ltr"`) mirror cleanly.

## Component Library (`src/ui/`)
- Preview all components in both Light & Dark themes and RTL/LTR at `/ui-kit`.
- Core exports from `@/ui`: `Button`, `IconButton`, `Spinner`, `Field`, `Input`, `PasswordInput`, `Select`, `Textarea`, `Checkbox`, `Switch`, `SearchInput`, `DateRange`, `PasswordStrength`, `Card`, `Badge`, `StatusPill`, `StatCard`, `PageHeader`, `EmptyState`, `Skeleton`, `ProgressBar`, `Tabs`, `Segmented`, `Tooltip`, `Alert`, `Dropdown`, `Modal`, `Drawer`, `ConfirmDialog`, `ToastProvider`/`useToast`, `Table`, `Pagination`, `SimpleBarChart`, `SimpleLineChart`, `DonutChart`.

## Adding a New Feature
1. Create `src/features/<area>/<Area>Page.tsx`.
2. Add translation keys in `src/i18n/ar.ts` and `src/i18n/en.ts`.
3. Register the navigation link in `src/app/navigation.tsx` (with optional `permission` and `feature` gates).
4. Add the route in `src/app/routes.tsx` wrapped in `<RequireTenantAuth>` and `<RequireGuard>`.
