import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ClipboardCheck, Pickaxe, ShieldCheck, Siren } from 'lucide-react';
import { SignInForm } from '@/components/auth/sign-in-form';
import { MineTwin } from '@/components/three/mine-twin';

export const metadata: Metadata = { title: 'Sign in' };

const PILLARS = [
  { icon: ClipboardCheck, label: 'Statutory inspections', text: 'Field checklists synced from every mine.' },
  { icon: Siren, label: 'Risk escalation', text: 'Critical findings reach the right officer fast.' },
  { icon: ShieldCheck, label: 'Audit-ready compliance', text: 'Evidence and actions on one record.' },
];

export default function LoginPage() {
  return (
    <main className="relative grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
      <div aria-hidden className="cg-tricolor absolute inset-x-0 top-0 z-10 h-[3px]" />

      {/* Brand + 3D panel */}
      <div className="relative hidden flex-col overflow-hidden border-r border-border bg-[#092b20] p-10 lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-md bg-gradient-to-br from-accent-400 to-accent-700 shadow-glow">
            <Pickaxe className="h-5 w-5 text-graphite-950" strokeWidth={2.25} aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block font-display text-lg font-semibold text-primary">
              Mine<span className="text-accent-500">X</span> Command
            </span>
            <span className="block text-[10px] uppercase tracking-[0.16em] text-graphite-400">
              Mine Safety &amp; Statutory Compliance
            </span>
          </span>
        </div>

        <div className="mt-12 max-w-xl animate-fade-up">
          <p className="cg-label text-[#b8d9a4]">Coal mining governance platform</p>
          <h1 className="mt-3 text-4xl font-semibold leading-[1.1] text-white xl:text-5xl">
            Field to boardroom, <span className="cg-glow-text">one governed record.</span>
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-graphite-300">
            Inspections, evidence, AI risk analysis, corrective actions and audit trails across
            every mine, region and subsidiary.
          </p>
        </div>

        <MineTwin className="-mx-10 mt-4 flex-1" height="100%" />

        <ul className="grid grid-cols-3 gap-3">
          {PILLARS.map((p) => (
            <li key={p.label} className="cg-card p-4">
              <p.icon className="h-4 w-4 text-accent-500" strokeWidth={2} aria-hidden />
              <p className="mt-2 text-sm font-semibold text-primary">{p.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-secondary">{p.text}</p>
            </li>
          ))}
        </ul>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center p-6">
        <div className="cg-card w-full max-w-md animate-fade-up p-8">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <span className="grid h-9 w-9 place-items-center rounded-md bg-gradient-to-br from-accent-400 to-accent-700">
              <Pickaxe className="h-4 w-4 text-graphite-950" strokeWidth={2.25} aria-hidden />
            </span>
            <span className="font-display text-lg font-semibold text-white">
              Mine<span className="text-accent-500">X</span> Command
            </span>
          </div>
          <p className="cg-label text-accent-600">Authorised personnel only</p>
          <h2 className="mt-2 text-2xl font-semibold text-primary">Sign in to the command centre</h2>
          <p className="mt-1 text-sm text-secondary">
            Use the official credentials issued for your mine or office.
          </p>
          <div className="mt-6">
            <Suspense fallback={null}>
              <SignInForm />
            </Suspense>
          </div>
          <p className="mt-6 border-t border-white/[0.06] pt-4 text-[11px] leading-relaxed text-graphite-400">
            Access is role-scoped and every action is recorded in the audit trail.
          </p>
        </div>
      </div>
    </main>
  );
}
