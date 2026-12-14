import { useState, type FormEvent } from 'react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getRoleDefinition } from '@coalguard/config';
import { supabase } from '@/lib/supabase';
import { isRoleActive, useMe, type ScopedRole } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtNumber, titleCase } from '@/lib/format';
import { Button, ErrorState, Field, KeyValue, Mono, PageHeader, Section, Skeleton, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

/* Roles ------------------------------------------------------------------------------------------ */

function scopeOf(r: ScopedRole): string {
  switch (r.scope_level) {
    case 'corporate':
      return 'All operations';
    case 'subsidiary':
      return r.subsidiary?.name ?? 'Subsidiary';
    case 'region':
      return r.region?.name ?? 'Region';
    case 'mine':
      return r.mine ? `${r.mine.name} (${r.mine.code})` : 'Mine';
    case 'department':
      return [r.department?.name ?? 'Department', r.mine?.name].filter(Boolean).join(', ');
  }
}

function roleState(r: ScopedRole): { label: string; tone: 'done' | 'neutral' | 'medium' } {
  if (isRoleActive(r)) return { label: 'Active', tone: 'done' };
  if (Date.parse(r.valid_from) > Date.now()) return { label: 'Not yet active', tone: 'medium' };
  return { label: 'Expired', tone: 'neutral' };
}

/* Two-step verification (Supabase native TOTP) --------------------------------------------------- */

interface TotpFactor {
  id: string;
  friendly_name?: string;
  status: string;
  created_at: string;
}

const mfaFactors = (userId: string) =>
  queryOptions({
    queryKey: ['profile', 'mfa', userId],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data.all.filter((f) => f.factor_type === 'totp') as TotpFactor[];
    },
    staleTime: 0,
  });

interface Enrollment {
  factorId: string;
  qr: string;
  secret: string;
}

function TwoStep({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const factors = useQuery(mfaFactors(userId));
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['profile', 'mfa', userId] });

  const verified = factors.data?.filter((f) => f.status === 'verified') ?? [];

  const start = useMutation({
    mutationFn: async () => {
      // An abandoned enrollment leaves an unverified factor behind; clear it so a fresh one can start.
      for (const f of factors.data ?? []) {
        if (f.status !== 'verified') {
          const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
          if (error) throw error;
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `MineX Command ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      });
      if (error) throw error;
      return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
    },
    onSuccess: (e) => {
      setEnrollment(e);
      setCode('');
      setCodeError(null);
    },
    onError: (e) => toast.error(e),
    onSettled: refresh,
  });

  const verify = useMutation({
    mutationFn: async (args: { factorId: string; code: string }) => {
      const { error } = await supabase.auth.mfa.challengeAndVerify(args);
      if (error) throw error;
    },
    onSuccess: () => {
      setEnrollment(null);
      setCode('');
      toast.success('Two-step verification is on. You will be asked for a code at each sign-in.');
    },
    onError: (e) => setCodeError(e instanceof Error ? e.message : 'The code was not accepted.'),
    onSettled: refresh,
  });

  const cancel = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
    },
    onSuccess: () => setEnrollment(null),
    onError: (e) => toast.error(e),
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      // The session still claims AAL2 until it is refreshed.
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) throw refreshError;
    },
    onSuccess: () => {
      setConfirmRemove(null);
      toast.success('Authenticator removed.');
    },
    onError: (e) => toast.error(e),
    onSettled: refresh,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!enrollment) return;
    const clean = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setCodeError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setCodeError(null);
    verify.mutate({ factorId: enrollment.factorId, code: clean });
  };

  if (factors.error) return <ErrorState error={factors.error} onRetry={() => void factors.refetch()} />;
  if (factors.isPending)
    return (
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-8 w-40" />
      </div>
    );

  if (enrollment)
    return (
      <div className="grid gap-6 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="w-fit border border-line bg-white p-2">
          <img src={enrollment.qr} alt="QR code to add MineX Command to an authenticator app" width={176} height={176} className="block size-44" />
        </div>
        <form onSubmit={submit} className="max-w-sm space-y-4" noValidate>
          <ol className="list-decimal space-y-1 pl-4 text-[13px] text-ink-2">
            <li>Scan the QR code with an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password).</li>
            <li>Enter the 6-digit code it shows.</li>
          </ol>
          <div className="text-[12.5px] text-ink-2">
            Cannot scan? Enter this key manually:
            <div className="mt-1">
              <Mono className="break-all select-all text-ink">{enrollment.secret.replace(/(.{4})/g, '$1 ').trim()}</Mono>
            </div>
          </div>
          <Field label="Verification code" htmlFor="totp-code" error={codeError}>
            <input
              id="totp-code"
              className="input w-40 font-mono tracking-[0.2em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={codeError ? true : undefined}
              autoFocus
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={verify.isPending}>
              Turn on
            </Button>
            <Button onClick={() => cancel.mutate(enrollment.factorId)} loading={cancel.isPending} disabled={verify.isPending}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    );

  if (verified.length === 0)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink-2">
          <Tag tone="high">Off</Tag> <span className="ml-1.5">Sign-in needs only your password.</span>
        </p>
        <Button variant="primary" onClick={() => start.mutate()} loading={start.isPending}>
          Set up authenticator app
        </Button>
      </div>
    );

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-2">
        <Tag tone="done">On</Tag> <span className="ml-1.5">Each sign-in asks for a code from your authenticator app.</span>
      </p>
      <ul className="divide-y divide-line border-y border-line">
        {verified.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-ink">{f.friendly_name || 'Authenticator app'}</div>
              <div className="text-[12px] text-ink-3">Added {fmtDateTime(f.created_at)}</div>
            </div>
            {confirmRemove === f.id ? (
              <div className="flex items-center gap-2" role="group" aria-label="Confirm removal">
                <span className="text-[12.5px] text-ink-2">Remove this authenticator?</span>
                <Button size="sm" variant="danger" onClick={() => remove.mutate(f.id)} loading={remove.isPending}>
                  Remove
                </Button>
                <Button size="sm" onClick={() => setConfirmRemove(null)} disabled={remove.isPending}>
                  Keep
                </Button>
              </div>
            ) : (
              <Button size="sm" onClick={() => setConfirmRemove(f.id)}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* Page ------------------------------------------------------------------------------------------- */

export default function ProfilePage() {
  const me = useMe();

  const groups = new Map<string, string[]>();
  for (const p of me.permissions) {
    const [area, action] = p.split(':') as [string, string];
    groups.set(area, [...(groups.get(area) ?? []), action]);
  }
  const permissionGroups = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));

  const roles = [...me.roles].sort((a, b) => Number(isRoleActive(b)) - Number(isRoleActive(a)) || Number(b.is_primary) - Number(a.is_primary));

  return (
    <>
      <PageHeader title="Profile" meta={<span>{me.email}</span>} />
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Section title="Identity">
            <KeyValue
              items={[
                { label: 'Name', value: me.fullName },
                { label: 'Email', value: me.email },
                { label: 'Employee code', value: me.employeeCode ? <Mono>{me.employeeCode}</Mono> : '—' },
                { label: 'Primary role', value: me.primaryRoleLabel },
                { label: 'Scope', value: `${me.scopeLabel} (${me.scopeKicker})` },
                { label: 'Mines in scope', value: me.canSeeAllMines ? `All (${fmtNumber(me.mines.length)})` : fmtNumber(me.mines.length) },
                { label: 'Account', value: me.isActive ? <Tag tone="done">Active</Tag> : <Tag tone="critical">Inactive</Tag> },
              ]}
            />
          </Section>

          <Section title="Role assignments" bodyClassName="p-0">
            {roles.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-ink-2">No roles are assigned. Ask your administrator for a role assignment.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <caption className="sr-only">Role assignments</caption>
                  <thead>
                    <tr className="border-b border-line bg-sunken text-left text-[11.5px] text-ink-3">
                      <th scope="col" className="h-8 pr-3 pl-4 font-semibold">Role</th>
                      <th scope="col" className="h-8 px-3 font-semibold">Scope</th>
                      <th scope="col" className="hidden h-8 px-3 font-semibold md:table-cell">Valid</th>
                      <th scope="col" className="h-8 pr-4 pl-3 font-semibold">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map((r) => {
                      const def = getRoleDefinition(r.role);
                      const state = roleState(r);
                      const active = state.label === 'Active';
                      return (
                        <tr key={r.id} className="border-b border-line last:border-0">
                          <td className="py-2 pr-3 pl-4 align-top">
                            <div className={active ? 'font-medium text-ink' : 'font-medium text-ink-3'}>
                              {def.label}
                              {r.is_primary && <span className="ml-1.5 text-[12px] font-normal text-ink-3">primary</span>}
                            </div>
                            <div className="mt-0.5 max-w-[48ch] text-[12px] text-ink-3">{def.description}</div>
                          </td>
                          <td className="px-3 py-2 align-top">
                            <div className={active ? 'text-ink-2' : 'text-ink-3'}>{scopeOf(r)}</div>
                            <div className="text-[12px] text-ink-3">{titleCase(r.scope_level)}</div>
                          </td>
                          <td className="tabular hidden px-3 py-2 align-top whitespace-nowrap text-ink-2 md:table-cell">
                            {fmtDate(r.valid_from)} – {r.valid_to ? fmtDate(r.valid_to) : 'no end'}
                          </td>
                          <td className="py-2 pr-4 pl-3 align-top">
                            <Tag tone={state.tone}>{state.label}</Tag>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>

        <Section title="Two-step verification">
          <TwoStep userId={me.id} />
        </Section>

        <Section title="Effective permissions" bodyClassName="p-0">
          {permissionGroups.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-ink-2">No active role grants permissions.</p>
          ) : (
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Permissions granted by active roles, by area</caption>
              <tbody>
                {permissionGroups.map(([area, actions]) => (
                  <tr key={area} className="border-b border-line last:border-0">
                    <th scope="row" className="w-48 py-2 pr-3 pl-4 text-left align-top font-medium text-ink">
                      {titleCase(area)}
                    </th>
                    <td className="py-2 pr-4 pl-3">
                      <span className="font-mono text-[12px] text-ink-2">{actions.map((a) => a.replace(/_/g, ' ')).join(', ')}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </>
  );
}
