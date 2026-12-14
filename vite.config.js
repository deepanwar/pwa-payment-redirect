import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // GitHub Pages serves project sites from /<repo>/. The deploy workflow sets BASE_PATH;
  // local dev and preview keep '/'.
  base: process.env.BASE_PATH || '/',
  // Allow tunnel hostnames (cloudflared / ngrok) when testing on a phone over HTTPS.
  server: { allowedHosts: true },
  preview: { allowedHosts: true },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: { enabled: true }, // so the app is installable from `npm run dev` too
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'PWA Payment Redirect POC',
        short_name: 'PayPOC',
        description: 'Test opening installed UPI payment apps from an installed PWA',
        start_url: '.', // relative to the manifest, so it works under any base path
        scope: '.',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#0f52ba',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
