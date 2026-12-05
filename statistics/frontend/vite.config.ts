import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    // Same-origin API: the refresh cookie (scoped to /api/auth) only works this way.
    proxy: {
      '/api/auth': { target: 'http://localhost:3003', changeOrigin: true },
      '/api': { target: 'http://localhost:3002', changeOrigin: true },
    },
  },
})
