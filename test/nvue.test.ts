import type { Plugin } from 'vite'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { normalizePath } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import UniKuRoot from '../src/index'
import { loadPagePaths, normalizePlatformPath, resolveRootFileName } from '../src/utils'

const rootPath = normalizePath(fileURLToPath(new URL('./fixtures/nvue', import.meta.url)))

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

describe('nvue', () => {
  it.each([undefined, 'true'])('resolves the nvue root with UNI_APP_X=%s', (uniAppX) => {
    vi.stubEnv('UNI_APP_X', uniAppX)

    expect(resolveRootFileName(rootPath, 'App.ku')).toBe('App.ku.nvue')
    expect(resolveRootFileName(rootPath, 'App.ku.nvue')).toBe('App.ku.nvue')
  })

  it('loads nvue pages from extensionless paths', () => {
    expect(loadPagePaths(join(rootPath, 'pages.json'), rootPath)).toEqual([
      `${rootPath}/pages/index.nvue`,
      `${rootPath}/pages/options.nvue`,
      `${rootPath}/pages/options-empty.nvue`,
      `${rootPath}/pages/no-script.nvue`,
    ])
  })

  it('replaces KuRootView in an nvue root component', async () => {
    const result = await transformFixture(UniKuRoot(), 'App.ku.nvue')

    expect(result?.code).toContain('<slot />')
    expect(result?.code).not.toContain('KuRootView')
  })

  it('locally imports the root in script setup and uses the global ref', async () => {
    const result = await transformFixture(UniKuRoot({ enabledGlobalRef: true }), 'pages/index.nvue')

    expect(result?.code).toContain('import GlobalKuRoot from \'../App.ku.nvue\'')
    expect(result?.code).toContain('<GlobalKuRoot ref="uniKuRoot">')
    expect(result?.code).toContain('\n</GlobalKuRoot>\n</template>')
    expect(result?.code).toContain('const title = \'NVUE\'')
  })

  it('preserves existing components and uses the template root ref', async () => {
    const result = await transformFixture(UniKuRoot({ enabledGlobalRef: true }), 'pages/options.nvue')

    expect(result?.code).toContain('import GlobalKuRoot from \'../App.ku.nvue\'')
    expect(result?.code).toContain('components: { GlobalKuRoot, ExistingRoot }')
    expect(result?.code).toContain('<GlobalKuRoot ref="kuRoot">')
    expect(result?.code).toContain('return { title: \'NVUE\' }')
  })

  it('adds components to an existing options object', async () => {
    const result = await transformFixture(UniKuRoot(), 'pages/options-empty.nvue')

    expect(result?.code).toContain('import GlobalKuRoot from \'../App.ku.nvue\'')
    expect(result?.code).toContain('export default {\n  components: { GlobalKuRoot },')
    expect(result?.code).toContain('return { title: \'NVUE\' }')
    expect(result?.code.match(/export default/g)).toHaveLength(1)
  })

  it('adds a script and registers the local root when the page has no script', async () => {
    const result = await transformFixture(UniKuRoot(), 'pages/no-script.nvue')

    expect(result?.code).toContain('<GlobalKuRoot>')
    expect(result?.code).toContain('<script>\nimport GlobalKuRoot from \'../App.ku.nvue\'')
    expect(result?.code).toContain('components: { GlobalKuRoot }')
  })

  it('leaves excluded nvue pages untouched', async () => {
    const plugin = UniKuRoot({ excludePages: 'pages/index.nvue' })

    expect(await transformFixture(plugin, 'pages/index.nvue')).toBeUndefined()
  })

  it('matches platform nvue paths', async () => {
    vi.stubEnv('UNI_PLATFORM', 'app')
    const plugin = UniKuRoot()
    const configResolved = plugin.configResolved as (config: { plugins: { name: string }[] }) => void
    configResolved({ plugins: [{ name: 'vite-plugin-uni-platform' }] })
    const result = await transformFixture(plugin, 'pages/index.nvue', 'pages/index.app.nvue')

    expect(normalizePlatformPath(`${rootPath}/pages/index.app.nvue`)).toBe(`${rootPath}/pages/index.nvue`)
    expect(result?.code).toContain('import GlobalKuRoot from \'../App.ku.nvue\'')
    expect(result?.code).toContain('<GlobalKuRoot>')
  })
})
