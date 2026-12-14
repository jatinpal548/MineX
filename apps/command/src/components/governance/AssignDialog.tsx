import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { dispatchAction, eligibleAssignees, findingCandidates } from '@/data/governance';
import { todayIST } from '@/lib/format';
import { Button, Field } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

/**
 * Assign (or re-assign) the owner of a corrective action. Backed by the legacy RPC
 * dispatch_corrective_action, which creates the action when needed and either assigns directly or,
 * if the chosen person is busy/unavailable, offers the work to available qualified workers.
 */
export function AssignDialog({
  open,
  onOpenChange,
  actionId,
  inspectionId,
  observationId,
  currentAssignee,
  title,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  actionId?: string | null;
  inspectionId?: string | null;
  observationId?: string | null;
  currentAssignee?: string | null;
  title: string;
}) {
  const queryClient = useQueryClient();
  const fromAction = !!actionId;
  const candidates = useQuery({
    ...(fromAction ? eligibleAssignees(actionId!) : findingCandidates(inspectionId ?? '', observationId ?? '')),
    enabled: open && (fromAction || (!!inspectionId && !!observationId)),
  });
  const [assignee, setAssignee] = useState(currentAssignee ?? '');
  const [due, setDue] = useState(todayIST(7));
  const [note, setNote] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      dispatchAction({
        actionId: actionId ?? null,
        assigneeId: assignee,
        dueDate: due,
        note,
        inspectionId: inspectionId ?? undefined,
        observationId: observationId ?? undefined,
      }),
    onSuccess: (r) => {
      toast.success(r.outcome === 'offered' ? `The selected person is unavailable. Offered to ${r.count ?? 0} available workers.` : 'Owner assigned and notified.');
      onOpenChange(false);
    },
    onError: (e) => toast.error(e),
    onSettled: () => {
      for (const key of [['corrective-actions'], ['observations'], ['inspections'], ['dashboard'], ['dispatch'], ['timeline']]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate();
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <Dialog.Content className="fixed top-[14vh] left-1/2 z-50 w-[min(480px,calc(100vw-2rem))] -translate-x-1/2 rounded-md border border-line-strong bg-surface shadow-[0_24px_64px_rgb(22_24_27/0.24)]">
          <form onSubmit={submit}>
            <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0">
                <Dialog.Title className="text-[14px] font-semibold">{currentAssignee ? 'Reassign owner' : 'Assign owner'}</Dialog.Title>
                <Dialog.Description className="mt-0.5 truncate text-[12.5px] text-ink-2">{title}</Dialog.Description>
              </div>
              <Dialog.Close className="p-1 text-ink-2 hover:text-ink" aria-label="Close">
                <X className="size-4" />
              </Dialog.Close>
            </div>
            <div className="space-y-3 px-4 py-4">
              <Field label="Owner" htmlFor="assignee" hint={candidates.data && candidates.data.length === 0 ? 'No eligible people in this mine. Check worker qualifications and availability.' : undefined}>
                <select id="assignee" className="input h-9" value={assignee} onChange={(e) => setAssignee(e.target.value)} required disabled={candidates.isPending}>
                  <option value="">{candidates.isPending ? 'Loading eligible people…' : 'Choose a person'}</option>
                  {candidates.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name || p.email}
                      {p.id === currentAssignee ? ' (current)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Due date" htmlFor="due">
                <input id="due" type="date" className="input h-9" min={todayIST()} value={due} onChange={(e) => setDue(e.target.value)} required />
              </Field>
              <Field label="Instructions" htmlFor="note" hint="Shown to the owner in MineX Field.">
                <textarea id="note" rows={3} maxLength={1000} className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              {candidates.error && <p className="text-[12.5px] text-critical">Could not load eligible people: {(candidates.error as Error).message}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
              <Dialog.Close asChild>
                <Button>Cancel</Button>
              </Dialog.Close>
              <Button type="submit" variant="primary" loading={mutation.isPending} disabled={!assignee || !due}>
                {currentAssignee ? 'Reassign' : 'Assign'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
