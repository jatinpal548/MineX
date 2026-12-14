'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, ZoomControl, useMap } from 'react-leaflet';
import { divIcon, type CircleMarker as LeafletCircleMarker, type Marker as LeafletMarker } from 'leaflet';
import { Map as MapIcon, MapPinOff } from 'lucide-react';
import type { RiskMapPoint } from '@/lib/data/risk-map';
import type { MineRiskMapProps } from './mine-risk-map';
import 'leaflet/dist/leaflet.css';

const RISK_COLOR: Record<RiskMapPoint['risk'], string> = {
  critical: '#dc2626', // red
  high: '#ea580c', // orange
  medium: '#d97706', // amber
  low: '#16a34a', // green
};

type Props = MineRiskMapProps;
type PopupMarker = LeafletCircleMarker | LeafletMarker;

const SURVEY_MARKERS = {
  critical: ['polygon', '12,1 23,12 12,23 1,12', '#b44230'],
  high: ['polygon', '12,2 23,22 1,22', '#db891c'],
  medium: ['circle', '', '#ceb554'],
  low: ['circle', '', '#6b9b51'],
} as const;

const surveyIcon = (risk: RiskMapPoint['risk']) => {
  const [tag, points, fill] = SURVEY_MARKERS[risk];
  const shape = tag === 'circle' ? '<circle cx="12" cy="12" r="9"' : `<polygon points="${points}"`;
  return divIcon({
    className: 'cg-survey-marker',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
    html: `<svg viewBox="0 0 24 24" aria-hidden="true">${shape} fill="${fill}" stroke="#fff8e9" stroke-width="1.7"/></svg>`,
  });
};

/** Pans to / opens the focused marker once the map is ready. */
function FocusController({
  points,
  focusId,
  markerRefs,
}: {
  points: RiskMapPoint[];
  focusId?: string;
  markerRefs: React.MutableRefObject<Record<string, PopupMarker | null>>;
}) {
  const map = useMap();
  useEffect(() => {
    if (!focusId) return;
    const p = points.find((x) => x.id === focusId);
    if (!p) return;
    map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
    const t = setTimeout(() => markerRefs.current[focusId]?.openPopup(), 700);
    return () => clearTimeout(t);
  }, [focusId, points, map, markerRefs]);
  return null;
}

export default function MineRiskMapLeaflet({
  center,
  points,
  height = 420,
  zoom = 14,
  compact = false,
  survey = false,
  focusId,
}: Props) {
  const [mounted, setMounted] = useState(false);
  // a fresh instance key per mount so Leaflet never re-inits an existing container
  const instanceKey = useRef(`map-${Math.random().toString(36).slice(2)}`).current;
  const [tileFailures, setTileFailures] = useState(0);
  const [useBaseTiles, setUseBaseTiles] = useState(false);
  const markerRefs = useRef<Record<string, PopupMarker | null>>({});

  // react-leaflet touches `window`; only render the map after hydration.
  useEffect(() => setMounted(true), []);

  const failed = tileFailures >= 6;
  const useTerrain = survey && !useBaseTiles;

  const bounds = useMemo(() => {
    if (points.length < 2) return null;
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    return [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ] as [[number, number], [number, number]];
  }, [points]);

  if (failed) {
    return (
      <div className="rounded-lg border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm text-secondary">
          <MapPinOff className="h-4 w-4" strokeWidth={2} />
          Map unavailable — external tiles could not be loaded. Geo-tagged findings:
        </div>
        <GeoList points={points} />
      </div>
    );
  }

  return (
    <div
      className="relative h-full overflow-hidden rounded-lg border border-border bg-graphite-900"
      style={{ height, minHeight: height }}
    >
      {mounted ? (
        <MapContainer
          className={survey ? 'cg-survey' : undefined}
          key={instanceKey}
          center={points.length === 1 && points[0] ? [points[0].lat, points[0].lng] : [center.lat, center.lng]}
          zoom={zoom}
          scrollWheelZoom={!survey}
          zoomControl={!survey}
          dragging
          doubleClickZoom
          bounds={bounds ?? undefined}
          boundsOptions={{ padding: [40, 40], maxZoom: 16 }}
          style={{ height: '100%', width: '100%', background: survey ? '#0d3424' : '#111827' }}
        >
          {survey ? <ZoomControl position="bottomright" /> : null}
          <TileLayer
            key={useTerrain ? 'terrain' : 'base'}
            url={useTerrain ? 'https://tile.opentopomap.org/{z}/{x}/{y}.png' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}
            attribution={useTerrain
              ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | <a href="https://opentopomap.org/">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA</a>)'
              : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}
            maxZoom={19}
            maxNativeZoom={useTerrain ? 17 : 19}
            eventHandlers={{ tileerror: () => {
              if (useTerrain) setUseBaseTiles(true);
              else setTileFailures((n) => n + 1);
            } }}
            // tint the light OSM tiles toward the command-centre dark theme
            className={survey ? 'cg-survey-tiles' : 'cg-dark-tiles'}
          />

          {points.map((p) => {
            const popup = (
              <Popup>
                <div className="min-w-[200px] space-y-1">
                  <p
                    className="text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: RISK_COLOR[p.risk] }}
                  >
                    {p.risk} risk
                  </p>
                  <p className="text-sm font-medium text-graphite-900">{p.title}</p>
                  <dl className="space-y-0.5 text-xs text-graphite-600">
                    <div className="flex justify-between gap-2">
                      <dt>Category</dt>
                      <dd className="text-graphite-900">{p.category ?? '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Mine</dt>
                      <dd className="text-graphite-900">{p.mineName ?? '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Raised</dt>
                      <dd className="text-graphite-900">
                        {new Date(p.createdAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </dd>
                    </div>
                  </dl>
                  <Link
                    href={`/observations/${p.id}`}
                    className="mt-1 inline-block text-xs font-medium text-accent-600 hover:underline"
                  >
                    View Observation
                  </Link>
                </div>
              </Popup>
            );
            return survey ? (
              <Marker key={p.id} position={[p.lat, p.lng]} icon={surveyIcon(p.risk)} title={`${p.risk} risk: ${p.title}`}
                ref={(marker) => { markerRefs.current[p.id] = marker; }}>{popup}</Marker>
            ) : (
              <CircleMarker key={p.id} center={[p.lat, p.lng]} radius={compact ? 7 : 9}
                pathOptions={{ color: '#ffffff', weight: 2, fillColor: RISK_COLOR[p.risk], fillOpacity: 1 }}
                ref={(marker) => { markerRefs.current[p.id] = marker; }}>{popup}</CircleMarker>
            );
          })}

          <FocusController points={points} focusId={focusId} markerRefs={markerRefs} />
        </MapContainer>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-paper-300">
          Loading map…
        </div>
      )}

      {/* legend */}
      <div className="pointer-events-none absolute bottom-2 left-2 z-[500] flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-graphite-950/80 px-2.5 py-1.5 text-[11px] text-paper-100 backdrop-blur">
        {(['critical', 'high', 'medium', 'low'] as const).map((r) => (
          <span key={r} className="inline-flex items-center gap-1">
            <span
              className="h-2.5 w-2.5 rounded-full border border-white/60"
              style={{ backgroundColor: RISK_COLOR[r] }}
            />
            {r.charAt(0).toUpperCase() + r.slice(1)}
          </span>
        ))}
      </div>

      {compact ? (
        <Link
          href="/risk-map"
          className="absolute right-2 top-2 z-[500] inline-flex items-center gap-1 rounded-md bg-graphite-950/80 px-2 py-1 text-[11px] font-medium text-paper-100 backdrop-blur hover:bg-graphite-900"
        >
          <MapIcon className="h-3 w-3" strokeWidth={2} />
          Open full Risk Map
        </Link>
      ) : null}
    </div>
  );
}

function GeoList({ points }: { points: RiskMapPoint[] }) {
  if (points.length === 0) {
    return <p className="px-4 py-6 text-sm text-secondary">No geo-tagged findings in scope.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {points.map((p) => (
        <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
          <div className="min-w-0">
            <Link
              href={`/observations/${p.id}`}
              className="block truncate text-sm font-medium text-primary hover:text-accent-600 hover:underline"
            >
              {p.title}
            </Link>
            <span className="text-xs text-secondary">
              {p.category ?? 'Observation'} · {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
            </span>
          </div>
          <span
            className="mt-0.5 shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-medium text-white"
            style={{ backgroundColor: RISK_COLOR[p.risk] }}
          >
            {p.risk}
          </span>
        </li>
      ))}
    </ul>
  );
}
