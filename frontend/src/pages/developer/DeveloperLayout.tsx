import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import PageHeader from '@/components/PageHeader';
import ErrorState from '@/components/ErrorState';
import { hasPermission, useCurrentUser } from '@/lib/auth';

// Phase 36A: Developer Control Center (Admin only, PHASE36_TODO.md section 7).
// Phase 36E: WhatsApp Messaging moved here from Settings. It keeps its own
// message:manage gate (owner decision 1): a non-Admin who is granted that permission
// sees only the WhatsApp tab; every other tab stays Admin-only (and each route is
// guarded again in App.tsx, and on the server).
const TABS = [
  { to: '/developer', label: 'Overview', end: true, adminOnly: true },
  { to: '/developer/downloads', label: 'Download History', end: false, adminOnly: true },
  { to: '/developer/security', label: 'Security & Login', end: false, adminOnly: true },
  { to: '/developer/activity', label: 'Employee Activity', end: false, adminOnly: true },
  // Phase 36F
  { to: '/developer/active-users', label: 'Active Users', end: false, adminOnly: true },
  { to: '/developer/messaging', label: 'WhatsApp Messaging', end: false, adminOnly: false },
  { to: '/developer/system', label: 'System Information', end: false, adminOnly: true },
  { to: '/developer/database', label: 'Database & Storage', end: false, adminOnly: true },
];

export default function DeveloperLayout() {
  const { data: user } = useCurrentUser();
  const { pathname } = useLocation();
  const isAdmin = user?.role === 'ADMIN';
  const canMessaging = hasPermission(user, 'message:manage');

  if (!isAdmin && !canMessaging) {
    return (
      <div className="p-6">
        <ErrorState message="You don't have access to this page." />
      </div>
    );
  }
  // A non-Admin with message:manage has only the WhatsApp tab.
  if (!isAdmin && pathname.replace(/\/+$/, '') === '/developer') return <Navigate to="/developer/messaging" replace />;
  const tabs = TABS.filter((t) => isAdmin || !t.adminOnly);

  return (
    <div className="space-y-4">
      <div>
        <PageHeader title="Developer" />
        <p className="text-sm text-muted-foreground">
          {isAdmin
            ? 'Admin only. Technical monitoring, downloads, sign-in / security history, employee activity, WhatsApp messaging and system information.'
            : 'WhatsApp messaging.'}
        </p>
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Developer sections">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                '-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              )
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
