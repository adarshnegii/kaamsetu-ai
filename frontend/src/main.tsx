import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { AppProvider } from './context/AppProvider'
import { VoiceProvider } from './context/VoiceProvider'
import './index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing root element.')

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <VoiceProvider>
          <App />
        </VoiceProvider>
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
)
