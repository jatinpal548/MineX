import { queryOptions } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { RISK } from '@/lib/status';
import { one } from './core';

/* ================================================================================================
 * Mine operations: equipment health, maintenance schedule, environmental readings.
 * Reads the existing tables through RLS; nothing is fabricated. Ported from legacy operations.ts.
 * ============================================================================================== */

export type EquipmentStatusValue = 'operational' | 'maintenance' | 'breakdown' | 'decommissioned';
const EQUIPMENT_STATUS_ORDER: EquipmentStatusValue[] = ['operational', 'maintenance', 'breakdown', 'decommissioned'];

export interface EquipmentRow {
  id: string;
  assetCode: string;
  name: string;
  category: string | null;
  status: EquipmentStatusValue;
  lastServiceOn: string | null;
  nextServiceDue: string | null;
  mineName: string | null;
}

export interface MaintenanceRow {
  id: string;
  equipmentName: string | null;
  assetCode: string | null;
  type: string;
  description: string | null;
  status: string;
  scheduledFor: string | null;
  performedAt: string | null;
  downtimeHours: number | null;
  overdue: boolean;
}

export interface EnvReadingRow {
  id: string;
  parameter: string;
  value: number;
  unit: string;
  threshold: number | null;
  isBreach: boolean;
  stationName: string | null;
  recordedAt: string;
  mineName: string | null;
}

export interface EnvParameterSummary {
  parameter: string;
  unit: string;
  latest: number;
  threshold: number | null;
  isBreach: boolean;
  stationName: string | null;
  recordedAt: string;
  /** Oldest first, at most 12 points. */
  history: { value: number; recordedAt: string }[];
  breachesInWindow: number;
}

export interface OperationsData {
  equipment: EquipmentRow[];
  equipmentByStatus: { status: EquipmentStatusValue; count: number }[];
  maintenance: MaintenanceRow[];
  maintenanceOpen: number;
  maintenanceOverdue: number;
  readings: EnvReadingRow[];
  envParameters: EnvParameterSummary[];
  breaches: number;
  hasData: boolean;
}

/** Recent readings scanned to derive latest-per-parameter and history. */
const ENV_SCAN = 500;

export const operations = (mine?: string) =>
  queryOptions({
    queryKey: ['operations', 'summary', mine ?? 'all'],
    queryFn: async (): Promise<OperationsData> => {
      let eqQ = supabase
        .from('equipment')
        .select('id, asset_code, name, category, status, last_service_on, next_service_due, mine:mines!equipment_mine_id_fkey(name)')
        .order('name', { ascending: true })
        .limit(500);
      let envQ = supabase
        .from('environmental_readings')
        .select('id, parameter, value, unit, threshold, is_breach, station_name, recorded_at, mine:mines!environmental_readings_mine_id_fkey(name)')
        .order('recorded_at', { ascending: false })
        .limit(ENV_SCAN);
      let mtQ = supabase
        .from('maintenance_records')
        .select(
          `id, maintenance_type, description, status, scheduled_for, performed_at, downtime_hours,
           equipment:equipment!maintenance_records_equipment_id_fkey(name, asset_code)`,
        )
        .order('scheduled_for', { ascending: true })
        .limit(200);
      if (mine) {
        eqQ = eqQ.eq('mine_id', mine);
        envQ = envQ.eq('mine_id', mine);
        mtQ = mtQ.eq('mine_id', mine);
      }
      const [eqRes, envRes, mtRes] = await Promise.all([eqQ, envQ, mtQ]);

      type NameRef = { name: string } | { name: string }[] | null;
      const equipment: EquipmentRow[] = (
        (unwrap(eqRes) ?? []) as unknown as {
          id: string;
          asset_code: string;
          name: string;
          category: string | null;
          status: EquipmentStatusValue;
          last_service_on: string | null;
          next_service_due: string | null;
          mine: NameRef;
        }[]
      ).map((r) => ({
        id: r.id,
        assetCode: r.asset_code,
        name: r.name,
        category: r.category ?? null,
        status: r.status,
        lastServiceOn: r.last_service_on ?? null,
        nextServiceDue: r.next_service_due ?? null,
        mineName: one(r.mine)?.name ?? null,
      }));
      const equipmentByStatus = EQUIPMENT_STATUS_ORDER.map((status) => ({
        status,
        count: equipment.filter((e) => e.status === status).length,
      })).filter((s) => s.count > 0);

      const readings: EnvReadingRow[] = (
        (unwrap(envRes) ?? []) as unknown as {
          id: string;
          parameter: string;
          value: number | string;
          unit: string;
          threshold: number | string | null;
          is_breach: boolean;
          station_name: string | null;
          recorded_at: string;
          mine: NameRef;
        }[]
      ).map((r) => ({
        id: r.id,
        parameter: r.parameter,
        value: Number(r.value),
        unit: r.unit,
        threshold: r.threshold == null ? null : Number(r.threshold),
        isBreach: Boolean(r.is_breach),
        stationName: r.station_name ?? null,
        recordedAt: r.recorded_at,
        mineName: one(r.mine)?.name ?? null,
      }));

      const byParam = new Map<string, EnvReadingRow[]>();
      for (const r of readings) {
        const list = byParam.get(r.parameter);
        if (list) list.push(r);
        else byParam.set(r.parameter, [r]);
      }
      const envParameters: EnvParameterSummary[] = [...byParam.entries()]
        .map(([parameter, list]) => {
          const sorted = [...list].sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
          const latest = sorted[0]!;
          const window = sorted.slice(0, 12);
          return {
            parameter,
            unit: latest.unit,
            latest: latest.value,
            threshold: latest.threshold,
            isBreach: latest.isBreach,
            stationName: latest.stationName,
            recordedAt: latest.recordedAt,
            history: [...window].reverse().map((x) => ({ value: x.value, recordedAt: x.recordedAt })),
            breachesInWindow: window.filter((x) => x.isBreach).length,
          };
        })
        // Breaching parameters first, then alphabetical.
        .sort((a, b) => Number(b.isBreach) - Number(a.isBreach) || a.parameter.localeCompare(b.parameter));

      const now = Date.now();
      const maintenance: MaintenanceRow[] = (
        (unwrap(mtRes) ?? []) as unknown as {
          id: string;
          maintenance_type: string | null;
          description: string | null;
          status: string | null;
          scheduled_for: string | null;
          performed_at: string | null;
          downtime_hours: number | string | null;
          equipment: { name: string; asset_code: string } | { name: string; asset_code: string }[] | null;
        }[]
      ).map((r) => {
        const e = one(r.equipment);
        const status = r.status ?? 'planned';
        const scheduledFor = r.scheduled_for ?? null;
        return {
          id: r.id,
          equipmentName: e?.name ?? null,
          assetCode: e?.asset_code ?? null,
          type: r.maintenance_type ?? 'preventive',
          description: r.description ?? null,
          status,
          scheduledFor,
          performedAt: r.performed_at ?? null,
          downtimeHours: r.downtime_hours == null ? null : Number(r.downtime_hours),
          overdue: status !== 'completed' && scheduledFor !== null && new Date(scheduledFor).getTime() < now,
        };
      });
      const openMaint = maintenance.filter((m) => m.status !== 'completed');

      return {
        equipment,
        equipmentByStatus,
        maintenance,
        maintenanceOpen: openMaint.length,
        maintenanceOverdue: openMaint.filter((m) => m.overdue).length,
        readings,
        envParameters,
        breaches: readings.filter((r) => r.isBreach).length,
        hasData: equipment.length > 0 || readings.length > 0 || maintenance.length > 0,
      };
    },
  });

/* ================================================================================================
 * Risk map: geo-tagged observations (limit 300, resolved included) plus the mine centre.
 * ============================================================================================== */

export interface RiskMapPoint {
  id: string;
  title: string;
  risk: string;
  category: string | null;
  status: string;
  createdAt: string;
  mineName: string | null;
  lat: number;
  lng: number;
}
export type RiskMapUngeotagged = Omit<RiskMapPoint, 'lat' | 'lng'>;

export interface RiskMapData {
  center: { lat: number; lng: number } | null;
  mineName: string | null;
  points: RiskMapPoint[];
  ungeotagged: RiskMapUngeotagged[];
}

const rankOf = (risk: string) => RISK[risk]?.rank ?? 0;

export const riskMap = (mine?: string) =>
  queryOptions({
    queryKey: ['risk-map', mine ?? 'all'],
    queryFn: async (): Promise<RiskMapData> => {
      let obsQ = supabase
        .from('observations')
        .select('id, title, risk, category, status, created_at, gps_latitude, gps_longitude, mine:mines!observations_mine_id_fkey(name)')
        .order('created_at', { ascending: false })
        .limit(300);
      if (mine) obsQ = obsQ.eq('mine_id', mine);
      const mineQ = mine
        ? supabase.from('mines').select('name, latitude, longitude').eq('id', mine).maybeSingle()
        : Promise.resolve({ data: null, error: null });

      const [obsRes, mineRes] = await Promise.all([obsQ, mineQ]);
      const rows = (unwrap(obsRes) ?? []) as unknown as {
        id: string;
        title: string;
        risk: string;
        category: string | null;
        status: string;
        created_at: string;
        gps_latitude: number | null;
        gps_longitude: number | null;
        mine: { name: string } | { name: string }[] | null;
      }[];
      const mineRow = (mineRes.error ? null : mineRes.data) as { name: string | null; latitude: number | null; longitude: number | null } | null;

      let center: RiskMapData['center'] = null;
      let mineName: string | null = null;
      if (mineRow && typeof mineRow.latitude === 'number' && typeof mineRow.longitude === 'number') {
        center = { lat: mineRow.latitude, lng: mineRow.longitude };
        mineName = mineRow.name ?? null;
      }

      const points: RiskMapPoint[] = [];
      const ungeotagged: RiskMapUngeotagged[] = [];
      for (const r of rows) {
        const base = {
          id: r.id,
          title: r.title,
          risk: r.risk,
          category: r.category ?? null,
          status: r.status,
          createdAt: r.created_at,
          mineName: one(r.mine)?.name ?? null,
        };
        if (typeof r.gps_latitude === 'number' && typeof r.gps_longitude === 'number') {
          points.push({ ...base, lat: r.gps_latitude, lng: r.gps_longitude });
        } else {
          ungeotagged.push(base);
        }
      }
      points.sort((a, b) => rankOf(b.risk) - rankOf(a.risk));

      // Fall back to the centroid of the points when the mine has no stored coordinates.
      if (!center && points.length > 0) {
        center = {
          lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
          lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
        };
      }
      if (!mineName && mine && points.length > 0) mineName = points[0]?.mineName ?? null;

      return { center, mineName, points, ungeotagged };
    },
  });
