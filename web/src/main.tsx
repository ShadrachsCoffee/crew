import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './lib/api'
import { App } from './App'
import './styles.css'

// Printouts are always black on white: switch a dark theme to light while printing, then back.
window.addEventListener('beforeprint', () => {
  const root = document.documentElement
  if (root.getAttribute('data-theme') === 'dark') {
    root.dataset.printTheme = 'dark'
    root.setAttribute('data-theme', 'light')
  }
})
window.addEventListener('afterprint', () => {
  const root = document.documentElement
  if (root.dataset.printTheme) {
    root.setAttribute('data-theme', root.dataset.printTheme)
    delete root.dataset.printTheme
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
