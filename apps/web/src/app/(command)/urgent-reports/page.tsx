import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

async function acknowledge(form: FormData) {
  'use server';
  const id = form.get('id');
  if (typeof id !== 'string') return;
  const client = await createClient();
  const { error } = await client.rpc('acknowledge_urgent_report', { p_id: id });
  if (error) throw new Error('Could not acknowledge this report.');
  revalidatePath('/urgent-reports');
}

export default async function UrgentReportsPage() {
  const user = await getSessionUser();
  if (!user?.permissions.includes('corrective_action:assign')) notFound();
  const client = await createClient();
  const { data, error } = await client.from('incidents')
    .select('id,title,description,reported_at,urgent_acknowledged_at').eq('urgent', true)
    .order('reported_at', { ascending: false }).limit(100);
  return <section className="space-y-4">
    <h1 className="text-2xl font-semibold">Urgent reports</h1>
    {error ? <p role="alert">Could not load urgent reports.</p> : !data?.length ? <p>No urgent reports.</p> :
      data.map((item) => <article key={item.id} className="space-y-2 rounded-lg border border-border bg-surface p-4">
        <h2 className="font-semibold">{item.title}</h2>
        <p className="whitespace-pre-wrap text-sm">{item.description}</p>
        {item.urgent_acknowledged_at ? <p className="text-sm">Acknowledged</p> : <form action={acknowledge}>
          <input type="hidden" name="id" value={item.id} />
          <button className="rounded border px-3 py-2" type="submit">Acknowledge report</button>
        </form>}
      </article>)}
  </section>;
}
