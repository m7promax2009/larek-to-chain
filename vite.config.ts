import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // three.js lives in its own lazy chunk (World3D), loaded after the first paint.
  build: { chunkSizeWarningLimit: 1200 },
})
