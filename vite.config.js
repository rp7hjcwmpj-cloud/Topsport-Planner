import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Lokaal: /api en /.auth gaan naar de ontwikkelserver (npm run dev:api)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // IPv4-loopback: werkt via http://localhost én http://127.0.0.1, en is
    // niet bereikbaar vanaf het netwerk. (Standaard luistert Vite soms alleen op ::1.)
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://localhost:7071',
      '/.auth': 'http://localhost:7071',
    },
  },
})
