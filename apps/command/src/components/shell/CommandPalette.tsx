import { useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Dialog } from 'radix-ui';
import { ArrowRight, ClipboardCheck, Search, Wrench } from 'lucide-react';
import { clsx } from 'clsx';
import { useMe } from '@/lib/auth';
import { globalSearch } from '@/data/queries';
import { Tag } from '@/components/ui/primitives';
import { meta, RISK, CA_STATUS, INSPECTION_STATUS } from '@/lib/status';
import { UTILITY_NAV, visibleNav } from './nav';

interface Item {
  key: string;
  group: string;
  label: string;
  hint?: ReactNode;
  icon: ComponentType<{ className?: string }>;
  go: () => void;
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const me = useMe();
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const deferred = useDeferredValue(term.trim());
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setTerm('');
      setActive(0);
    }
  }, [open]);

  const results = useQuery({ ...globalSearch(deferred), enabled: open && deferred.length >= 2 });

  const items = useMemo<Item[]>(() => {
    const close = () => onOpenChange(false);
    const t = deferred.toLowerCase();
    const pages = [...visibleNav(me.permissions).flatMap((g) => g.items), ...UTILITY_NAV]
      .filter((p) => !t || p.label.toLowerCase().includes(t) || p.keywords?.includes(t))
      .map<Item>((p) => ({
        key: `page:${p.to}`,
        group: 'Go to',
        label: p.label,
        icon: p.icon,
        go: () => {
          close();
          void navigate({ to: p.to });
        },
      }));
    const r = results.data;
    const found: Item[] = [];
    if (r && t.length >= 2) {
      for (const i of r.inspections)
        found.push({
          key: `i:${i.id}`,
          group: 'Inspections',
          label: i.title,
          hint: <Tag tone={meta(INSPECTION_STATUS, i.status).tone}>{meta(INSPECTION_STATUS, i.status).label}</Tag>,
          icon: ClipboardCheck,
          go: () => {
            close();
            void navigate({ to: '/inspections/$id', params: { id: i.id } });
          },
        });
      for (const o of r.observations)
        found.push({
          key: `o:${o.id}`,
          group: 'Findings',
          label: o.title,
          hint: o.risk ? <Tag tone={meta(RISK, o.risk).tone}>{meta(RISK, o.risk).label}</Tag> : undefined,
          icon: Search,
          go: () => {
            close();
            void navigate({ to: '/observations/$id', params: { id: o.id } });
          },
        });
      for (const a of r.actions)
        found.push({
          key: `a:${a.id}`,
          group: 'Corrective actions',
          label: a.title,
          hint: <Tag tone={meta(CA_STATUS, a.status).tone}>{meta(CA_STATUS, a.status).label}</Tag>,
          icon: Wrench,
          go: () => {
            close();
            void navigate({ to: '/corrective-actions/$id', params: { id: a.id } });
          },
        });
    }
    return [...found, ...pages];
  }, [deferred, me.permissions, navigate, onOpenChange, results.data]);

  useEffect(() => setActive(0), [deferred]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[active]?.go();
    }
  };

  let lastGroup = '';
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/35" />
        <Dialog.Content
          className="fixed top-[12vh] left-1/2 z-50 w-[min(620px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-md border border-line-strong bg-surface shadow-[0_24px_64px_rgb(22_24_27/0.28)]"
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
        >
          <Dialog.Title className="sr-only">Search MineX</Dialog.Title>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="size-4 text-ink-3" aria-hidden />
            <input
              autoFocus
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Search inspections, findings, actions, or jump to a page"
              className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-ink-3"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-activedescendant={items[active] ? `palette-${active}` : undefined}
            />
            {results.isFetching && <span className="text-[11px] text-ink-3">Searching…</span>}
          </div>
          <div ref={listRef} id="palette-list" role="listbox" className="max-h-[56vh] overflow-y-auto py-1">
            {items.length === 0 && <p className="px-4 py-6 text-[13px] text-ink-2">No matches in your scope.</p>}
            {items.map((item, idx) => {
              const header = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              const Icon = item.icon;
              return (
                <div key={item.key}>
                  {header && <div className="label-caps px-4 pt-2.5 pb-1">{header}</div>}
                  <div
                    id={`palette-${idx}`}
                    data-index={idx}
                    role="option"
                    aria-selected={idx === active}
                    onMouseMove={() => setActive(idx)}
                    onClick={item.go}
                    className={clsx('mx-1 flex cursor-pointer items-center gap-2.5 rounded-sm px-3 py-2 text-[13px]', idx === active && 'bg-sunken')}
                  >
                    <Icon className="size-4 shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.hint}
                    {idx === active && <ArrowRight className="size-3.5 text-ink-3" aria-hidden />}
                  </div>
                </div>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
