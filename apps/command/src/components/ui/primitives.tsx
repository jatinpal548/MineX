import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, Loader2 } from 'lucide-react';

export { clsx as cx };

/* ----------------------------------------------------------------------------------------------
 * Button
 * -------------------------------------------------------------------------------------------- */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-[#2b2f34] disabled:bg-ink-3',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-sunken disabled:text-ink-3',
  ghost: 'text-ink-2 hover:bg-neutral-bg hover:text-ink disabled:text-ink-3',
  danger: 'bg-critical text-white hover:bg-[#962016] disabled:opacity-60',
};

/** Button styling for links (a <button> inside an <a> is invalid HTML). */
export function buttonClass(variant: Variant = 'secondary', size: 'sm' | 'md' = 'md') {
  return clsx(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm font-medium whitespace-nowrap transition-colors duration-100',
    size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-8 px-3 text-[13px]',
    VARIANT[variant],
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm font-medium whitespace-nowrap transition-colors duration-100 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-8 px-3 text-[13px]',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

/* ----------------------------------------------------------------------------------------------
 * Tag: square status marker. Colour is meaning (risk, state), never decoration.
 * -------------------------------------------------------------------------------------------- */

export type Tone = 'critical' | 'high' | 'medium' | 'low' | 'info' | 'neutral' | 'done';
const TONE: Record<Tone, string> = {
  critical: 'bg-critical-bg text-critical',
  high: 'bg-high-bg text-high',
  medium: 'bg-medium-bg text-medium',
  low: 'bg-low-bg text-low',
  info: 'bg-info-bg text-info',
  neutral: 'bg-neutral-bg text-ink-2',
  done: 'bg-low-bg text-low',
};
const DOT: Record<Tone, string> = {
  critical: 'bg-critical',
  high: 'bg-high',
  medium: 'bg-medium',
  low: 'bg-low',
  info: 'bg-info',
  neutral: 'bg-ink-3',
  done: 'bg-low',
};

const TONE_TEXT: Record<Tone, string> = {
  critical: 'text-critical',
  high: 'text-high',
  medium: 'text-medium',
  low: 'text-low',
  info: 'text-info',
  neutral: 'text-ink',
  done: 'text-low',
};

export function Tag({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex h-5 items-center gap-1.5 rounded-xs px-1.5 text-[12px] leading-none font-medium whitespace-nowrap',
        TONE[tone],
        className,
      )}
    >
      <span aria-hidden className={clsx('size-1.5 shrink-0 rounded-[1px]', DOT[tone])} />
      {children}
    </span>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Layout pieces
 * -------------------------------------------------------------------------------------------- */

export function PageHeader({
  title,
  kicker,
  meta,
  actions,
}: {
  title: ReactNode;
  kicker?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-4">
      <div className="min-w-0">
        {kicker && <div className="label-caps mb-1">{kicker}</div>}
        <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.01em] text-ink">{title}</h1>
        {meta && <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({
  title,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={clsx('panel', className)} aria-label={typeof title === 'string' ? title : undefined}>
      {title && (
        <div className="flex min-h-10 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={clsx(bodyClassName ?? 'p-4')}>{children}</div>
    </section>
  );
}

/** Horizontal metric readout: one row of figures separated by rules (not a grid of cards). */
export function MetricStrip({
  items,
}: {
  items: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; href?: ReactNode }[];
}) {
  return (
    <dl className="panel grid grid-cols-2 divide-line sm:grid-cols-3 lg:flex lg:divide-x">
      {items.map((m) => (
        <div key={m.label} className="min-w-0 flex-1 border-b border-line px-4 py-3 last:border-b-0 lg:border-b-0">
          <dt className="label-caps truncate">{m.label}</dt>
          <dd
            className={clsx(
              'tabular mt-1 text-[24px] leading-7 font-semibold tracking-[-0.02em]',
              m.tone ? TONE_TEXT[m.tone] : 'text-ink',
            )}
          >
            {m.value}
          </dd>
          {m.hint && <div className="mt-0.5 truncate text-[12px] text-ink-3">{m.hint}</div>}
        </div>
      ))}
    </dl>
  );
}

export function KeyValue({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-[13px]">
      {items.map((i) => (
        <div key={i.label} className="contents">
          <dt className="text-ink-3">{i.label}</dt>
          <dd className="min-w-0 break-words text-ink">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 px-4 py-8">
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {children && <p className="max-w-prose text-[13px] text-ink-2">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <div role="alert" className="flex items-start gap-3 rounded-sm border border-critical/30 bg-critical-bg px-4 py-3">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-critical" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-critical">Could not load this data</p>
        <p className="mt-0.5 text-[13px] break-words text-ink-2">{message}</p>
      </div>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx('skeleton', className ?? 'h-4 w-full')} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-xs border border-line-strong bg-surface px-1 font-mono text-[11px] text-ink-2">
      {children}
    </kbd>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx('font-mono text-[12px] text-ink-2', className)}>{children}</span>;
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-[12.5px] font-medium text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] text-critical" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12px] text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}
