import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { z } from 'zod'

const devEnv = z.object({
  OFFSITE_DEV_SERVER: z.url({ protocol: /^http$/ }),
})

const pdfjsRoot = path.dirname(
  createRequire(import.meta.url).resolve('pdfjs-dist/package.json')
)
const pdfjsFolders = ['cmaps', 'iccs', 'standard_fonts', 'wasm']

export default defineConfig({
  define: {
    'process.env.OFFSITE_VERSION': JSON.stringify(
      process.env.OFFSITE_VERSION ?? 'dev'
    ),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'offsite-dev',
      apply: (_, env) => env.command === 'serve' && env.mode !== 'test',
      config: () => {
        const env = devEnv.safeParse(process.env)
        if (!env.success) {
          throw new Error(
            `Start the dev server with pnpm dev from the repository root\n${z.prettifyError(env.error)}`
          )
        }
        return {
          server: {
            proxy: {
              '/ws': { target: env.data.OFFSITE_DEV_SERVER, ws: true },
              '/api': { target: env.data.OFFSITE_DEV_SERVER, ws: true },
            },
          },
        }
      },
    },
    {
      name: 'offsite-pdfjs',
      configureServer: (server) => {
        server.middlewares.use('/pdfjs/', (request, response, next) => {
          const name = decodeURIComponent(request.url?.split('?')[0] ?? '')
          const folder = name.split('/')[1]
          const file = path.join(pdfjsRoot, path.normalize(name))
          if (
            !pdfjsFolders.includes(folder) ||
            !file.startsWith(path.join(pdfjsRoot, folder) + path.sep)
          ) {
            next()
            return
          }
          response.setHeader('content-type', 'application/octet-stream')
          response.end(readFileSync(file))
        })
      },
      generateBundle() {
        for (const folder of pdfjsFolders) {
          for (const name of readdirSync(path.join(pdfjsRoot, folder))) {
            this.emitFile({
              type: 'asset',
              fileName: `pdfjs/${folder}/${name}`,
              source: readFileSync(path.join(pdfjsRoot, folder, name)),
            })
          }
        }
      },
    },
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectRegister: false,
      useCredentials: true,
      devOptions: { enabled: true, type: 'module' },
      includeManifestIcons: false,
      injectManifest: {
        globPatterns: ['**/*'],
        maximumFileSizeToCacheInBytes: 64 * 1024 * 1024,
      },
      manifest: {
        name: 'OffSite',
        short_name: 'OffSite',
        description: 'Claude Code in your browser',
        theme_color: '#0a0a0a',
        background_color: '#0a0a0a',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.join(import.meta.dirname, 'src'),
    },
  },
  server: {
    cors: false,
  },
})
