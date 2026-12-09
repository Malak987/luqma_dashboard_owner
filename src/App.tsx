import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LoginRoute } from './features/auth/routes/LoginRoute';
import { RequireAuth } from './features/auth/routes/RequireAuth';
import { ProfileProvider } from './features/profile/session/ProfileProvider';
import { StoreProvider } from './features/store/session/StoreProvider';
import { DashboardLayout } from './features/dashboard/DashboardLayout';
import { NotFoundPage } from './features/not-found/NotFoundPage';

const OverviewPage = lazy(() => import('./features/overview/OverviewPage'));
const CategoriesPage = lazy(() => import('./features/categories/CategoriesPage'));
const OrdersPage = lazy(() => import('./features/orders/OrdersPage'));
const CustomersPage = lazy(() => import('./features/customers/CustomersPage'));
const RatingsPage = lazy(() => import('./features/ratings/RatingsPage'));
const CommissionPage = lazy(() => import('./features/commission/CommissionPage'));
const AdvertisementsPage = lazy(() => import('./features/advertisements/ui/AdvertisementsPage'));
const OffersPage = lazy(() => import('./features/offers/ui/OffersPage'));
const TablesPage = lazy(() => import('./features/tables/TablesPage'));
const DeliveryDriversPage = lazy(() => import('./features/deliveryDrivers/DeliveryDriversPage'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<RequireAuth />}>
        <Route
          element={
            <ProfileProvider>
              <StoreProvider>
                <DashboardLayout />
              </StoreProvider>
            </ProfileProvider>
          }
        >
          <Route index element={<OverviewPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="ratings" element={<RatingsPage />} />
          <Route path="commission" element={<CommissionPage />} />
          <Route path="advertisements" element={<AdvertisementsPage />} />
          <Route path="offers" element={<OffersPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="tables" element={<TablesPage />} />
          <Route path="delivery-drivers" element={<DeliveryDriversPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
