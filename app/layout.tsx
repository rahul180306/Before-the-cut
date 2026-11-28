import type { Metadata } from 'next';
import { AuthProvider } from '@/components/AuthProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Before the Cut — Speak in your own words',
  description:
    'Before the Cut by FloorX — a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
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
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
