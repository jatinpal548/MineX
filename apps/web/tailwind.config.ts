import type { Config } from 'tailwindcss';
import { radius as radiusTokens } from '@coalguard/ui/tokens';

/**
 * MineX Command — dark "operations centre" theme.
 *
 * Deep navy surfaces, a saffron/amber accent (coal + national palette) and
 * status colours tuned to stay readable on dark backgrounds. Semantic roles
 * (`bg-surface`, `text-secondary`, ...) resolve to CSS variables in globals.css.
 *
 * Status ramps: `600` is the text/foreground shade on dark surfaces, `500` is
 * the solid fill, `bg` / `50` / `950` are translucent tints for chips.
 */
const tone = (solid: string, fg: string, soft: string, tint: string) => ({
  50: tint,
  100: tint,
  400: soft,
  500: solid,
  600: fg,
  700: soft,
  950: tint,
  bg: tint,
});

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        graphite: {
          50: '#f3f6fb',
          100: '#e2e8f2',
          200: '#c3cddc',
          300: '#94a3b8',
          400: '#64748b',
          500: '#475569',
          600: '#2b3a52',
          700: '#1e2a3e',
          800: '#152033',
          900: '#0e1626',
          950: '#070b14',
        },
        paper: { 0: '#ffffff', 50: '#f8fafc', 100: '#eef2f7', 200: '#e2e8f0', 300: '#cbd5e1' },
        accent: { 300: '#a8ce92', 400: '#72b263', 500: '#37854a', 600: '#145931', 700: '#0d4328' },
        tricolor: { saffron: '#ff9933', white: '#f8fafc', green: '#138808', navy: '#1e3a8a' },
        background: 'rgb(var(--bg) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        'surface-muted': 'rgb(var(--surface-muted) / <alpha-value>)',
        border: 'rgb(var(--border) / <alpha-value>)',
        primary: 'rgb(var(--text-primary) / <alpha-value>)',
        secondary: 'rgb(var(--text-secondary) / <alpha-value>)',
        safe: tone('#248249', '#166039', '#125330', '#dcead7'),
        warning: tone('#cc8c2e', '#845000', '#704000', '#f9e9c9'),
        'high-risk': tone('#c5710c', '#945100', '#764400', '#f9e7c9'),
        critical: tone('#c34633', '#a03024', '#8f271f', '#f3dad4'),
        info: tone('#3b82f6', '#214e84', '#234673', '#e1edf9'),
      },
      borderRadius: {
        sm: `${radiusTokens.sm}px`,
        DEFAULT: `${radiusTokens.md}px`,
        md: `${radiusTokens.md}px`,
        lg: `${radiusTokens.lg + 2}px`,
        xl: `${radiusTokens.xl + 4}px`,
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,36,26,0.08)',
        overlay: '0 1px 0 rgba(255,255,255,0.06) inset, 0 24px 48px -16px rgba(0,0,0,0.75)',
        glow: '0 0 0 1px rgba(251,176,59,0.35), 0 8px 28px -6px rgba(245,158,11,0.45)',
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        scan: { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-up': 'fade-up 420ms cubic-bezier(0.22,1,0.36,1) both',
        scan: 'scan 2.8s linear infinite',
      },
    },
  },
  plugins: [],
};

export default config;
