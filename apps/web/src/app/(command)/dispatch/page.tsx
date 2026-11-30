import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasPermission } from '@coalguard/config';
import { DispatchQueue } from '@/components/command/governance/dispatch-board';
import { PageHeader } from '@/components/ui/page-header';
import { getSessionUser } from '@/lib/auth';
import type { DispatchBoardRow } from '@/lib/data/dispatch';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Work Dispatch' };

export default async function DispatchPage() {
  const user = await getSessionUser();
  if (!user || !hasPermission(user.roles.map((role) => role.role), 'corrective_action:assign')) notFound();

  const client = await createClient();
  const { data, error } = await client.rpc('list_dispatch_board');

  return (
    <div className="space-y-5">
      <PageHeader kicker="Governance" title="Work Dispatch"
        description="Track work offers and open an action to see who received, accepted or declined it." />
      {error ? <p role="status" className="text-sm text-secondary">Dispatch is unavailable. Apply the dispatch migrations and reload this page.</p>
        : <DispatchQueue initial={(data ?? []) as DispatchBoardRow[]} />}
    </div>
  );
}
