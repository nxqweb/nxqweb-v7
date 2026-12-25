import './index.css'
import circuit from './assets/circuit.webp'
import { applyPageMeta, normalizePath, setNoIndex } from './lib/pageMeta'
import { appConfig } from './lib/appConfig'
import { glassKind, startTheme } from './lib/theme'
import { rememberPage } from './lib/returnPage'
import { loadFirstPage } from './lib/firstPage'
import { isSitePath, openSitePlace } from './lib/sitePlace'

// This file is the first thing a visitor's browser runs, so it stays tiny: it asks for everything the page needs at once (style, app, the page itself, the picture behind it)
// instead of one after another. Do not add a plain import of React, Supabase or a page here; scripts/test-first-page.mjs guards that.

// Tab title, canonical address and the search hint for this page, before anything renders (pages may refine them).
applyPageMeta({ product: appConfig.productName, company: appConfig.companyName })

// /shop and /book: is this a client's own website showing their store or booking page here? Then its name, menu and look come along. Asked for at the same moment as everything else.
const place = isSitePath(window.location.pathname) ? openSitePlace() : null

// After a login runs out, the login page brings people back here.
rememberPage(window.location)

// Client storefronts and booking pages keep their own themes; everything else is the agency's own look. Only one of the two style sets is ever loaded.
const clientSite = /^\/(store(\/|$)|book\/.)/.test(window.location.pathname)
const path = normalizePath(window.location.pathname)
const ownStyles = () => { startTheme(); return import('./styles/agencyStyles') }
const storeStyles = () => import('./styles/storeStyles')
const styles = clientSite ? storeStyles() : place ? place.then((found) => (found ? storeStyles() : ownStyles())) : ownStyles()
const app = Promise.all([import('react'), import('react-dom/client'), import('./App.tsx')])
const firstPage = loadFirstPage(path)

function hint(rel: string, href: string, as?: string) {
  const link = document.createElement('link')
  link.rel = rel
  link.href = href
  if (as) link.as = as
  else link.crossOrigin = ''
  document.head.append(link)
}
if (!place && glassKind(path)) hint('preload', circuit, 'image')
const database = import.meta.env.VITE_SUPABASE_URL?.trim()
if (database && /^\/(store|shop|book|client|owner|portal)(\/|$)/.test(path)) hint('preconnect', database)

// Links in our emails can land on any page, also one that needs no login. The sign-in library reads them from the address.
if (/[#?&](access_token|refresh_token|code|token_hash|error|error_code|error_description)=/.test(window.location.hash + window.location.search)) void import('./lib/supabaseClient')

async function start() {
  const [{ StrictMode, createElement }, { createRoot }, { default: App }] = await app
  // The page itself normally arrives together with the app. On a bad connection nobody waits for it in front of an empty screen: after a second the loading message shows.
  const website = await place
  if (website) {
    if (!website.listed) setNoIndex(true)
    const icon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (icon && website.logo) { icon.removeAttribute('type'); icon.href = website.logo } else icon?.remove() // the client's own, never ours
    document.head.querySelector('link[rel="apple-touch-icon"]')?.remove()
  }
  await Promise.race([firstPage, new Promise((resolve) => window.setTimeout(resolve, 1000))])
  createRoot(document.getElementById('root')!).render(createElement(StrictMode, null, createElement(App)))
}
// If a style file cannot be fetched, a plain page is still better than a blank one.
styles.then(start, start)
