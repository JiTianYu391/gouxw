import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// 相对路径，GitHub Pages 子目录和以后的 VPS 根目录都能直接用
export default defineConfig({ base: './', plugins: [vue()] })
