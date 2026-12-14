import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Button, Field } from '@/components/ui/primitives';
import { Wordmark } from '@/components/shell/AppShell';

export default function LoginPage() {
  const { status } = useAuth();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_520px]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-shell p-10 text-shell-ink lg:flex">
        <Wordmark />
        <BenchLines />
        <div className="relative max-w-md">
          <p className="text-[26px] leading-8 font-semibold tracking-[-0.015em] text-white">
            Inspections, findings and corrective actions for every mine in your scope.
          </p>
          <p className="mt-3 text-[13.5px] leading-6 text-shell-ink-2">
            Data synced from MineX Field, scoped to your role and mine assignment. Every governance step is recorded in the audit
            trail.
          </p>
        </div>
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 lg:hidden">
            <Wordmark tone="light" />
          </div>
          {status === 'mfa-required' ? <MfaStep /> : <PasswordStep />}
        </div>
      </main>
    </div>
  );
}

/** Opencast bench profile: the product's one illustration, drawn from the mine's own geometry. */
function BenchLines() {
  return (
    <svg aria-hidden viewBox="0 0 600 260" className="absolute inset-x-0 top-1/2 w-full -translate-y-1/2 opacity-[0.55]" preserveAspectRatio="none">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <polyline
          key={i}
          fill="none"
          stroke={i === 3 ? '#f0a92e' : '#3a3e44'}
          strokeWidth={i === 3 ? 1.5 : 1}
          points={`0,${40 + i * 30} ${70 + i * 28},${40 + i * 30} ${92 + i * 28},${62 + i * 30} ${508 - i * 28},${62 + i * 30} ${530 - i * 28},${40 + i * 30} 600,${40 + i * 30}`}
        />
      ))}
    </svg>
  );
}

function PasswordStep() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setError(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message);
    }
    // On success the auth provider moves to signed-in (or mfa-required); the router redirects.
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.01em]">Sign in to MineX Command</h1>
        <p className="mt-1 text-[13px] text-ink-2">Use the credentials issued for your mine or office.</p>
      </div>
      <Field label="Work email" htmlFor="email">
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          className="input h-9"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Password" htmlFor="password">
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          className="input h-9"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      {error && (
        <p role="alert" className="rounded-sm border border-critical/30 bg-critical-bg px-3 py-2 text-[13px] text-critical">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" className="h-9 w-full" loading={busy} disabled={!email || !password}>
        Sign in
      </Button>
      <p className="text-[12px] text-ink-3">Access is role-scoped. Field roles use the MineX Field app.</p>
    </form>
  );
}

function MfaStep() {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { data: factors, error: fErr } = await supabase.auth.mfa.listFactors();
      if (fErr) throw fErr;
      const factor = factors.totp.find((f) => f.status === 'verified');
      if (!factor) throw new Error('No verified authenticator is registered for this account.');
      const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
      if (vErr) throw new Error('That code is not valid. Codes change every 30 seconds.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <ShieldCheck className="mb-3 size-6 text-ink" aria-hidden />
        <h1 className="text-[20px] font-semibold tracking-[-0.01em]">Two-step verification</h1>
        <p className="mt-1 text-[13px] text-ink-2">Enter the 6-digit code from your authenticator app.</p>
      </div>
      <Field label="Authentication code" htmlFor="otp">
        <input
          id="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          autoFocus
          className="input h-10 text-center font-mono text-[18px] tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      {error && (
        <p role="alert" className="rounded-sm border border-critical/30 bg-critical-bg px-3 py-2 text-[13px] text-critical">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" className="h-9 w-full" loading={busy} disabled={code.length !== 6}>
        Verify
      </Button>
      <button type="button" className="link text-[12.5px]" onClick={() => void supabase.auth.signOut()}>
        Use a different account
      </button>
    </form>
  );
}
