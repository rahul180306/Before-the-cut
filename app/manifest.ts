import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Before the Cut',
    short_name: 'BeforeCut',
    description:
      'Voice-first alteration tickets for tailoring shops — review and confirm every change before cutting fabric.',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#FBF8E9',
    theme_color: '#FBF8E9',
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
