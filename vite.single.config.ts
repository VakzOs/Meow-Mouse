import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json' with { type: 'json' }
import { viteSingleFile } from 'vite-plugin-singlefile'

// Version autonome : un seul fichier HTML à ouvrir directement dans Chrome/Edge.
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), viteSingleFile()],
  build: { outDir: 'dist-single' },
})
