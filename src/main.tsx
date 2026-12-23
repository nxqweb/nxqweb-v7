import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyPageMeta } from './lib/pageMeta'
import { appConfig } from './lib/appConfig'
import { startTheme } from './lib/theme'
import { rememberPage } from './lib/returnPage'

// Tab title, canonical address and the search hint for this page, before anything renders (pages may refine them).
applyPageMeta({ product: appConfig.productName, company: appConfig.companyName })

// After a login runs out, the login page brings people back here.
rememberPage(window.location)

// Client storefronts and booking pages keep their own themes; everything else is the agency's own look. Only one of the two style sets is ever loaded.
const clientSite = /^\/(store|book)(\/|$)/.test(window.location.pathname)
if (!clientSite) startTheme()
const styles = clientSite ? import('./styles/storeStyles') : import('./styles/agencyStyles')

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
// If a style file cannot be fetched, a plain page is still better than a blank one.
styles.then(start, start)
