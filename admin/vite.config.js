import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: false,
        xfwd: false,
        rewrite: path => path.replace(/^\/api(?=\/|$)/, ''),
      },
    },
  },
  plugins: [react()],
})
