import { defineConfig } from 'vite'

// base: './' 是为了将来用 Tauri 打包时能用 file:// 相对路径加载资源
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
  },
})
