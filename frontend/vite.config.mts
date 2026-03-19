import react from '@vitejs/plugin-react-swc'
import ViteYaml from '@modyfi/vite-plugin-yaml'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'))

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      ViteYaml(),
    ],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    base: '',
    build: {
      emptyOutDir: true,
    }
  }
})
