import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { missingEnv, secretKeyDetected } from './lib/env'
import { ConfigErrorPage } from './pages/ConfigErrorPage'

const root = createRoot(document.getElementById('root')!)

root.render(
  <StrictMode>
    {missingEnv.length > 0 || secretKeyDetected ? (
      <ConfigErrorPage missing={missingEnv} secretKey={secretKeyDetected} />
    ) : (
      <App />
    )}
  </StrictMode>,
)
