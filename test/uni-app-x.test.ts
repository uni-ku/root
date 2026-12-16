import type { Plugin } from 'vite'

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

import { normalizePath } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'

import UniKuRoot from '../src/index'
import { loadPagePaths, normalizePlatformPath, resolveRootFileName } from '../src/utils'

const tempDirs: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

type TransformHook = (code: string, id: string) => Promise<{ code: string } | undefined>

function callTransform(plugin: Plugin, code: string, id: string) {
  const transform = plugin.transform as unknown as TransformHook
  return transform(code, normalizePath(id))
}

function createProject(): string {
  const root = mkdtempSync(join(tmpdir(), 'uni-ku-root-x-'))
  tempDirs.push(root)
  mkdirSync(join(root, 'pages/index'), { recursive: true })
  writeFileSync(join(root, 'pages.json'), JSON.stringify({
    pages: [{ path: 'pages/index/index' }],
  }))
  writeFileSync(join(root, 'main.ts'), [
    'import { createSSRApp } from \'vue\'',
    'import App from \'./App.uvue\'',
    '',
    'export function createApp() {',
    '  const app = createSSRApp(App)',
    '  return { app }',
    '}',
    '',
  ].join('\n'))
  writeFileSync(join(root, 'App.ku.uvue'), '<template><KuRootView /></template>\n')
  writeFileSync(join(root, 'pages/index/index.uvue'), [
    '<template>',
    '  <view>Home</view>',
    '</template>',
    '',
    '<script setup lang="ts">',
    'const title: string = \'Home\'',
    '</script>',
    '',
  ].join('\n'))
  return root
}

function enableVapor(root: string) {
  vi.stubEnv('UNI_APP_X', 'true')
  vi.stubEnv('UNI_APP_X_DOM2', 'true')
  vi.stubEnv('UNI_INPUT_DIR', root)
}

describe('uni-app-x options', () => {
  it('prefers uvue root files', () => {
    const root = createProject()
    vi.stubEnv('UNI_APP_X', 'true')
    writeFileSync(join(root, 'App.ku.vue'), '<template><KuRootView /></template>\n')

    expect(resolveRootFileName(root, 'App.ku')).toBe('App.ku.uvue')
  })

  it('falls back to a vue root file when it exists', () => {
    const root = createProject()
    vi.stubEnv('UNI_APP_X', 'true')
    rmSync(join(root, 'App.ku.uvue'))
    writeFileSync(join(root, 'App.ku.vue'), '<template><KuRootView /></template>\n')

    expect(resolveRootFileName(root, 'App.ku')).toBe('App.ku.vue')
  })
})

describe('uni-app-x pages.json loading', () => {
  it('prefers uvue files in uni-app-x projects', () => {
    const root = createProject()
    vi.stubEnv('UNI_APP_X', 'true')
    writeFileSync(join(root, 'pages/index/index.vue'), '<template><view /></template>')

    const pages = loadPagePaths(join(root, 'pages.json'), root)

    expect(pages).toEqual([normalizePath(join(root, 'pages/index/index.uvue'))])
  })

  it('normalizes platform uvue paths', () => {
    vi.stubEnv('UNI_PLATFORM', 'mp-weixin')

    expect(normalizePlatformPath('/project/pages/index/index.mp-weixin.uvue'))
      .toBe('/project/pages/index/index.uvue')
  })
})

describe('uni-app-x vapor transforms', () => {
  it('uses the project root when UNI_INPUT_DIR is not set', async () => {
    const root = createProject()
    vi.stubEnv('UNI_APP_X', 'true')
    vi.stubEnv('UNI_APP_X_VAPOR', 'true')
    vi.stubEnv('UNI_INPUT_DIR', undefined)
    vi.spyOn(process, 'cwd').mockReturnValue(root)
    const plugin = UniKuRoot()
    const result = await callTransform(plugin, [
      '<template><view>Home</view></template>',
      '<script setup>',
      'const title: string = \'Home\'',
      '</script>',
    ].join('\n'), join(root, 'pages/index/index.uvue'))

    expect(result?.code).toContain('<GlobalKuRoot>')
    expect(result?.code).toContain('import GlobalKuRoot from \'../../App.ku.uvue\'')
  })

  it('detects vapor mode from UNI_APP_X_VAPOR', async () => {
    const root = createProject()
    vi.stubEnv('UNI_APP_X', 'true')
    vi.stubEnv('UNI_APP_X_VAPOR', 'true')
    vi.stubEnv('UNI_APP_X_DOM2', undefined)
    vi.stubEnv('UNI_INPUT_DIR', root)
    const plugin = UniKuRoot()
    const result = await callTransform(
      plugin,
      '<template><view>Home</view></template>',
      join(root, 'pages/index/index.uvue'),
    )

    expect(result?.code).toContain('<GlobalKuRoot>')
    expect(result?.code).toContain('import GlobalKuRoot from \'../../App.ku.uvue\'')
    expect(result?.code).toContain('<script setup lang="ts">')
  })

  it('registers the uvue root component in main.ts', async () => {
    const root = createProject()
    enableVapor(root)
    const plugin = UniKuRoot()
    const mainPath = join(root, 'main.ts')
    const result = await callTransform(plugin, [
      'import { createSSRApp } from \'vue\'',
      'import App from \'./App.uvue\'',
      '',
      'export function createApp() {',
      '  const app = createSSRApp(App)',
      '  return { app }',
      '}',
      '',
    ].join('\n'), mainPath)

    expect(result?.code).toContain('import GlobalKuRoot from "./App.ku.uvue";')
    expect(result?.code).toContain('app.component("global-ku-root", GlobalKuRoot);')
  })

  it('wraps a TypeScript uvue page with a local root import', async () => {
    const root = createProject()
    enableVapor(root)
    const plugin = UniKuRoot()
    const pagePath = join(root, 'pages/index/index.uvue')
    const result = await callTransform(plugin, [
      '<template>',
      '  <view>Home</view>',
      '</template>',
      '',
      '<script setup lang="ts">',
      'const title: string = \'Home\'',
      '</script>',
      '',
    ].join('\n'), pagePath)

    expect(result?.code).toContain('<GlobalKuRoot>')
    expect(result?.code).toContain('\n</GlobalKuRoot>\n</template>')
    expect(result?.code).toContain('import GlobalKuRoot from \'../../App.ku.uvue\'')
    expect(result?.code).toContain('const title: string = \'Home\'')
  })

  it('adds a script setup block when a vapor page has no script', async () => {
    const root = createProject()
    enableVapor(root)
    const plugin = UniKuRoot()
    const pagePath = join(root, 'pages/index/index.uvue')
    const result = await callTransform(plugin, '<template><view>Home</view></template>', pagePath)

    expect(result?.code).toContain('<script setup lang="ts">\nimport GlobalKuRoot from \'../../App.ku.uvue\'\n</script>\n')
    expect(result?.code).toContain('<GlobalKuRoot>')
  })

  it('replaces KuRootView with a slot in the uvue root component', async () => {
    const root = createProject()
    enableVapor(root)
    const plugin = UniKuRoot()
    const rootPath = join(root, 'App.ku.uvue')
    const result = await callTransform(
      plugin,
      '<template>\n  <view>Shell</view>\n  <KuRootView />\n</template>\n',
      rootPath,
    )

    expect(result?.code).toContain('<slot />')
    expect(result?.code).not.toContain('KuRootView')
  })

  it('ignores enabledVirtualHost in vapor mode with a warning', async () => {
    const root = createProject()
    enableVapor(root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = UniKuRoot({ enabledVirtualHost: true })
    const result = await callTransform(plugin, '<template><KuRootView /></template>\n', join(root, 'App.ku.uvue'))

    expect(result?.code).toContain('<slot />')
    expect(result?.code).not.toContain('virtualHost')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('enabledVirtualHost'))
  })

  it('uses the root ref on the local vapor component', async () => {
    const root = createProject()
    enableVapor(root)
    const plugin = UniKuRoot({ enabledGlobalRef: true })
    const pagePath = join(root, 'pages/index/index.uvue')
    const result = await callTransform(plugin, [
      '<template><view>Home</view></template>',
      '<script setup lang="ts">',
      'const uniKuRoot = ref()',
      '</script>',
    ].join('\n'), pagePath)

    expect(result?.code).toContain('<GlobalKuRoot ref="uniKuRoot">')
  })

  it('skips uvue pages in VDOM mode with a warning', async () => {
    const root = createProject()
    vi.stubEnv('UNI_APP_X', 'true')
    vi.stubEnv('UNI_APP_X_DOM2', undefined)
    vi.stubEnv('UNI_INPUT_DIR', root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = UniKuRoot()
    const result = await callTransform(
      plugin,
      '<template><view>Home</view></template>',
      join(root, 'pages/index/index.uvue'),
    )

    expect(result).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('VDOM'))
  })

  it('skips uvue pages that use UTS with a warning', async () => {
    const root = createProject()
    enableVapor(root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = UniKuRoot()
    const result = await callTransform(plugin, [
      '<template><view>Home</view></template>',
      '<script setup lang="uts">',
      'const title = \'Home\'',
      '</script>',
    ].join('\n'), join(root, 'pages/index/index.uvue'))

    expect(result).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('UTS'))
  })

  it('skips vapor pages with a plain script block', async () => {
    const root = createProject()
    enableVapor(root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = UniKuRoot()
    const result = await callTransform(plugin, [
      '<template><view>Home</view></template>',
      '<script lang="ts">',
      'export default {}',
      '</script>',
    ].join('\n'), join(root, 'pages/index/index.uvue'))

    expect(result).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('script setup'))
  })
})
