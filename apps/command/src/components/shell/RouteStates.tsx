import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useQueryErrorResetBoundary } from '@tanstack/react-query';
import { useEffect } from 'react';
import { buttonClass, ErrorState, Skeleton } from '@/components/ui/primitives';

/** Shown only when a navigation takes longer than 300 ms (cold cache). Mirrors a page's frame. */
export function PagePending() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-4">
      <div className="space-y-2 pb-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-6 w-64" />
      </div>
      <div className="panel h-[76px] p-4">
        <Skeleton className="h-full w-full" />
      </div>
      <div className="panel space-y-3 p-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-5 w-full" />
        ))}
      </div>
    </div>
  );
}

export function PageError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const queryReset = useQueryErrorResetBoundary();
  useEffect(() => queryReset.reset(), [queryReset]);
  return (
    <div className="max-w-2xl">
      <ErrorState
        error={error}
        onRetry={() => {
          reset();
          void router.invalidate();
        }}
      />
    </div>
  );
}

export function NotFound() {
  return (
    <div className="max-w-xl py-10">
      <p className="label-caps">Not available</p>
      <h1 className="mt-1 text-[20px] font-semibold">This page does not exist or is outside your role.</h1>
      <p className="mt-2 text-[13px] text-ink-2">
        Access in MineX follows your role and mine assignment. If you expected to see this, ask your administrator to
        check your role assignment.
      </p>
      <Link to="/dashboard" className={`${buttonClass()} mt-4`}>
        Go to overview
      </Link>
    </div>
  );
}
