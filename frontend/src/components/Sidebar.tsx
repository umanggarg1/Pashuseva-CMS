import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LayoutDashboard, Users, ShoppingCart, Package, UserCog, BarChart3, Trash2, Code2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useCurrentUser, hasPermission, type Role } from '@/lib/auth';
import { apiFetch } from '@/lib/api';

const navItems: {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles?: Role[];
  permission?: string;
}[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/orders', label: 'Orders', icon: ShoppingCart },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/employees', label: 'Employees', icon: UserCog, roles: ['ADMIN', 'MANAGER'] },
  // Reports became a real permission (report:view) in the Phase 15 addendum, not a
  // blanket Admin/Manager role gate — a Manager only sees this once granted.
  { to: '/reports', label: 'Reports', icon: BarChart3, permission: 'report:view' },
];

export function NavLinks({
  className,
  onNavigate,
}: {
  className?: string;
  onNavigate?: () => void;
}) {
  const { data: user } = useCurrentUser();
  const isAdmin = user?.role === 'ADMIN';

  // Trash is Admin-only, no exceptions (Phase 3 addendum) — the badge count gives a
  // passive, ambient nudge to notice an accidental delete before its recovery
  // window runs out, without the Admin having to think to check.
  const trashCountQuery = useQuery({
    queryKey: ['trash', 'count'],
    queryFn: () => apiFetch<{ total: number }>('/trash'),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  // The sidebar only shows modules the current user can access — this is UX only,
  // the backend independently enforces every rule (phases.md Phase 3 §30-31).
  const visibleItems = navItems.filter((item) => {
    if (item.permission) return hasPermission(user, item.permission);
    if (item.roles) return !!user?.role && item.roles.includes(user.role);
    return true;
  });

  // Phase 32 D6 / 36E: WhatsApp Messaging (Developer tab), only for message:manage.
  const canManageMessaging = hasPermission(user, 'message:manage');

  return (
    <nav className={cn('flex flex-col gap-1', className)}>
      {visibleItems.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          onClick={onNavigate}
          className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <Icon className="h-4 w-4" />
          {label}
        </Link>
      ))}
      {isAdmin && (
        <>
          <div className="my-1 border-t" />
          <Link
            to="/trash"
            onClick={onNavigate}
            className="flex items-center justify-between gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <span className="flex items-center gap-3">
              <Trash2 className="h-4 w-4" />
              Trash
            </span>
            {!!trashCountQuery.data?.total && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
                {trashCountQuery.data.total}
              </span>
            )}
          </Link>
          {/* Phase 36A: Developer Control Center, Admin only. Trash stays its own item above. */}
          <Link
            to="/developer"
            onClick={onNavigate}
            className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <Code2 className="h-4 w-4" />
            Developer
          </Link>
        </>
      )}
      {/* Phase 36E: WhatsApp Messaging moved into Developer (the old Settings group is
          gone; it had only that item). Admins reach it through Developer above; a
          non-Admin granted message:manage gets a Developer item with only that tab. */}
      {!isAdmin && canManageMessaging && (
        <>
          <div className="my-1 border-t" />
          <Link
            to="/developer/messaging"
            onClick={onNavigate}
            className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <Code2 className="h-4 w-4" />
            Developer
          </Link>
        </>
      )}
    </nav>
  );
}

export default function Sidebar() {
  return (
    // Phase 28: pinned on desktop while the page scrolls — sticky + exactly one screen
    // tall (self-start so the flex row doesn't stretch it to the page's full height,
    // which would defeat sticky), with its own scroll if the menu ever outgrows it.
    <aside className="print-hide hidden w-64 shrink-0 border-r bg-card p-4 md:sticky md:top-0 md:block md:h-screen md:self-start md:overflow-y-auto">
      <NavLinks />
    </aside>
  );
}
