import { createSSRApp } from 'vue'

import App from './App.ku.vue'

export function createApp() {
  const app = createSSRApp(App)
  return { app }
}
