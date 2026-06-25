import { defineConfig } from 'electron-vite'
import { resolve } from 'path'

export default defineConfig({
  main: {
    build: {
      lib: {
        entry: resolve(__dirname, 'electron/main.ts'),
        formats: ['cjs']
      },
      outDir: 'dist/electron'
    }
  },
  preload: {
    build: {
      lib: {
        entry: resolve(__dirname, 'electron/preload.ts'),
        formats: ['cjs']
      },
      outDir: 'dist/electron'
    }
  },
  renderer: {
    root: '.',
    build: {
      outDir: 'dist/renderer'
    }
  }
})