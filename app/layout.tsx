import type { Metadata } from 'next';
import { Instrument_Serif, Manrope, Noto_Sans_Tamil } from 'next/font/google';
import './globals.css';

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-manrope',
  display: 'swap',
});

const instrumentSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: ['400'],
  style: ['normal', 'italic'],
  variable: '--font-instrument-serif',
  display: 'swap',
});

const notoSansTamil = Noto_Sans_Tamil({
  subsets: ['tamil'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-tamil',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'FlowerX — Speak in your own words',
  description:
    'FlowerX is building a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
  openGraph: {
    title: 'FlowerX — Speak in your own words',
    description:
      'FlowerX is building a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FlowerX — Speak in your own words',
    description:
      'FlowerX is building a voice-first web experience for India. Say what you need, check what the AI understood, and correct any detail before you confirm.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${manrope.variable} ${instrumentSerif.variable} ${notoSansTamil.variable}`}
    >
      <body suppressHydrationWarning className="min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
