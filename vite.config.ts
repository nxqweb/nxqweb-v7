import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// src/main.tsx is tiny and asks for the app itself. Naming the app's files in index.html lets the browser fetch them with the first answer, one round trip earlier.
function preloadApp(): Plugin {
  return {
    name: 'preload-app',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const chunks = Object.values(bundle ?? {}).filter((file) => file.type === 'chunk')
        const wanted = new Set<string>()
        const add = (name: string) => {
          const chunk = chunks.find((file) => file.fileName === name)
          if (!chunk || chunk.isEntry || wanted.has(name)) return
          wanted.add(name)
          chunk.imports.forEach(add)
        }
        chunks.filter((chunk) => /\/src\/App\.tsx$|\/react-dom\/client\.js$|\/react\/index\.js$/.test(chunk.facadeModuleId ?? '')).forEach((chunk) => add(chunk.fileName))
        return [...wanted].map((name) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${name}` }, injectTo: 'head' as const }))
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preloadApp()],
  build: {
    sourcemap: false,
    // The icons are a few hundred bytes each and shared by many pages. Left alone, every one becomes its own file and its own request.
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
      { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
    ] } } },
  },
})
