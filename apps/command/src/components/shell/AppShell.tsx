import { useEffect, useState } from 'react';
import { Link, Outlet, useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronsLeft, LogOut, Menu, Search, X } from 'lucide-react';
import { clsx } from 'clsx';
import { signOut, useAuth, useMe } from '@/lib/auth';
import { startRealtime, useRealtimeState } from '@/lib/realtime';
import { initials } from '@/lib/format';
import { unreadCount } from '@/data/queries';
import { Kbd } from '@/components/ui/primitives';
import { CommandPalette } from './CommandPalette';
import { UTILITY_NAV, visibleNav, type NavItem } from './nav';

const COLLAPSE_KEY = 'minex.command.sidebar.collapsed';

export function AppShell() {
  const me = useMe();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (!session) return;
    return startRealtime(queryClient, me.id, session.access_token);
    // Re-subscribe only when the user changes; token refresh is handled by supabase-js.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id, queryClient]);

  useEffect(() => setDrawer(false), [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!me.isActive) {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <p className="label-caps">Account deactivated</p>
        <h1 className="mt-1 text-[20px] font-semibold">This account has been deactivated.</h1>
        <p className="mt-2 text-[13px] text-ink-2">Contact your mine administrator if you need access restored.</p>
        <button type="button" className="link mt-6 text-[13px]" onClick={() => void signOut(me.id)}>
          Sign out
        </button>
      </main>
    );
  }

  if (!me.hasCommandAccess) {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <p className="label-caps">MineX Field account</p>
        <h1 className="mt-1 text-[20px] font-semibold">This account uses MineX Field on Android.</h1>
        <p className="mt-2 text-[13px] text-ink-2">
          Your active roles are field roles. Inspections, findings and assigned work are handled in the MineX Field app.
        </p>
        <button type="button" className="link mt-6 text-[13px]" onClick={() => void signOut(me.id)}>
          Sign out
        </button>
      </main>
    );
  }

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });
  };

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      {drawer && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={() => setDrawer(false)} aria-hidden />}
      <Sidebar collapsed={collapsed} open={drawer} onCollapse={toggleCollapsed} onClose={() => setDrawer(false)} />

      <div className={clsx('flex min-w-0 flex-1 flex-col transition-[padding] duration-150 print:!pl-0', collapsed ? 'lg:pl-[60px]' : 'lg:pl-[232px]')}>
        <TopBar onMenu={() => setDrawer(true)} onSearch={() => setPalette(true)} />
        <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}

function Sidebar({
  collapsed,
  open,
  onCollapse,
  onClose,
}: {
  collapsed: boolean;
  open: boolean;
  onCollapse: () => void;
  onClose: () => void;
}) {
  const me = useMe();
  const groups = visibleNav(me.permissions);
  const live = useRealtimeState();

  return (
    <aside
      aria-label="Primary"
      className={clsx(
        'no-print fixed inset-y-0 left-0 z-40 flex flex-col border-r border-shell-line bg-shell text-shell-ink transition-[width,transform] duration-150',
        collapsed ? 'lg:w-[60px]' : 'lg:w-[232px]',
        'w-[260px]',
        open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      )}
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-shell-line px-4">
        <Link to="/dashboard" className="flex min-w-0 items-center gap-2.5" aria-label="MineX Command home">
          <Wordmark compact={collapsed} />
        </Link>
        <button type="button" className="text-shell-ink-2 hover:text-white lg:hidden" onClick={onClose} aria-label="Close menu">
          <X className="size-4" />
        </button>
      </div>

      {!collapsed && (
        <div className="border-b border-shell-line px-4 py-3">
          <div className="text-[10.5px] font-semibold tracking-[0.1em] text-shell-ink-2 uppercase">{me.scopeKicker}</div>
          <div className="mt-0.5 truncate text-[13px] font-medium text-white" title={me.scopeLabel}>
            {me.scopeLabel}
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto py-2" aria-label="Sections">
        {groups.map((g) => (
          <div key={g.label} className="py-1.5">
            {!collapsed && <div className="px-4 pb-1 text-[10.5px] font-semibold tracking-[0.1em] text-shell-ink-2 uppercase">{g.label}</div>}
            <ul>
              {g.items.map((item) => (
                <li key={item.to}>
                  <NavLink item={item} collapsed={collapsed} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-shell-line py-2">
        {UTILITY_NAV.map((item) => (
          <NavLink key={item.to} item={item} collapsed={collapsed} />
        ))}
        <div className={clsx('mt-1 flex items-center gap-2 px-4 py-2', collapsed && 'justify-center px-0')}>
          <span
            className={clsx('size-1.5 shrink-0 rounded-full', live === 'live' ? 'bg-[#5fb55f]' : live === 'offline' ? 'bg-critical' : 'bg-shell-ink-2')}
            aria-hidden
          />
          {!collapsed && (
            <span className="text-[11.5px] text-shell-ink-2">
              {live === 'live' ? 'Live updates on' : live === 'offline' ? 'Live updates paused' : 'Connecting…'}
            </span>
          )}
          <span className="sr-only">Realtime status: {live}</span>
        </div>
        <button
          type="button"
          onClick={onCollapse}
          className="hidden w-full items-center gap-2 px-4 py-2 text-[12px] text-shell-ink-2 hover:text-white lg:flex"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ChevronsLeft className={clsx('size-4 shrink-0 transition-transform', collapsed && 'rotate-180')} />
          {!collapsed && 'Collapse'}
        </button>
      </div>
    </aside>
  );
}

function NavLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      title={collapsed ? item.label : undefined}
      activeOptions={{ exact: item.to === '/dashboard', includeSearch: false }}
      className={clsx(
        'group relative flex h-8 items-center gap-2.5 px-4 text-[13px] text-shell-ink hover:bg-shell-2 hover:text-white',
        collapsed && 'justify-center px-0',
      )}
      activeProps={{ className: 'bg-shell-2 !text-white font-medium', 'aria-current': 'page' }}
    >
      {({ isActive }) => (
        <>
          {isActive && <span aria-hidden className="absolute inset-y-1 left-0 w-[3px] bg-signal" />}
          <Icon className={clsx('size-4 shrink-0', isActive ? 'text-signal' : 'text-shell-ink-2 group-hover:text-shell-ink')} aria-hidden />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </>
      )}
    </Link>
  );
}

export function Wordmark({ compact = false, tone = 'dark' }: { compact?: boolean; tone?: 'dark' | 'light' }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-6 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="4" fill={tone === 'dark' ? '#26292e' : '#16181b'} />
        <path d="M5 10h22M8 16h16M11 22h10" stroke="#f0a92e" strokeWidth="3" />
      </svg>
      {!compact && (
        <span className={clsx('text-[14px] font-semibold tracking-[-0.01em]', tone === 'dark' ? 'text-white' : 'text-ink')}>
          MineX <span className={tone === 'dark' ? 'font-normal text-shell-ink-2' : 'font-normal text-ink-3'}>Command</span>
        </span>
      )}
    </span>
  );
}

function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const me = useMe();
  const unread = useQuery(unreadCount(me.id));
  return (
    <header className="no-print sticky top-0 z-20 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-paper/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
      <button type="button" className="-ml-1 p-1 text-ink-2 hover:text-ink lg:hidden" onClick={onMenu} aria-label="Open menu">
        <Menu className="size-5" />
      </button>
      <MineSwitcher />
      <button
        type="button"
        onClick={onSearch}
        className="ml-auto flex h-8 w-full max-w-[320px] items-center gap-2 rounded-sm border border-line-strong bg-surface px-2.5 text-[13px] text-ink-3 hover:border-ink-3"
      >
        <Search className="size-3.5" aria-hidden />
        <span className="flex-1 text-left">Search or jump to…</span>
        <span className="hidden gap-1 sm:flex">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <Link to="/notifications" className="relative p-1.5 text-ink-2 hover:text-ink" aria-label={`Notifications${unread.data ? `, ${unread.data} unread` : ''}`}>
        <Bell className="size-[18px]" />
        {!!unread.data && (
          <span className="tabular absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-xs bg-critical px-1 text-[10px] font-semibold text-white">
            {unread.data > 99 ? '99+' : unread.data}
          </span>
        )}
      </Link>
      <UserMenu />
    </header>
  );
}

function MineSwitcher() {
  const me = useMe();
  const search = useSearch({ strict: false }) as { mine?: string };
  const navigate = useNavigate();
  if (me.mines.length <= 1) {
    const only = me.mines[0];
    return only ? (
      <span className="hidden truncate text-[13px] text-ink-2 sm:inline">
        <span className="font-medium text-ink">{only.name}</span> <span className="font-mono text-[11.5px] text-ink-3">{only.code}</span>
      </span>
    ) : null;
  }
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <span className="sr-only">Mine</span>
      <select
        className="input h-8 w-auto max-w-[240px] pr-7 font-medium"
        value={search.mine ?? ''}
        onChange={(e) =>
          void navigate({
            to: '.',
            search: (prev: Record<string, unknown>) => ({ ...prev, mine: e.target.value || undefined, page: undefined }),
          })
        }
      >
        <option value="">All mines in scope ({me.mines.length})</option>
        {me.mines.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {m.code}
          </option>
        ))}
      </select>
    </label>
  );
}

function UserMenu() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex size-8 items-center justify-center rounded-sm bg-ink text-[12px] font-semibold text-white"
        title={me.fullName}
      >
        {initials(me.fullName)}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div role="menu" className="absolute right-0 z-40 mt-1.5 w-64 rounded-sm border border-line-strong bg-surface py-1 shadow-[0_8px_28px_rgb(22_24_27/0.16)]">
            <div className="border-b border-line px-3 py-2.5">
              <div className="truncate text-[13px] font-medium">{me.fullName}</div>
              <div className="truncate text-[12px] text-ink-3">{me.email}</div>
              <div className="mt-1 text-[12px] text-ink-2">{me.primaryRoleLabel}</div>
            </div>
            <Link role="menuitem" to="/profile" className="block px-3 py-2 text-[13px] hover:bg-sunken" onClick={() => setOpen(false)}>
              Profile & security
            </Link>
            <button
              role="menuitem"
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-sunken"
              onClick={() => void signOut(me.id)}
            >
              <LogOut className="size-3.5" aria-hidden /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
