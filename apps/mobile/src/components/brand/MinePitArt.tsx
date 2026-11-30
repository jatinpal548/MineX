import Svg, { Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { theme } from '@/lib/theme';

/**
 * Isometric open-pit mine illustration: stacked bench terraces shaded for
 * depth, a pit lake, haul trucks and survey markers. Pure SVG (no WebGL) so
 * it stays light on low-end field phones. Decorative only.
 */
const BENCHES = 6;

export function MinePitArt({ width = 220, height = 150 }: { width?: number; height?: number }) {
  const cx = 110;
  const cy = 62;
  const rings = Array.from({ length: BENCHES }, (_, i) => {
    const rx = 100 - i * 14;
    const ry = 40 - i * 5.6;
    const y = cy + i * 9;
    return { rx, ry, y, i };
  });
  const a = theme.color.accentBright;

  return (
    <Svg
      width={width}
      height={height}
      viewBox="0 0 220 150"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Defs>
        <LinearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#5b6475" />
          <Stop offset="1" stopColor="#2a3142" />
        </LinearGradient>
        <LinearGradient id="bench" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#7a8293" />
          <Stop offset="1" stopColor="#3c4456" />
        </LinearGradient>
        <LinearGradient id="lake" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#3b82f6" />
          <Stop offset="1" stopColor="#1e3a8a" />
        </LinearGradient>
      </Defs>

      {/* ground plate */}
      <Ellipse cx={cx} cy={cy + 4} rx={108} ry={46} fill="#1b2436" />

      {/* terraces: wall band then the bench top, from outside in */}
      {rings.map(({ rx, ry, y, i }) => (
        <G key={i}>
          <Ellipse cx={cx} cy={y + 6} rx={rx} ry={ry} fill="url(#wall)" />
          <Ellipse
            cx={cx}
            cy={y}
            rx={rx}
            ry={ry}
            fill="url(#bench)"
            stroke={a}
            strokeOpacity={0.35}
            strokeWidth={0.8}
          />
        </G>
      ))}

      {/* pit lake */}
      <Ellipse cx={cx} cy={cy + BENCHES * 9 + 2} rx={22} ry={7} fill="url(#lake)" />

      {/* haul ramp */}
      <Path
        d="M18 66 Q60 96 108 108"
        stroke="#c7a46a"
        strokeOpacity={0.55}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
      />

      {/* trucks */}
      <G>
        <Rect x={46} y={80} width={11} height={6} rx={1.5} fill={a} />
        <Rect x={54} y={78} width={4} height={4} rx={1} fill="#0b1220" />
        <Rect x={150} y={58} width={11} height={6} rx={1.5} fill={a} />
        <Rect x={150} y={56} width={4} height={4} rx={1} fill="#0b1220" />
      </G>

      {/* survey / risk markers */}
      {[
        { x: 74, y: 70, c: theme.color.status.critical.solid },
        { x: 140, y: 82, c: theme.color.status.warning.solid },
        { x: 120, y: 52, c: theme.color.status.safe.solid },
      ].map((m) => (
        <G key={`${m.x}-${m.y}`}>
          <Path d={`M${m.x} ${m.y} L${m.x} ${m.y - 16}`} stroke={m.c} strokeWidth={1.4} />
          <Ellipse cx={m.x} cy={m.y - 18} rx={3.4} ry={3.4} fill={m.c} />
          <Ellipse cx={m.x} cy={m.y} rx={4.5} ry={1.8} fill={m.c} opacity={0.4} />
        </G>
      ))}
    </Svg>
  );
}
