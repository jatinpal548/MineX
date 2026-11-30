'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import type { TwinPin } from './mine-twin-scene';

export type { TwinPin };

// three.js + R3F (~150 kB gz) stay out of every route bundle until needed.
const Scene = dynamic(() => import('./mine-twin-scene'), { ssr: false, loading: () => null });

/**
 * Lazy 3D mine twin. Mounts the WebGL scene only once it is near the viewport,
 * pauses rendering when scrolled away and honours prefers-reduced-motion.
 */
export function MineTwin({
  pins = [],
  className,
  height = 320,
}: {
  pins?: TwinPin[];
  className?: string;
  height?: number | string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        const v = !!entry?.isIntersecting;
        setVisible(v);
        if (v) setMounted(true);
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={cn('relative overflow-hidden', className)}
      style={{ height }}
      role="img"
      aria-label={`3D model of the open-pit mine with ${pins.length} geo-tagged observation${pins.length === 1 ? '' : 's'}`}
    >
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(60%_60%_at_50%_55%,rgba(245,158,11,0.14),transparent_70%)]"
      />
      {mounted ? <Scene pins={pins} active={visible} reducedMotion={reducedMotion} /> : null}
    </div>
  );
}
