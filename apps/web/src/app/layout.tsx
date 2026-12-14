import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { APP_NAME, APP_TAGLINE } from '@coalguard/config';
import './globals.css';

const plex = localFont({
  src: './fonts/ibm-plex-sans.woff2',
  weight: '100 700',
  variable: '--font-sans',
  display: 'swap',
});
const display = localFont({
  src: './fonts/space-grotesk.woff2',
  weight: '300 700',
  variable: '--font-display',
  display: 'swap',
});
const mono = localFont({
  src: './fonts/jetbrains-mono.woff2',
  weight: '100 800',
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = { themeColor: '#092b20', colorScheme: 'light' };

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} — ${APP_TAGLINE}`,
    template: `%s · ${APP_NAME}`,
  },
  description: APP_TAGLINE,
  icons: { icon: '/favicon.svg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plex.variable} ${display.variable} ${mono.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
