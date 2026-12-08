import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Kupongbordet',
        short_name: 'Kupongbordet',
        description:
          'Personlig tippare för Stryktipset och Europatipset med matchminne.',
        theme_color: '#06140f',
        background_color: '#06140f',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'sv',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // Force clients onto new precache immediately after deploy
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Bust HTML so OBSERVERA/BUILD stamp is not stuck on old shell
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'kb-html-20261208c',
              networkTimeoutSeconds: 3,
            },
          },
          {
            urlPattern: /\/assets\/.*\.js$/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'kb-js-20261208c' },
          },
        ],
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api/svs': {
        target: 'https://api.spela.svenskaspel.se',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/svs/, ''),
      },
      '/api/fotmob': {
        target: 'https://www.fotmob.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/fotmob/, ''),
      },
      '/api/livescore': {
        target: 'https://prod-cdn-public-api.livescore.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/livescore/, ''),
        headers: {
          Origin: 'https://www.livescore.com',
          Referer: 'https://www.livescore.com/',
        },
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    proxy: {
      '/api/svs': {
        target: 'https://api.spela.svenskaspel.se',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/svs/, ''),
      },
      '/api/fotmob': {
        target: 'https://www.fotmob.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/fotmob/, ''),
      },
      '/api/livescore': {
        target: 'https://prod-cdn-public-api.livescore.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/livescore/, ''),
        headers: {
          Origin: 'https://www.livescore.com',
          Referer: 'https://www.livescore.com/',
        },
      },
    },
  },
})
