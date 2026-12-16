import { MagicString } from '@vue/compiler-sfc'

import { isUniAppXVapor } from './uni-app-x'
import { parseSFC } from './utils'

export async function registerKuApp(code: string, importPath: string = './App.ku.vue') {
  const ms = new MagicString(code)

  const importCode = `import GlobalKuRoot from "${importPath}";`

  const vueUseComponentCode = `app.component("global-ku-root", GlobalKuRoot);`

  ms.prepend(`${importCode}\n`).replace(
    /(createApp[\s\S]*?)(return\s\{\s*app)/,
    `$1${vueUseComponentCode}\n$2`,
  )

  return ms
}

export async function rebuildKuApp(code: string, enabledVirtualHost: boolean = false) {
  const ms = new MagicString(code)
  const rootTagNameRE = /<(KuRootView|ku-root-view)(?:\s*\/>|><\/\1>)/

  ms.replace(rootTagNameRE, '<slot />')

  if (enabledVirtualHost) {
    if (isUniAppXVapor()) {
      console.warn('[vite-plugin-uni-root] enabledVirtualHost is ignored in uni-app-x vapor mode; components support multiple root nodes without it')
      return ms
    }

    const sfc = await parseSFC(code)
    if (sfc.script) {
      return ms
    }

    const langType = sfc.scriptSetup?.lang

    ms.append(`<script ${langType ? `lang="${langType}"` : ''}>
    export default {
      options: {
        virtualHost: true,
      }
    }\n</script>`)
  }

  return ms
}
