import { NavLink, Outlet } from 'react-router-dom';
import { cn } from '@/lib/utils';
import PageHeader from '@/components/PageHeader';

// Phase 36A: Developer Control Center (Admin only, PHASE36_TODO.md section 7).
// Only the pages that are built are listed; later steps (36B–36E) add more.
const TABS = [
  { to: '/developer', label: 'Overview', end: true },
  { to: '/developer/downloads', label: 'Download History', end: false },
  { to: '/developer/security', label: 'Security & Login', end: false },
  { to: '/developer/activity', label: 'Employee Activity', end: false },
];

export default function DeveloperLayout() {
  return (
    <div className="space-y-4">
      <div>
        <PageHeader title="Developer" />
        <p className="text-sm text-muted-foreground">Admin only. Technical monitoring, downloads, sign-in / security history and employee activity.</p>
      </div>
      <nav className="flex gap-1 border-b" aria-label="Developer sections">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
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
