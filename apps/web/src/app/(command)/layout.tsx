import { redirect } from 'next/navigation';
import { getCommandHeader } from '@/lib/data/context';
import { CommandShell } from '@/components/command/command-shell';

// Auth-gated + cookie-dependent: never statically prerender.
export const dynamic = 'force-dynamic';

export default async function CommandLayout({ children }: { children: React.ReactNode }) {
  const context = await getCommandHeader();
  if (!context) redirect('/login');
  if (!context.user.roles.some(({ role, valid_from, valid_to }) =>
    !['WORKER', 'FIELD_INSPECTOR', 'CONTRACTOR'].includes(role)
    && Date.parse(valid_from) <= Date.now()
    && (!valid_to || Date.parse(valid_to) > Date.now()))) {
    return <main className="p-8 text-primary">This account uses MineX Field on Android.</main>;
  }

  return (
    <CommandShell
      context={{
        scopeLabel: context.scopeLabel,
        scopeKicker: context.scopeKicker,
        user: {
          name: context.user.profile?.full_name || context.user.email,
          email: context.user.email,
          roleLabel: context.primaryRoleLabel,
        },
        permissions: context.user.permissions,
      }}
    >
      {children}
    </CommandShell>
  );
}
