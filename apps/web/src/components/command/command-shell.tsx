'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import Form from 'next/form';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Truck,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { RefreshButton } from '@/components/ui/refresh-button';
import { RealtimeBadge } from '@/components/ui/realtime-badge';
import { useRealtime } from '@/lib/realtime/useRealtime';
import { PRIMARY_NAV, UTILITY_NAV, filterNav, isActive } from './nav';

// Tables we want to subscribe to for dashboard/command-center freshness.
const DASHBOARD_TABLES = [
  'inspections',
  'inspection_items',
  'observations',
  'corrective_actions',
  'evidence',
  'notifications',
  'grievances',
] as const;

interface ShellUser {
  name: string;
  email: string;
  roleLabel: string;
}

interface ShellContext {
  scopeLabel: string;
  scopeKicker: string;
  user: ShellUser;
  permissions: string[];
}

function initials(name: string): string {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? 'M') + (parts[1]?.[0] ?? '')).toUpperCase();
}

const COLLAPSE_KEY = 'cg.command.sidebar.collapsed';
const CORE_ROUTES = new Set(['/dashboard', '/inspections', '/observations', '/corrective-actions']);

export function CommandShell({
  context,
  children,
}: {
  context: ShellContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const primaryNav = filterNav(PRIMARY_NAV, context.permissions);
  const utilityNav = filterNav(UTILITY_NAV, context.permissions);

  const realtime = useRealtime({ tables: DASHBOARD_TABLES });
  const prevEventRef = useRef<string | null>(null);
  const refreshTimer = useRef<number | null>(null);

  // A field sync can write several tables. Refresh once for the whole burst.
  useEffect(() => {
    if (!realtime.lastEventAt || realtime.lastEventAt === prevEventRef.current) return;
    prevEventRef.current = realtime.lastEventAt;
    if (refreshTimer.current !== null) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      router.refresh();
    }, 300);
  }, [realtime.lastEventAt, router]);

  useEffect(() => {
    if (realtime.status !== 'live' || realtime.reconnectCount === 0) return;
    router.refresh();
  }, [realtime.status, realtime.reconnectCount, router]);

  useEffect(() => () => {
    if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
  }, []);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  const toggleCollapse = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen">
      {/* mobile drawer backdrop */}
      {drawerOpen ? (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-30 bg-[#08291d]/60 md:hidden"
        />
      ) : null}

      <Sidebar
        collapsed={collapsed}
        drawerOpen={drawerOpen}
        pathname={pathname}
        primaryNav={primaryNav}
        utilityNav={utilityNav}
        onToggleCollapse={toggleCollapse}
        onCloseDrawer={() => setDrawerOpen(false)}
      />

      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200',
          collapsed ? 'md:pl-16' : 'md:pl-[225px]',
        )}
      >
        <header className="sticky top-0 z-20 border-b border-border bg-background">
          <div className="flex h-[68px] items-center gap-3 px-4 sm:px-5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-border text-primary md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" strokeWidth={2} />
            </button>

            <div className="flex min-w-0 items-center gap-3 rounded-md border border-border px-3 py-2">
              <span className="hidden shrink-0 place-items-center text-accent-600 sm:grid">
                <Truck className="h-5 w-5" strokeWidth={2} aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-primary">{context.scopeLabel}</p>
                <p className="sr-only">
                  {context.scopeKicker}
                </p>
              </div>
            </div>

            <div className="ml-auto hidden items-center gap-2 lg:flex">
              <RealtimeBadge status={realtime.status} lastEventAt={realtime.lastEventAt} detail={realtime.detail} />
            </div>

            <Form action="/inspections" className="relative hidden xl:block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
                strokeWidth={1.75}
                aria-hidden
              />
              <input
                name="q"
                aria-label="Search inspections"
                placeholder="Search inspections…"
                className="cg-input h-9 w-44 pl-9"
              />
            </Form>

            <div className="ml-auto flex items-center gap-2 lg:ml-0">
              <RealtimeBadge status={realtime.status} lastEventAt={realtime.lastEventAt} detail={realtime.detail} compact className="lg:hidden" />
              <RefreshButton />
              <Link
                href="/notifications"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface text-primary transition-colors hover:bg-surface-muted"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" strokeWidth={1.75} />
              </Link>
              <div className="hidden items-center gap-3 border-l border-border pl-3 sm:flex">
                <span
                  aria-hidden
                  className="grid h-9 w-9 place-items-center rounded-full bg-[#0b472e] text-xs font-bold text-white"
                >
                  {initials(context.user.name)}
                </span>
                <div className="sr-only">
                  <p className="text-sm font-medium leading-tight text-primary">{context.user.name}</p>
                  <p className="text-[11px] leading-tight text-secondary">{context.user.roleLabel}</p>
                </div>
                <form action="/auth/signout" method="post">
                  <button
                    type="submit"
                    aria-label="Sign out"
                    title="Sign out"
                    className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-secondary transition-colors hover:bg-surface-muted hover:text-primary"
                  >
                    <LogOut className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1800px] flex-1 px-4 py-4 sm:px-5">
          {children}
        </main>
      </div>
    </div>
  );
}

function Sidebar({
  collapsed,
  drawerOpen,
  pathname,
  primaryNav,
  utilityNav,
  onToggleCollapse,
  onCloseDrawer,
}: {
  collapsed: boolean;
  drawerOpen: boolean;
  pathname: string;
  primaryNav: typeof PRIMARY_NAV;
  utilityNav: typeof UTILITY_NAV;
  onToggleCollapse: () => void;
  onCloseDrawer: () => void;
}) {
  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-[#244437] bg-[#092b20] text-[#faf7ee] transition-transform duration-200',
        collapsed ? 'md:w-16' : 'md:w-[225px]',
        'w-[225px]',
        drawerOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
      )}
    >
      <div className="relative flex h-[94px] shrink-0 items-center gap-2 px-5">
        <Link href="/dashboard" aria-label="MineX Command overview" onNavigate={onCloseDrawer}
          className="inline-flex flex-col leading-none text-[#faf7ee]">
          <span className={cn('font-sans font-bold tracking-tight', collapsed ? 'text-xl' : 'text-4xl')}>
            {collapsed ? 'M' : 'Mine'}<span className="text-[#9ad652]">X</span>
          </span>
          {!collapsed ? <span className="mt-1 pl-1 text-[11px] font-semibold uppercase tracking-[0.34em]">Command</span> : null}
        </Link>
        <button
          type="button"
          onClick={onCloseDrawer}
          className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-md text-graphite-400 hover:text-white md:hidden"
          aria-label="Close menu"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      <nav aria-label="Primary" className="relative z-10 flex-1 space-y-1 overflow-y-auto px-2.5 pb-4">
        {primaryNav.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} onNavigate={onCloseDrawer} />
        ))}
      </nav>

      <svg aria-hidden="true" viewBox="0 0 225 210" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-52 w-full text-[#8c9a68]/50">
        {Array.from({ length: 10 }, (_, i) => <path key={i} d={'M -20 '+(18+17*i)+' C 35 '+(9+19*i)+', 59 '+(4+16*i)+', 92 '+(57+17*i)+' S 155 '+(91+15*i)+', 234 '+(134+15*i)} stroke="currentColor" strokeWidth=".75" fill="none" />)}
      </svg>
      <div className="relative z-10 space-y-0.5 border-t border-white/10 bg-[#092b20]/80 px-2 py-3">
        {utilityNav.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} onNavigate={onCloseDrawer} />
        ))}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm text-[#c9d6c3] transition-colors hover:bg-white/10 hover:text-white md:flex"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
          ) : (
            <>
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
              <span>Collapse</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}

function NavLink({
  item,
  pathname,
  collapsed,
  onNavigate,
}: {
  item: (typeof PRIMARY_NAV)[number];
  pathname: string;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  const active = isActive(pathname, item.href);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const shouldPrefetch = pathname !== item.href && (CORE_ROUTES.has(item.href) || hovered || focused);
  return (
    <Link
      href={item.href}
      prefetch={shouldPrefetch}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onNavigate={onNavigate}
      aria-current={pathname === item.href ? 'page' : undefined}
      title={collapsed ? item.label : undefined}
      className={cn(
        'group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all duration-200',
        active
          ? 'bg-[#175737] text-white'
          : 'text-[#f3f3e8] hover:bg-white/10 hover:text-white',
        collapsed && 'md:justify-center md:px-0',
      )}
    >
      <Icon
        className={cn(
          'h-4 w-4 shrink-0 transition-colors',
          active ? 'text-white' : 'text-[#e3eddf]',
        )}
        strokeWidth={1.9}
        aria-hidden
      />
      <span className={cn(collapsed && 'md:hidden')}>{item.label}</span>
    </Link>
  );
}
