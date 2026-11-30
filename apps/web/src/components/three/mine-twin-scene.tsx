'use client';

/**
 * Procedural open-pit mine "digital twin": stepped benches, a pit lake, haul
 * trucks on the ramps and one pin per geo-tagged observation, coloured by
 * risk. No external models or textures, so it adds no network requests.
 *
 * Loaded only through ./mine-twin.tsx (dynamic import, client-only, mounted
 * when scrolled into view).
 */
import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { RiskLevel } from '@coalguard/types';

export interface TwinPin {
  id: string;
  risk: RiskLevel;
  lat: number;
  lng: number;
}

const RISK_COLOR: Record<RiskLevel, string> = {
  low: '#34d399',
  medium: '#facc15',
  high: '#fb923c',
  critical: '#f87171',
};

const BENCHES = 6;
const TOP_R = 4.4;
const BENCH_DROP = 0.5;
const BENCH_STEP = 0.58;

/** Radius -> surface height of the stepped pit wall. */
function heightAt(r: number): number {
  const inner = TOP_R - r;
  if (inner <= 0) return 0;
  const bench = Math.min(BENCHES, Math.floor(inner / BENCH_STEP) + 1);
  return -bench * BENCH_DROP;
}

function pitProfile(): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const bottomR = TOP_R - BENCHES * BENCH_STEP;
  pts.push(new THREE.Vector2(0.001, -BENCHES * BENCH_DROP));
  pts.push(new THREE.Vector2(bottomR, -BENCHES * BENCH_DROP));
  for (let i = BENCHES; i >= 1; i--) {
    const r = TOP_R - (i - 1) * BENCH_STEP;
    const yLow = -i * BENCH_DROP;
    const yHigh = -(i - 1) * BENCH_DROP;
    pts.push(new THREE.Vector2(r - BENCH_STEP + 0.12, yLow));
    pts.push(new THREE.Vector2(r - 0.02, yHigh));
    pts.push(new THREE.Vector2(r, yHigh));
  }
  pts.push(new THREE.Vector2(TOP_R + 0.7, 0));
  return pts;
}

function Pit() {
  const geometry = useMemo(() => new THREE.LatheGeometry(pitProfile(), 72), []);
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 28), [geometry]);
  return (
    <group>
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial
          color="#5b6070"
          roughness={0.92}
          metalness={0.05}
          flatShading
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#fbbf24" transparent opacity={0.5} />
      </lineSegments>
      {/* pit lake */}
      <mesh rotation-x={-Math.PI / 2} position-y={-BENCHES * BENCH_DROP + 0.06}>
        <circleGeometry args={[TOP_R - BENCHES * BENCH_STEP + 0.05, 48]} />
        <meshStandardMaterial
          color="#1d4ed8"
          emissive="#1e3a8a"
          emissiveIntensity={0.6}
          transparent
          opacity={0.75}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}

function Truck({ bench, speed, offset }: { bench: number; speed: number; offset: number }) {
  const ref = useRef<THREE.Group>(null);
  const r = TOP_R - (bench - 1) * BENCH_STEP - BENCH_STEP / 2;
  const y = -bench * BENCH_DROP + 0.1;
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const a = clock.elapsedTime * speed + offset;
    g.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    g.rotation.y = -a + (speed > 0 ? Math.PI : 0);
  });
  return (
    <group ref={ref}>
      <mesh castShadow>
        <boxGeometry args={[0.32, 0.14, 0.18]} />
        <meshStandardMaterial color="#fbbf24" metalness={0.3} roughness={0.5} />
      </mesh>
      <mesh position={[0.1, 0.11, 0]}>
        <boxGeometry args={[0.12, 0.1, 0.16]} />
        <meshStandardMaterial color="#0f172a" />
      </mesh>
    </group>
  );
}

function Pins({ pins }: { pins: TwinPin[] }) {
  const placed = useMemo(() => {
    if (pins.length === 0) return [];
    const cLat = pins.reduce((s, p) => s + p.lat, 0) / pins.length;
    const cLng = pins.reduce((s, p) => s + p.lng, 0) / pins.length;
    const maxD =
      Math.max(...pins.map((p) => Math.hypot(p.lat - cLat, p.lng - cLng)), 1e-6) || 1;
    return pins.slice(0, 60).map((p, i) => {
      const dx = p.lng - cLng;
      const dz = p.lat - cLat;
      const d = Math.hypot(dx, dz);
      // Spread on the benches; identical coordinates fan out by index.
      const angle = d > 1e-9 ? Math.atan2(dz, dx) : (i / Math.max(pins.length, 1)) * Math.PI * 2;
      const r = 1.1 + (d / maxD) * (TOP_R - 1.4);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      return { ...p, x, z, y: heightAt(r) };
    });
  }, [pins]);

  return (
    <group>
      {placed.map((p) => (
        <Pin key={p.id} x={p.x} y={p.y} z={p.z} risk={p.risk} />
      ))}
    </group>
  );
}

function Pin({ x, y, z, risk }: { x: number; y: number; z: number; risk: RiskLevel }) {
  const head = useRef<THREE.Mesh>(null);
  const color = RISK_COLOR[risk];
  const pulse = risk === 'critical' || risk === 'high';
  useFrame(({ clock }) => {
    if (!pulse || !head.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 4 + x) * 0.22;
    head.current.scale.setScalar(s);
  });
  return (
    <group position={[x, y, z]}>
      <mesh position-y={0.32}>
        <cylinderGeometry args={[0.015, 0.015, 0.64, 6]} />
        <meshBasicMaterial color={color} transparent opacity={0.7} />
      </mesh>
      <mesh ref={head} position-y={0.7}>
        <sphereGeometry args={[0.09, 16, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.6} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
        <ringGeometry args={[0.1, 0.17, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function Rig({ children, animate }: { children: React.ReactNode; animate: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ pointer, camera }, delta) => {
    if (ref.current && animate) ref.current.rotation.y += delta * 0.08;
    // gentle parallax towards the pointer
    camera.position.x += (pointer.x * 1.6 - camera.position.x) * 0.04;
    camera.position.y += (4.4 + pointer.y * 0.6 - camera.position.y) * 0.04;
    camera.lookAt(0, -1.1, 0);
  });
  return <group ref={ref}>{children}</group>;
}

export default function MineTwinScene({
  pins,
  active,
  reducedMotion,
}: {
  pins: TwinPin[];
  active: boolean;
  reducedMotion: boolean;
}) {
  return (
    <Canvas
      dpr={[1, 1.6]}
      frameloop={active && !reducedMotion ? 'always' : 'demand'}
      camera={{ position: [0, 4.4, 8.4], fov: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      fallback={<div className="h-full w-full" />}
      aria-hidden
    >
      <fog attach="fog" args={['#070b14', 11, 22]} />
      <ambientLight intensity={0.7} />
      <hemisphereLight args={['#93c5fd', '#0b0f1a', 0.5]} />
      <directionalLight position={[5, 8, 4]} intensity={2.2} color="#ffe3b0" />
      <pointLight position={[-4, 2, -3]} intensity={6} distance={12} color="#f59e0b" />
      <Rig animate={!reducedMotion}>
        <Pit />
        <Pins pins={pins} />
        <Truck bench={2} speed={0.22} offset={0} />
        <Truck bench={4} speed={-0.3} offset={2} />
        <Truck bench={5} speed={0.26} offset={4.2} />
        <gridHelper args={[22, 44, '#1e2a3e', '#152033']} position-y={0.005} />
      </Rig>
    </Canvas>
  );
}
