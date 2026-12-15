import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RiskMapPoint } from '@/data/operations';
import { fmtDateTime } from '@/lib/format';
import { RISK, RISK_ORDER, meta } from '@/lib/status';
import { STATUS_COLORS } from '@/components/ui/charts';
import { Tag } from '@/components/ui/primitives';

/**
 * Leaflet risk map. This module is loaded with React.lazy and Leaflet itself with a dynamic import,
 * so neither reaches the initial bundle. The map is created imperatively and removed on unmount.
 */

export interface RiskMapProps {
  points: RiskMapPoint[];
  center: { lat: number; lng: number };
  focusId?: string;
  /** Client-side navigation to an observation (popup links). */
  onOpenObservation: (id: string) => void;
  height?: number;
}

const TILE_FAILURE_LIMIT = 6;

/** Leaflet writes colours into SVG attributes, which cannot resolve CSS custom properties. */
function resolveColor(value: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(value);
  if (!m) return value;
  return getComputedStyle(document.documentElement).getPropertyValue(m[1]!).trim() || '#6f747a';
}
const riskColor = (risk: string) => resolveColor(STATUS_COLORS[(RISK[risk]?.tone ?? 'neutral') as keyof typeof STATUS_COLORS] ?? STATUS_COLORS.neutral);

function textNode(text: string): HTMLElement {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

function popupContent(p: RiskMapPoint, onOpen: (id: string) => void): HTMLElement {
  // Built with textContent: titles and categories are user-entered and must never be parsed as HTML.
  const root = document.createElement('div');
  root.className = 'min-w-[200px] space-y-1 text-[12.5px]';
  const risk = document.createElement('p');
  risk.className = 'text-[11px] font-semibold uppercase tracking-[0.08em]';
  risk.style.color = riskColor(p.risk);
  risk.textContent = `${meta(RISK, p.risk).label} risk`;
  const title = document.createElement('p');
  title.className = 'text-[13px] font-medium text-ink';
  title.textContent = p.title;
  const facts = document.createElement('p');
  facts.className = 'text-ink-2';
  facts.textContent = [p.category, p.mineName, fmtDateTime(p.createdAt)].filter(Boolean).join(' · ');
  const link = document.createElement('a');
  link.href = `/observations/${p.id}`;
  link.className = 'link inline-block pt-1 font-medium';
  link.textContent = 'Open observation';
  link.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onOpen(p.id);
  });
  root.append(risk, title, facts, link);
  return root;
}

export default function RiskMap({ points, center, focusId, onOpenObservation, height = 460 }: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, Leaflet.CircleMarker>>(new Map());
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const openRef = useRef(onOpenObservation);
  openRef.current = onOpenObservation;
  const [ready, setReady] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create the map once; tear it down on unmount.
  useEffect(() => {
    let cancelled = false;
    let failures = 0;
    void import('leaflet')
      .then((mod) => {
        if (cancelled || !containerRef.current) return;
        const L = ((mod as unknown as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet;
        leafletRef.current = L;
        const map = L.map(containerRef.current, { center: [center.lat, center.lng], zoom: 14, scrollWheelZoom: true });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        })
          .on('tileerror', () => {
            failures += 1;
            if (failures >= TILE_FAILURE_LIMIT) setTilesFailed(true);
          })
          .addTo(map);
        layerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'The map library could not be loaded.');
      });
    const markers = markersRef.current;
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
      markers.clear();
    };
    // The map is created once per mount; centre changes are handled by the markers effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // (Re)draw markers when the data changes. Fit the view only on first draw so refetches do not jump.
  const fittedRef = useRef(false);
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();
    // Draw low risk first so critical markers sit on top.
    const ordered = [...points].sort((a, b) => (RISK[a.risk]?.rank ?? 0) - (RISK[b.risk]?.rank ?? 0));
    for (const p of ordered) {
      const marker = L.circleMarker([p.lat, p.lng], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: riskColor(p.risk),
        fillOpacity: 1,
      })
        .bindTooltip(() => textNode(`${meta(RISK, p.risk).label}: ${p.title}`), { direction: 'top', offset: [0, -6] })
        .bindPopup(() => popupContent(p, (id) => openRef.current(id)));
      marker.addTo(layer);
      markersRef.current.set(p.id, marker);
    }
    if (!fittedRef.current) {
      fittedRef.current = true;
      if (points.length >= 2) {
        map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40], maxZoom: 16 });
      } else if (points.length === 1) {
        map.setView([points[0]!.lat, points[0]!.lng], 15);
      } else {
        map.setView([center.lat, center.lng], 14);
      }
    }
  }, [ready, points, center.lat, center.lng]);

  // ?focus=<id>: fly to the marker and open its popup.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !focusId) return;
    const marker = markersRef.current.get(focusId);
    if (!marker) return;
    const target = marker.getLatLng();
    const open = () => marker.openPopup();
    map.once('moveend', open);
    map.flyTo(target, Math.max(map.getZoom(), 16), { duration: 0.6 });
    return () => {
      map.off('moveend', open);
    };
  }, [ready, focusId, points]);

  if (tilesFailed || loadError) {
    return <GeoList points={points} reason={loadError ?? 'Map tiles could not be loaded.'} onOpen={onOpenObservation} />;
  }

  return (
    <div className="relative" style={{ height }}>
      <div ref={containerRef} className="h-full w-full" role="region" aria-label="Map of geo-tagged findings" />
      {!ready && <div className="absolute inset-0 flex items-center justify-center text-[13px] text-ink-3">Loading map</div>}
      <div className="pointer-events-none absolute bottom-2 left-2 z-[500] flex flex-wrap gap-x-3 gap-y-1 rounded-xs border border-line bg-surface px-2 py-1 text-[11.5px] text-ink-2">
        {RISK_ORDER.map((r) => (
          <span key={r} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-full border border-white" style={{ background: STATUS_COLORS[RISK[r]!.tone as keyof typeof STATUS_COLORS] }} />
            {RISK[r]!.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function GeoList({ points, reason, onOpen }: { points: RiskMapPoint[]; reason: string; onOpen: (id: string) => void }) {
  return (
    <div>
      <p role="status" className="border-b border-line bg-sunken px-4 py-2 text-[12.5px] text-ink-2">
        Map unavailable. {reason} Geo-tagged findings are listed instead.
      </p>
      {points.length === 0 ? (
        <p className="px-4 py-6 text-[13px] text-ink-3">No geo-tagged findings in scope.</p>
      ) : (
        <ul className="divide-y divide-line">
          {points.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <a
                  href={`/observations/${p.id}`}
                  className="block truncate text-[13px] font-medium text-ink hover:underline"
                  onClick={(e) => {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    onOpen(p.id);
                  }}
                >
                  {p.title}
                </a>
                <span className="font-mono text-[12px] text-ink-3">
                  {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                </span>
              </div>
              <Tag tone={meta(RISK, p.risk).tone} className="shrink-0">
                {meta(RISK, p.risk).label}
              </Tag>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
