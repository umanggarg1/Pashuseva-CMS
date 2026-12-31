import { lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route, Outlet, Navigate, useLocation } from 'react-router-dom';
import Home from './pages/Home';
import Login from './pages/Login';
import Signup from './pages/Signup';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Employees from './pages/Employees';
import Reports from './pages/Reports';
import ChangePassword from './pages/ChangePassword';
import Customers from './pages/Customers';
import CustomerDetail from './pages/CustomerDetail';
import Products from './pages/Products';
import ProductDetail from './pages/ProductDetail';
import Categories from './pages/Categories';
import Orders from './pages/Orders';
import CreateOrder from './pages/CreateOrder';
import OrderDetail from './pages/OrderDetail';
import Trash from './pages/Trash';
import TrashDetail from './pages/TrashDetail';
import StaticInfoPage from './pages/StaticInfoPage';
import PrivacyPolicy from './pages/PrivacyPolicy';
import Sidebar from './components/Sidebar';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import PageContainer from './components/PageContainer';
import RequireAuth from './components/RequireAuth';
import RequireRole from './components/RequireRole';
import RequirePermission from './components/RequirePermission';
import GlobalSearch from './components/GlobalSearch';
import { Skeleton } from './components/ui/skeleton';

// Phase 36A: the Admin-only Developer pages are lazy-loaded, so their code is
// not part of the bundle every staff member downloads.
const DeveloperLayout = lazy(() => import('./pages/developer/DeveloperLayout'));
const DeveloperOverview = lazy(() => import('./pages/developer/DeveloperOverview'));
const DownloadHistory = lazy(() => import('./pages/developer/DownloadHistory'));
const SecurityHistory = lazy(() => import('./pages/developer/SecurityHistory'));
const EmployeeActivity = lazy(() => import('./pages/developer/EmployeeActivity'));
// Phase 36E: the WhatsApp Messaging page moved into Developer (also lazy now).
const MessagingSettings = lazy(() => import('./pages/MessagingSettings'));
const SystemInformation = lazy(() => import('./pages/developer/SystemInformation'));
const DatabaseStorage = lazy(() => import('./pages/developer/DatabaseStorage'));
// Phase 36F
const ActiveUsers = lazy(() => import('./pages/developer/ActiveUsers'));

// Phase 36E: the old Settings → WhatsApp Messaging address, kept for bookmarks.
function OldMessagingRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`/developer/messaging${search}${hash}`} replace />;
}

function AppShell() {
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="min-h-screen flex bg-background">
      <Sidebar />
      {/* min-w-0 is load-bearing: a flex item's default min-width is `auto`, so without
          this, any unbreakable-width content anywhere on any page (a long order number,
          a wide table, a crammed filter row) stops this column from shrinking and pushes
          the whole app wider than the viewport instead of wrapping/scrolling internally. */}
      <div className="min-w-0 flex-1">
        <Navbar onOpenSearch={() => setSearchOpen(true)} />
        <PageContainer>
          <Outlet />
        </PageContainer>
        <Footer />
      </div>
      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/about" element={<StaticInfoPage title="About Us" />} />
      <Route path="/contact" element={<StaticInfoPage title="Contact Us" />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route path="/terms-conditions" element={<StaticInfoPage title="Terms & Conditions" />} />

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<Home />} />
          <Route path="/change-password" element={<ChangePassword />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/products" element={<Products />} />
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/new" element={<CreateOrder />} />
          <Route path="/orders/:orderNumber" element={<OrderDetail />} />
          <Route element={<RequireRole roles={['ADMIN', 'MANAGER']} />}>
            <Route path="/employees" element={<Employees />} />
            <Route path="/categories" element={<Categories />} />
          </Route>
          <Route element={<RequirePermission permission="report:view" />}>
            <Route path="/reports" element={<Reports />} />
          </Route>
          {/* Phase 32 D6 WhatsApp Messaging moved to Developer in Phase 36E; old address redirects. */}
          <Route path="/settings/messaging" element={<OldMessagingRedirect />} />
          {/* Trash is Admin-only, no exceptions (Phase 3 addendum). */}
          <Route element={<RequireRole roles={['ADMIN']} />}>
            <Route path="/trash" element={<Trash />} />
            <Route path="/trash/:type/:id" element={<TrashDetail />} />
          </Route>
          {/* Phase 36A: Developer Control Center, Admin only (PHASE36_TODO.md). Phase 36E:
              the WhatsApp Messaging tab keeps its message:manage gate (Admin by default);
              every other tab stays Admin-only. DeveloperLayout hides what you can't open. */}
          <Route
            path="/developer"
            element={
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <DeveloperLayout />
              </Suspense>
            }
          >
            <Route element={<RequireRole roles={['ADMIN']} />}>
              <Route index element={<DeveloperOverview />} />
              <Route path="downloads" element={<DownloadHistory />} />
              <Route path="security" element={<SecurityHistory />} />
              <Route path="activity" element={<EmployeeActivity />} />
              <Route path="active-users" element={<ActiveUsers />} />
              <Route path="system" element={<SystemInformation />} />
              <Route path="database" element={<DatabaseStorage />} />
            </Route>
            <Route element={<RequirePermission permission="message:manage" />}>
              <Route path="messaging" element={<MessagingSettings />} />
            </Route>
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}
