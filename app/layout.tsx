import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '@/components/AuthProvider';
import { LocaleProvider } from '@/components/LocaleProvider';
import { MicCoordinatorProvider } from '@/components/MicCoordinatorProvider';
import { ServiceWorkerRegistrar } from '@/components/ServiceWorkerRegistrar';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#FBF8E9',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'Before the Cut — Speak in your own words',
  description:
    'Before the Cut by FloorX — a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'BeforeCut',
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: 'Before the Cut — Speak in your own words',
    description:
      'Before the Cut by FloorX — a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Before the Cut — Speak in your own words',
    description:
      'Before the Cut by FloorX — a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&amp;family=Manrope:wght@400;500;600;700;800&amp;family=Noto+Sans+Bengali:wght@400;600;700&amp;family=Noto+Sans+Devanagari:wght@400;600;700&amp;family=Noto+Sans+Kannada:wght@400;600;700&amp;family=Noto+Sans+Malayalam:wght@400;600;700&amp;family=Noto+Sans+Tamil:wght@400;500;600;700&amp;family=Noto+Sans+Telugu:wght@400;600;700&amp;display=swap" />
      </head>
      <body suppressHydrationWarning className="min-h-screen antialiased">
        <LocaleProvider>
          <AuthProvider>
            <MicCoordinatorProvider>
              <ServiceWorkerRegistrar />
              {children}
            </MicCoordinatorProvider>
          </AuthProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
