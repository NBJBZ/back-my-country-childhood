import { defineConfig, type Plugin } from 'vite'
import { readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * 把 JS / CSS 内联进 index.html，产出一个可以双击直接打开的单文件。
 * file:// 下浏览器把模块脚本当作跨域请求，`type="module" crossorigin` 必被 CORS 拦掉，
 * 所以这里同时去掉 type="module" 与 crossorigin（打包产物内没有 import/export，可当普通脚本执行）。
 */
function singleFile(): Plugin {
  let outDir = 'dist'
  return {
    name: 'wafang-single-file',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir)
    },
    closeBundle() {
      const htmlPath = join(outDir, 'index.html')
      let html = readFileSync(htmlPath, 'utf8')
      const inlined: string[] = []

      // 普通内联脚本不能 defer，必须放到 body 末尾，否则执行时 #app 等节点还不存在
      let bundle = ''
      html = html.replace(
        /<script[^>]*\bsrc="\.?\/?(assets\/[^"]+\.js)"[^>]*><\/script>/g,
        (_m, src: string) => {
          bundle = readFileSync(join(outDir, src), 'utf8').replace(/<\/script/gi, '<\\/script')
          inlined.push(src)
          return ''
        },
      )
      // 用函数形式替换：字符串形式会把代码里的 $& / $` 当成替换模式，导致脚本被截断
      if (bundle) html = html.replace('</body>', () => `<script>\n${bundle}\n</script>\n</body>`)

      html = html.replace(
        /<link[^>]*\bhref="\.?\/?(assets\/[^"]+\.css)"[^>]*>/g,
        (_m, href: string) => {
          const css = readFileSync(join(outDir, href), 'utf8')
          inlined.push(href)
          return `<style>\n${css}\n</style>`
        },
      )

      writeFileSync(htmlPath, html)
      for (const f of inlined) rmSync(join(outDir, f), { force: true })
      const assetsDir = join(outDir, 'assets')
      try {
        if (!readdirSync(assetsDir).length) rmSync(assetsDir, { recursive: true, force: true })
      } catch {
        /* 没有 assets 目录就算了 */
      }
    },
  }
}

// base: './' 是为了将来用 Tauri 打包时能用 file:// 相对路径加载资源
export default defineConfig({
  base: './',
  plugins: [singleFile()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
  },
})
