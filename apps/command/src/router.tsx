import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
  retainSearchParams,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import type { AuthStatus } from '@/lib/auth';
import type { Session } from '@supabase/supabase-js';
import { meQuery } from '@/lib/auth';
import { RootLayout } from '@/components/shell/RootLayout';
import { AppShell } from '@/components/shell/AppShell';
import { PagePending, PageError, NotFound } from '@/components/shell/RouteStates';
import * as q from '@/data/queries';
import * as s from '@/lib/search';

export interface RouterContext {
  queryClient: QueryClient;
  auth: { status: AuthStatus; session: Session | null };
}

/* Root: carries the global mine filter (?mine=) across every navigation. */
const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: s.mineSearch,
  search: { middlewares: [retainSearchParams(['mine'])] },
  component: RootLayout,
  notFoundComponent: NotFound,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { next?: string } => ({
    next: typeof search.next === 'string' && search.next.startsWith('/') && !search.next.startsWith('//') ? search.next : undefined,
  }),
  beforeLoad: ({ context, search }) => {
    if (context.auth.status === 'signed-in') throw redirect({ to: search.next ?? '/dashboard' });
  },
  component: lazyRouteComponent(() => import('@/routes/login')),
});

/* Authenticated shell. Identity loads once here; children never re-derive it. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ context, location }) => {
    const { auth, queryClient } = context;
    if (auth.status !== 'signed-in' || !auth.session) {
      throw redirect({ to: '/login', search: { next: location.href } });
    }
    const me = await queryClient.ensureQueryData(meQuery(auth.session.user.id, auth.session.user.email ?? ''));
    return { me };
  },
  component: AppShell,
});

/** Helper: a page under the shell with a data loader that is instant when cached. */
function page<TPath extends string>(path: TPath) {
  return { getParentRoute: () => appRoute, path } as const;
}
const revalidate = { revalidateIfStale: true } as const;

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/dashboard' });
  },
});

const dashboardRoute = createRoute({
  ...page('/dashboard'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.dashboard(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/dashboard')),
});

const inspectionsRoute = createRoute({
  ...page('/inspections'),
  validateSearch: s.inspectionSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.inspections(deps), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/inspections')),
});
const inspectionRoute = createRoute({
  ...page('/inspections/$id'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData({ ...q.inspection(params.id), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/inspection-detail')),
});

const observationsRoute = createRoute({
  ...page('/observations'),
  validateSearch: s.observationSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.observations(deps), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/observations')),
});
const observationRoute = createRoute({
  ...page('/observations/$id'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData({ ...q.observation(params.id), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/observation-detail')),
});

const actionsRoute = createRoute({
  ...page('/corrective-actions'),
  validateSearch: s.actionSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.actions(deps), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/actions')),
});
const actionRoute = createRoute({
  ...page('/corrective-actions/$id'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData({ ...q.action(params.id), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/action-detail')),
});

const urgentRoute = createRoute({
  ...page('/urgent-reports'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'corrective_action:assign'),
  loader: ({ context }) => context.queryClient.ensureQueryData({ ...q.urgentReports(), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/urgent-reports')),
});

const dispatchRoute = createRoute({
  ...page('/dispatch'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'corrective_action:assign'),
  loader: ({ context }) => context.queryClient.ensureQueryData({ ...q.dispatchQueue(), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/dispatch')),
});

const riskMapRoute = createRoute({
  ...page('/risk-map'),
  validateSearch: s.riskMapSearch,
  beforeLoad: ({ context }) => s.requirePermission(context, 'observation:read'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.riskMap(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/risk-map')),
});

const complianceRoute = createRoute({
  ...page('/compliance'),
  validateSearch: s.complianceSearch,
  beforeLoad: ({ context }) => s.requirePermission(context, 'compliance:read'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.compliance(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/compliance')),
});
const complianceDetailRoute = createRoute({
  ...page('/compliance/$id'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'compliance:read'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData({ ...q.complianceRecord(params.id), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/compliance-detail')),
});

const documentsRoute = createRoute({
  ...page('/documents'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'compliance:read'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.documents(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/documents')),
});

const contractorsRoute = createRoute({
  ...page('/contractors'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'contractor:read'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.contractors(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/contractors')),
});
const contractorRoute = createRoute({
  ...page('/contractors/$id'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'contractor:read'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData({ ...q.contractor(params.id), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/contractor-detail')),
});

const attendanceRoute = createRoute({
  ...page('/attendance'),
  validateSearch: s.attendanceSearch,
  beforeLoad: ({ context }) => s.requirePermission(context, 'attendance:read'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.attendance(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/attendance')),
});

const grievancesRoute = createRoute({
  ...page('/grievances'),
  validateSearch: s.grievanceSearch,
  beforeLoad: ({ context }) => s.requirePermission(context, 'grievance:read'),
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.grievances(deps), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/grievances')),
});
const grievanceRoute = createRoute({
  ...page('/grievances/$id'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'grievance:read'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData({ ...q.grievance(params.id), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/grievance-detail')),
});

const operationsRoute = createRoute({
  ...page('/mine-operations'),
  beforeLoad: ({ context }) => s.requirePermission(context, 'equipment:read'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.operations(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/operations')),
});

const reportsRoute = createRoute({
  ...page('/reports'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData({ ...q.reportSummary(deps.mine), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/reports')),
});
const reportPrintRoute = createRoute({
  ...page('/reports/print'),
  loaderDeps: ({ search }) => ({ mine: search.mine }),
  loader: ({ context, deps }) =>
    Promise.all([
      context.queryClient.ensureQueryData({ ...q.reportSummary(deps.mine), ...revalidate }),
      context.queryClient.ensureQueryData({ ...q.compliance(deps.mine), ...revalidate }),
    ]),
  component: lazyRouteComponent(() => import('@/routes/report-print')),
});

const notificationsRoute = createRoute({
  ...page('/notifications'),
  loader: ({ context }) => context.queryClient.ensureQueryData({ ...q.notifications(), ...revalidate }),
  component: lazyRouteComponent(() => import('@/routes/notifications')),
});

const profileRoute = createRoute({
  ...page('/profile'),
  component: lazyRouteComponent(() => import('@/routes/profile')),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  appRoute.addChildren([
    dashboardRoute,
    inspectionsRoute,
    inspectionRoute,
    observationsRoute,
    observationRoute,
    actionsRoute,
    actionRoute,
    urgentRoute,
    dispatchRoute,
    riskMapRoute,
    complianceRoute,
    complianceDetailRoute,
    documentsRoute,
    contractorsRoute,
    contractorRoute,
    attendanceRoute,
    grievancesRoute,
    grievanceRoute,
    operationsRoute,
    reportsRoute,
    reportPrintRoute,
    notificationsRoute,
    profileRoute,
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient, auth: { status: 'loading', session: null } },
    defaultPreload: 'intent',
    // Query owns freshness; the router must not cache loader results separately.
    defaultPreloadStaleTime: 0,
    // Never flash a skeleton for fast transitions; if one shows, keep it long enough to read.
    defaultPendingMs: 300,
    defaultPendingMinMs: 250,
    defaultPendingComponent: PagePending,
    defaultErrorComponent: PageError,
    scrollRestoration: true,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
