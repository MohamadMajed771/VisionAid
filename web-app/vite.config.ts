import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:5011",
        changeOrigin: true,
      },
      "/hubs": {
      target: "http://localhost:5011",
      changeOrigin: true,
      ws: true,
    },
    },
    
  },
})
