import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { acknowledgeUrgent, type UrgentReport } from '@/data/governance';
import { fmtDateTime, fmtRelative } from '@/lib/format';
import { INCIDENT_SEVERITY, meta } from '@/lib/status';
import { Button, EmptyState, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

/** Incident description is stored as "Type: <Label>\n\n<body>" by MineX Field. */
function splitType(description: string | null) {
  const m = description?.match(/^Type:\s*(.+?)\n\n([\s\S]*)$/);
  return m ? { type: m[1]!, body: m[2]! } : { type: null, body: description ?? '' };
}

export default function UrgentReportsPage() {
  const { data } = useQuery(q.urgentReports());
  const open = data?.filter((r) => !r.urgent_acknowledged_at) ?? [];
  const done = data?.filter((r) => r.urgent_acknowledged_at) ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Urgent reports" meta={<span>{open.length} waiting for acknowledgement</span>} />
      <Section title="Waiting for acknowledgement" bodyClassName="p-0">
        {open.length === 0 ? <EmptyState title="Every urgent report has been acknowledged." /> : <ul className="divide-y divide-line">{open.map((r) => <Report key={r.id} r={r} />)}</ul>}
      </Section>
      {done.length > 0 && (
        <Section title="Acknowledged" bodyClassName="p-0">
          <ul className="divide-y divide-line">{done.map((r) => <Report key={r.id} r={r} />)}</ul>
        </Section>
      )}
    </div>
  );
}

function Report({ r }: { r: UrgentReport }) {
  const queryClient = useQueryClient();
  const { type, body } = splitType(r.description);
  const ack = useMutation({
    mutationFn: () => acknowledgeUrgent(r.id),
    onMutate: async () => {
      const key = q.urgentReports().queryKey;
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData(key);
      queryClient.setQueryData(key, (old: UrgentReport[] | undefined) => old?.map((x) => (x.id === r.id ? { ...x, urgent_acknowledged_at: new Date().toISOString() } : x)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(q.urgentReports().queryKey, ctx.prev);
      toast.error(e);
    },
    onSuccess: () => toast.success('Acknowledged. The reporter can see that the control room has it.'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['urgent'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone={meta(INCIDENT_SEVERITY, r.severity).tone}>{meta(INCIDENT_SEVERITY, r.severity).label}</Tag>
        {type && <span className="text-[12px] font-medium text-ink-2">{type}</span>}
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{r.title}</span>
        {r.urgent_acknowledged_at ? (
          <span className="text-[12px] text-ink-3">Acknowledged {fmtRelative(r.urgent_acknowledged_at)}</span>
        ) : (
          <Button variant="primary" size="sm" loading={ack.isPending} onClick={() => ack.mutate()}>
            Acknowledge
          </Button>
        )}
      </div>
      {body && <p className="mt-1.5 max-w-prose text-[13px] whitespace-pre-wrap text-ink-2">{body}</p>}
      <div className="mt-1.5 flex flex-wrap gap-x-4 text-[12px] text-ink-3">
        <span className="tabular">{fmtDateTime(r.reported_at)}</span>
        <span>{r.reporter?.full_name ?? 'Field user'}</span>
        <span>{r.mine?.name}</span>
        <span>{r.evidence[0]?.count ?? 0} evidence</span>
        {r.gps_latitude != null && r.gps_longitude != null && (
          <span className="font-mono">
            {r.gps_latitude.toFixed(5)}, {r.gps_longitude.toFixed(5)}
          </span>
        )}
      </div>
    </li>
  );
}
