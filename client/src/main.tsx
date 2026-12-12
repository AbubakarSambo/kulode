import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './lib/posthog'
import './lib/sentry'
import { reloadForMissingChunk } from './lib/chunkReload'

// Vite's dynamic import() chunks are content-hashed per build. A tab left open across a deploy
// still holds references to the old hashes — the next lazy route navigation 404s fetching that
// chunk, and a fresh load picks up the current manifest.
window.addEventListener('vite:preloadError', (event) => {
  // preventDefault makes the failed import resolve to nothing instead of throwing, so only do it
  // when a reload is taking over. Otherwise let the error reach the ErrorBoundary.
  if (reloadForMissingChunk()) event.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
