import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyPageMeta } from './lib/pageMeta'
import { appConfig } from './lib/appConfig'

// Tab title, canonical address and the search hint for this page, before anything renders (pages may refine them).
applyPageMeta({ product: appConfig.productName, company: appConfig.companyName })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
