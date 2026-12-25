import { cpSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// pdfjs 运行时按文件名去取这些解码器，要原样放在静态目录里
for (const f of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm', 'LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_QCMS'])
  cpSync(`node_modules/pdfjs-dist/wasm/${f}`, `public/pdfjs/${f}`)

// 相对路径，GitHub Pages 子目录和以后的 VPS 根目录都能直接用
export default defineConfig({ base: './', plugins: [vue()], worker: { format: 'es' }, test: { testTimeout: 30_000 } })
