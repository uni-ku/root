import type { Plugin } from 'vite'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { normalizePath } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import UniKuRoot from '../src/index'
import { loadPagePaths, normalizePlatformPath, resolveRootFileName } from '../src/utils'

const rootPath = normalizePath(fileURLToPath(new URL('./fixtures/vue', import.meta.url)))

beforeEach(() => {
  vi.stubEnv('UNI_INPUT_DIR', rootPath)
  vi.stubEnv('UNI_APP_X', undefined)
  vi.stubEnv('UNI_APP_X_VAPOR', undefined)
  vi.stubEnv('UNI_APP_X_DOM2', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function transformFixture(plugin: Plugin, fileName: string, id = fileName) {
  const transform = plugin.transform as (code: string, id: string) => Promise<{ code: string } | undefined>
  return transform(readFileSync(join(rootPath, fileName), 'utf-8'), normalizePath(join(rootPath, id)))
}

describe('vue', () => {
  it('resolves the default root and preserves an explicit suffix', () => {
    expect(resolveRootFileName(rootPath, 'App.ku')).toBe('App.ku.vue')
    expect(resolveRootFileName(rootPath, 'App.ku.vue')).toBe('App.ku.vue')
  })

  it('registers the root component in main.ts', async () => {
    const result = await transformFixture(UniKuRoot(), 'main.ts')

    expect(result?.code).toContain('import GlobalKuRoot from "./App.ku.vue";')
    expect(result?.code).toContain('app.component("global-ku-root", GlobalKuRoot);\nreturn { app }')
  })

  it.each([undefined, 'true'])('registers and transforms a vue root in uni-app-x with Vapor=%s', async (vapor) => {
    vi.stubEnv('UNI_APP_X', 'true')
    vi.stubEnv('UNI_APP_X_VAPOR', vapor)
    const plugin = UniKuRoot()
    const mainResult = await transformFixture(plugin, 'main.ts')
    const rootResult = await transformFixture(plugin, 'App.ku.vue')

    expect(mainResult?.code).toContain('import GlobalKuRoot from "./App.ku.vue";')
    expect(mainResult?.code).toContain('app.component("global-ku-root", GlobalKuRoot);')
    expect(rootResult?.code).toContain('<slot />')
    expect(rootResult?.code).not.toContain('KuRootView')
  })

  it('supports a root name without extra dots in uni-app-x', async () => {
    vi.stubEnv('UNI_APP_X', 'true')
    const plugin = UniKuRoot({ rootFileName: 'KuRoot' })
    const mainResult = await transformFixture(plugin, 'main.ts')
    const rootResult = await transformFixture(plugin, 'KuRoot.vue')

    expect(mainResult?.code).toContain('import GlobalKuRoot from "./KuRoot.vue";')
    expect(rootResult?.code).toContain('<slot />')
    expect(rootResult?.code).not.toContain('KuRootView')
  })

  it('replaces KuRootView with a slot and preserves the root script', async () => {
    const result = await transformFixture(UniKuRoot(), 'App.ku.vue')

    expect(result?.code).toContain('<slot />')
    expect(result?.code).not.toContain('KuRootView')
    expect(result?.code).toContain('const title = \'Shell\'')
  })

  it('adds virtualHost when enabled', async () => {
    const result = await transformFixture(UniKuRoot({ enabledVirtualHost: true }), 'App.ku.vue')

    expect(result?.code).toContain('<slot />')
    expect(result?.code).toContain('virtualHost: true')
    expect(result?.code).toContain('<script lang="ts">')
  })

  it('lifts page-meta and uses the template root ref', async () => {
    const result = await transformFixture(UniKuRoot({ enabledGlobalRef: true }), 'pages/index.vue')

    expect(result?.code).toContain('<page-meta><navigation-bar title="Home" /></page-meta>\n<global-ku-root ref="rootRef">')
    expect(result?.code).toContain('\n</global-ku-root>\n</template>')
    expect(result?.code.match(/<page-meta>/g)).toHaveLength(1)
    expect(result?.code).toContain('const title: string = \'Home\'')
    expect(result?.code).not.toContain('import GlobalKuRoot')
  })

  it('wraps a subpackage page with the global ref without adding a script', async () => {
    const result = await transformFixture(UniKuRoot({ enabledGlobalRef: true }), 'packages/example/pages/detail.vue')

    expect(result?.code).toContain('<global-ku-root ref="uniKuRoot">')
    expect(result?.code).not.toContain('<script')
  })

  it.each(['pages.json', 'pages.lowercase.json'])('loads main and subpackage pages from %s', (fileName) => {
    expect(loadPagePaths(join(rootPath, fileName), rootPath)).toEqual([
      `${rootPath}/pages/index.vue`,
      `${rootPath}/packages/example/pages/detail.vue`,
    ])
  })

  it.each(['pages/index.vue', 'pages/*.vue'])('excludes pages matching %s', async (excludePages) => {
    const plugin = UniKuRoot({ excludePages })

    expect(await transformFixture(plugin, 'pages/index.vue')).toBeUndefined()
    expect((await transformFixture(plugin, 'packages/example/pages/detail.vue'))?.code).toContain('<global-ku-root>')
  })

  it('matches platform paths with vite-plugin-uni-platform', async () => {
    vi.stubEnv('UNI_PLATFORM', 'h5')
    const plugin = UniKuRoot()
    const configResolved = plugin.configResolved as (config: { plugins: { name: string }[] }) => void
    configResolved({ plugins: [{ name: 'vite-plugin-uni-platform' }] })
    const result = await transformFixture(plugin, 'pages/index.vue', 'pages/index.h5.vue')

    expect(normalizePlatformPath(`${rootPath}/pages/index.h5.vue`)).toBe(`${rootPath}/pages/index.vue`)
    expect(result?.code).toContain('<global-ku-root ref="rootRef">')
  })
})
