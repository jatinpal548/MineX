import { cn } from '@/lib/cn';

export function PageHeader({
  kicker,
  title,
  description,
  actions,
  className,
}: {
  kicker?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex animate-fade-up flex-wrap items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        {kicker ? (
          <p className="cg-label flex items-center gap-2 text-accent-600">
            <span aria-hidden className="cg-tricolor h-2 w-5 rounded-[2px]" />
            {kicker}
          </p>
        ) : null}
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-primary sm:text-[1.75rem]">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm text-secondary">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
