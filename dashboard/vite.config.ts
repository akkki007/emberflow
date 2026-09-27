import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const RESULTS = fileURLToPath(new URL('../results', import.meta.url))

// Serves ../results/** at /api/results/** until the FastAPI backend lands in
// phase 5. Same URL shape, so pages won't change when it does.
function resultsApi(): Plugin {
  return {
    name: 'results-api',
    configureServer(server) {
      server.middlewares.use('/api/results', async (req, res) => {
        const path = resolve(RESULTS, `.${decodeURIComponent(req.url ?? '').split('?')[0]}`)
        if (!path.startsWith(RESULTS + sep)) {
          res.statusCode = 403
          return res.end()
        }
        try {
          const body = await readFile(path)
          res.setHeader('Content-Type', 'application/json')
          res.end(body)
        } catch {
          res.statusCode = 404
          res.end(JSON.stringify({ error: 'not found' }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), resultsApi()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Chat demo backend (FastAPI). /api/results stays on the plugin above.
  server: {
    proxy: {
      '/api/chat': 'http://127.0.0.1:8000',
      '/api/grid': 'http://127.0.0.1:8000',
      '/api/status': 'http://127.0.0.1:8000',
      '/api/cache': 'http://127.0.0.1:8000',
    },
  },
})
