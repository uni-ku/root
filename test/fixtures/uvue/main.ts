import { createSSRApp } from 'vue'

import App from './App.ku.uvue'

export function createApp() {
  const app = createSSRApp(App)
  return { app }
}
