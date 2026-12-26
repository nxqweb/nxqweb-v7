import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { pageHtml, publicPages, realAddress, robotsTxt, sitemapXml, versionJson } from './src/lib/publicPages.ts'
import { publicPageWords } from './scripts/lib/public-page-words.ts'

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

// Search engines, AI assistants and link previews read the page before any script runs. This gives each public page its own small file with its real words, and adds the files for search engines and the published version.
function publicPageFiles(): Plugin {
  return {
    name: 'public-page-files',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      const index = bundle['index.html']
      if (index?.type !== 'asset') throw new Error('index.html is missing from the build.')
      const shell = String(index.source)
      const address = realAddress(process.env.URL)
      const words = await publicPageWords(publicPages.map((page) => page.path))
      for (const page of publicPages) {
        const source = pageHtml(shell, page, words[page.path], address)
        if (page.path === '/') index.source = source
        else this.emitFile({ type: 'asset', fileName: `${page.path.slice(1)}.html`, source })
      }
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(address) })
      if (address) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(address) })
      this.emitFile({ type: 'asset', fileName: 'version.json', source: versionJson(process.env) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preloadApp(), publicPageFiles()],
  build: {
    sourcemap: false,
    // The icons are a few hundred bytes each and shared by many pages. Left alone, every one becomes its own file and its own request.
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
      { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
    ] } } },
  },
})
