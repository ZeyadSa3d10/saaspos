import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  Clock,
  LayoutDashboard,
  Monitor,
  Package,
  QrCode,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tablet,
  TicketPercent,
  Truck,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';

export interface NavItem {
  key: string;
  path: string;
  labelKey: string;
  groupKey: string;
  icon: LucideIcon;
  permission?: string;
  feature?: string;
  roles?: string[];
  requiresCentral?: boolean;
  mobilePrimary?: boolean;
}

export const TENANT_NAV: NavItem[] = [
  { key: 'dashboard', path: '/app', labelKey: 'nav.dashboard', groupKey: 'nav.groups.main', icon: LayoutDashboard, permission: 'reports.view', mobilePrimary: true },
  { key: 'pos', path: '/app/pos', labelKey: 'nav.pos', groupKey: 'nav.groups.operations', icon: ShoppingBag, permission: 'orders.create', roles: ['Cashier'], mobilePrimary: true },
  { key: 'orders', path: '/app/orders', labelKey: 'nav.orders', groupKey: 'nav.groups.operations', icon: Receipt, mobilePrimary: true },
  { key: 'kitchen', path: '/app/kitchen', labelKey: 'nav.kitchen', groupKey: 'nav.groups.operations', icon: ChefHat },
  { key: 'captain', path: '/app/captain', labelKey: 'nav.captain', groupKey: 'nav.groups.operations', icon: Tablet, feature: 'captain' },
  { key: 'tables', path: '/app/tables', labelKey: 'nav.tables', groupKey: 'nav.groups.operations', icon: QrCode },
  { key: 'menu', path: '/app/menu', labelKey: 'nav.menu', groupKey: 'nav.groups.catalog', icon: UtensilsCrossed, mobilePrimary: true },
  { key: 'inventory', path: '/app/inventory', labelKey: 'nav.inventory', groupKey: 'nav.groups.catalog', icon: Package },
  { key: 'vouchers', path: '/app/vouchers', labelKey: 'nav.vouchers', groupKey: 'nav.groups.catalog', icon: ClipboardCheck },
  { key: 'suppliers', path: '/app/suppliers', labelKey: 'nav.suppliers', groupKey: 'nav.groups.catalog', icon: Truck, permission: 'stock.adjust' },
  { key: 'coupons', path: '/app/coupons', labelKey: 'nav.coupons', groupKey: 'nav.groups.catalog', icon: TicketPercent, permission: 'menu.manage' },
  { key: 'maintenance', path: '/app/maintenance', labelKey: 'nav.maintenance', groupKey: 'nav.groups.operations', icon: Wrench, requiresCentral: true },
  { key: 'customers', path: '/app/customers', labelKey: 'nav.customers', groupKey: 'nav.groups.crm', icon: Users },
  { key: 'delivery', path: '/app/delivery', labelKey: 'nav.delivery', groupKey: 'nav.groups.crm', icon: Truck },
  { key: 'reservations', path: '/app/reservations', labelKey: 'nav.reservations', groupKey: 'nav.groups.crm', icon: CalendarClock, feature: 'reservations' },
  { key: 'reports', path: '/app/reports', labelKey: 'nav.reports', groupKey: 'nav.groups.admin', icon: BarChart3, permission: 'reports.view', mobilePrimary: true },
  { key: 'branches', path: '/app/branches', labelKey: 'nav.branches', groupKey: 'nav.groups.admin', icon: Store, permission: 'settings.manage' },
  { key: 'pos-stations', path: '/app/pos-stations', labelKey: 'nav.posStations', groupKey: 'nav.groups.admin', icon: Monitor, permission: 'settings.manage' },
  { key: 'shifts', path: '/app/shifts', labelKey: 'nav.shifts', groupKey: 'nav.groups.admin', icon: Clock },
  { key: 'users', path: '/app/users', labelKey: 'nav.users', groupKey: 'nav.groups.admin', icon: Users, permission: 'users.manage' },
  { key: 'audit', path: '/app/audit', labelKey: 'nav.audit', groupKey: 'nav.groups.admin', icon: ShieldCheck, permission: 'audit.view' },
  { key: 'settings', path: '/app/settings', labelKey: 'nav.settings', groupKey: 'nav.groups.admin', icon: Settings, permission: 'settings.manage' },
];

export const PLATFORM_NAV: NavItem[] = [
  { key: 'platform-dashboard', path: '/platform', labelKey: 'nav.platformDashboard', groupKey: 'nav.groups.platform', icon: Activity, mobilePrimary: true },
  { key: 'tenants', path: '/platform/tenants', labelKey: 'nav.tenants', groupKey: 'nav.groups.platform', icon: Building2, mobilePrimary: true },
  { key: 'platform-audit', path: '/platform/audit', labelKey: 'nav.platformAudit', groupKey: 'nav.groups.platform', icon: ClipboardList, mobilePrimary: true },
];
