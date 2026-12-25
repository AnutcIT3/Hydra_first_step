import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import wasm from 'vite-plugin-wasm'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    wasm(),
    nodePolyfills({
      globals: {
        Buffer: true,
        global: false,
        process: false
      }
    })
  ],
  server: {
    proxy: {
      '/api/koios': {
        target: 'https://preprod.koios.rest/api/v1',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/koios/, '')
      }
    }
  },
  build: {
    target: 'esnext'
  },
  optimizeDeps: {
    exclude: ['@hydra-sdk/cardano-wasm']
  },
  define: {
    global: 'globalThis'
  }
})
