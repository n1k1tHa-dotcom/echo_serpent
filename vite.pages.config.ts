import { defineConfig } from 'vite'

// Static build for GitHub Pages. The project site lives under /echo_serpent/,
// and this build leaves out the Cloudflare Worker plugin: only the game ships.
export default defineConfig({
  base: '/echo_serpent/',
  build: {
    target: 'es2022',
    outDir: 'dist/pages',
    emptyOutDir: true,
  },
})
