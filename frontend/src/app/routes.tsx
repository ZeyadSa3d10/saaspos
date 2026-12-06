import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireGuard, RequirePlatformAuth, RequireTenantAuth, useAuth } from '@/auth/AuthContext';
import { AuditPage } from '@/features/audit/AuditPage';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { PlatformLoginPage } from '@/features/auth/PlatformLoginPage';
import { ForbiddenPage, NotFoundPage, SubscriptionExpiredPage } from '@/features/auth/StatusPages';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { CaptainPage } from '@/features/captain/CaptainPage';
import { CouponsPage } from '@/features/coupons/CouponsPage';
import { CustomersPage } from '@/features/customers/CustomersPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { DeliveryPage } from '@/features/delivery/DeliveryPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { StockVouchersPage } from '@/features/inventory/StockVouchersPage';
import { KitchenPage } from '@/features/kitchen/KitchenPage';
import { MaintenanceCentralPage } from '@/features/maintenance/MaintenanceCentralPage';
import { MenuPage } from '@/features/menu/MenuPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { PlatformAuditPage } from '@/features/platform/PlatformAuditPage';
import { PlatformDashboardPage } from '@/features/platform/PlatformDashboardPage';
import { TenantDetailPage } from '@/features/platform/TenantDetailPage';
import { TenantsPage } from '@/features/platform/TenantsPage';
import { PosPage } from '@/features/pos/PosPage';
import { PosStationsPage } from '@/features/posStations/PosStationsPage';
import { OnlineStorePage } from '@/features/public/OnlineStorePage';
import { QrMenuPage } from '@/features/public/QrMenuPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { ReservationsPage } from '@/features/reservations/ReservationsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { ShiftsPage } from '@/features/shifts/ShiftsPage';
import { SuppliersPage } from '@/features/suppliers/SuppliersPage';
import { TablesPage } from '@/features/tables/TablesPage';
import { UsersPage } from '@/features/users/UsersPage';
import { UiKitPage } from '@/ui/UiKitPage';
import { AppLayout } from './AppLayout';

function TenantHomeRoute() {
  const { tenantUser } = useAuth();
  if (tenantUser?.role === 'Cashier') return <Navigate to="/app/pos" replace />;
  if (tenantUser?.role === 'Kitchen') return <Navigate to="/app/kitchen" replace />;
  if (tenantUser?.role === 'Captain') return <Navigate to="/app/captain" replace />;
  return <DashboardPage />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/platform/login" element={<PlatformLoginPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/subscription-expired" element={<SubscriptionExpiredPage />} />
      <Route path="/403" element={<ForbiddenPage />} />
      <Route path="/ui-kit" element={<UiKitPage />} />

      {/* Public customer ordering routes */}
      <Route path="/m/:companyCode/:tableCode" element={<QrMenuPage />} />
      <Route path="/r/:companyCode" element={<OnlineStorePage />} />
      <Route path="/r/:companyCode/track/:trackingCode" element={<OnlineStorePage />} />

      {/* Platform Super Admin */}
      <Route
        path="/platform"
        element={
          <RequirePlatformAuth>
            <AppLayout realmMode="platform">
              <PlatformDashboardPage />
            </AppLayout>
          </RequirePlatformAuth>
        }
      />
      <Route
        path="/platform/tenants"
        element={
          <RequirePlatformAuth>
            <AppLayout realmMode="platform">
              <TenantsPage />
            </AppLayout>
          </RequirePlatformAuth>
        }
      />
      <Route
        path="/platform/tenants/:id"
        element={
          <RequirePlatformAuth>
            <AppLayout realmMode="platform">
              <TenantDetailPage />
            </AppLayout>
          </RequirePlatformAuth>
        }
      />
      <Route
        path="/platform/audit"
        element={
          <RequirePlatformAuth>
            <AppLayout realmMode="platform">
              <PlatformAuditPage />
            </AppLayout>
          </RequirePlatformAuth>
        }
      />

      {/* Tenant App */}
      <Route
        path="/app"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <TenantHomeRoute />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/pos"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="orders.create" roles={['Cashier']}>
              <AppLayout realmMode="tenant" wide>
                <PosPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/orders"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <OrdersPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/kitchen"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant" wide>
              <KitchenPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/captain"
        element={
          <RequireTenantAuth>
            <RequireGuard feature="captain">
              <AppLayout realmMode="tenant">
                <CaptainPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/tables"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <TablesPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/menu"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <MenuPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/inventory"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <InventoryPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/vouchers"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <StockVouchersPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/suppliers"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="stock.adjust">
              <AppLayout realmMode="tenant">
                <SuppliersPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/coupons"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="menu.manage">
              <AppLayout realmMode="tenant">
                <CouponsPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/maintenance"
        element={
          <RequireTenantAuth>
            <RequireGuard requiresCentral>
              <AppLayout realmMode="tenant">
                <MaintenanceCentralPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/branches"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="settings.manage">
              <AppLayout realmMode="tenant">
                <BranchesPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/pos-stations"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="settings.manage">
              <AppLayout realmMode="tenant">
                <PosStationsPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/customers"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <CustomersPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/delivery"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <DeliveryPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/reservations"
        element={
          <RequireTenantAuth>
            <RequireGuard feature="reservations">
              <AppLayout realmMode="tenant">
                <ReservationsPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/reports"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="reports.view">
              <AppLayout realmMode="tenant">
                <ReportsPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/shifts"
        element={
          <RequireTenantAuth>
            <AppLayout realmMode="tenant">
              <ShiftsPage />
            </AppLayout>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/users"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="users.manage">
              <AppLayout realmMode="tenant">
                <UsersPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/audit"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="audit.view">
              <AppLayout realmMode="tenant">
                <AuditPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />
      <Route
        path="/app/settings"
        element={
          <RequireTenantAuth>
            <RequireGuard permission="settings.manage">
              <AppLayout realmMode="tenant">
                <SettingsPage />
              </AppLayout>
            </RequireGuard>
          </RequireTenantAuth>
        }
      />

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
