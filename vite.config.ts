import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react()],
  base: './',
  // Deuxième page : le réticule MEOW/CROSS, affiché par-dessus le jeu par l'appli de bureau.
  build: { rollupOptions: { input: { main: 'index.html', crosshair: 'crosshair.html' } } },
})
