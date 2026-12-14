import type { Permission } from '@coalguard/config';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  Bell,
  ClipboardCheck,
  FileText,
  Gauge,
  HardHat,
  Map,
  MessageSquareWarning,
  Radio,
  ScrollText,
  Search,
  ShieldCheck,
  UserRound,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown when the user holds any of these. Empty = everyone in the command centre. */
  anyOf: Permission[];
  keywords?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Same pages and permission gates as the legacy command centre (apps/web/src/components/command/nav.ts). */
export const NAV: NavGroup[] = [
  {
    label: 'Operate',
    items: [
      { to: '/dashboard', label: 'Overview', icon: Gauge, anyOf: [], keywords: 'home dashboard summary' },
      { to: '/inspections', label: 'Inspections', icon: ClipboardCheck, anyOf: ['inspection:read'], keywords: 'checklist audit round' },
      { to: '/observations', label: 'Findings', icon: Search, anyOf: ['observation:read'], keywords: 'observations hazards' },
      { to: '/corrective-actions', label: 'Corrective actions', icon: Wrench, anyOf: ['corrective_action:read'], keywords: 'tasks capa work' },
      { to: '/urgent-reports', label: 'Urgent reports', icon: AlertOctagon, anyOf: ['corrective_action:assign'], keywords: 'incident emergency' },
      { to: '/dispatch', label: 'Work dispatch', icon: Radio, anyOf: ['corrective_action:assign'], keywords: 'offers roster' },
      { to: '/risk-map', label: 'Risk map', icon: Map, anyOf: ['observation:read'], keywords: 'gps location' },
    ],
  },
  {
    label: 'Govern',
    items: [
      { to: '/compliance', label: 'Compliance', icon: ShieldCheck, anyOf: ['compliance:read'], keywords: 'statutory dgms register' },
      { to: '/documents', label: 'Documents', icon: FileText, anyOf: ['compliance:read'], keywords: 'ocr records' },
      { to: '/reports', label: 'Reports', icon: BarChart3, anyOf: [], keywords: 'export csv print' },
    ],
  },
  {
    label: 'People & assets',
    items: [
      { to: '/contractors', label: 'Contractors', icon: HardHat, anyOf: ['contractor:read'], keywords: 'vendors workforce' },
      { to: '/attendance', label: 'Attendance', icon: Users, anyOf: ['attendance:read'], keywords: 'roster shift' },
      { to: '/grievances', label: 'Grievances', icon: MessageSquareWarning, anyOf: ['grievance:read'], keywords: 'complaints' },
      { to: '/mine-operations', label: 'Mine operations', icon: Activity, anyOf: ['equipment:read'], keywords: 'equipment maintenance environment' },
    ],
  },
];

export const UTILITY_NAV: NavItem[] = [
  { to: '/notifications', label: 'Notifications', icon: Bell, anyOf: [] },
  { to: '/profile', label: 'Profile & security', icon: UserRound, anyOf: [], keywords: 'mfa two-factor account' },
];

export const DOCS_ICON = ScrollText;

export function visibleNav(permissions: Permission[]): NavGroup[] {
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.anyOf.length === 0 || i.anyOf.some((p) => permissions.includes(p))),
  })).filter((g) => g.items.length > 0);
}
