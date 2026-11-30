'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';

export function SignInForm() {
  const params = useSearchParams();
  const nextPath = params.get('next') ?? '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(error.message);
        return;
      }
      const destination = new URL(nextPath, window.location.origin);
      const isLocal =
        destination.origin === window.location.origin && destination.protocol === window.location.protocol;
      window.location.replace(isLocal ? destination.href : '/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className="cg-label">Work email</span>
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="cg-input h-11"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="cg-label">Password</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="cg-input h-11"
        />
      </label>

      {error ? (
        <p className="rounded-md border border-critical-500/30 bg-critical-500/10 px-3 py-2 text-sm text-critical-600">{error}</p>
      ) : null}

      <Button type="submit" disabled={loading} className="mt-2">
        Sign in
      </Button>
    </form>
  );
}
