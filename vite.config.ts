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
        // New deploys activate on next open/reload without waiting
        skipWaiting: true,
        clientsClaim: true,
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
      '/api/sofascore': {
        target: 'https://api.sofascore.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/sofascore/, ''),
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          Origin: 'https://www.sofascore.com',
          Referer: 'https://www.sofascore.com/',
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
      '/api/sofascore': {
        target: 'https://api.sofascore.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/sofascore/, ''),
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          Origin: 'https://www.sofascore.com',
          Referer: 'https://www.sofascore.com/',
        },
      },
    },
  },
})
