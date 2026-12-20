import type { Plugin } from 'vite'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { normalizePath } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import UniKuRoot from '../src/index'
import { loadPagePaths, normalizePlatformPath, resolveRootFileName } from '../src/utils'

const rootPath = normalizePath(fileURLToPath(new URL('./fixtures/uvue', import.meta.url)))

beforeEach(() => {
  vi.stubEnv('UNI_INPUT_DIR', rootPath)
  vi.stubEnv('UNI_APP_X', 'true')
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

describe('uvue', () => {
  it('prefers the uvue root and preserves an explicit suffix', () => {
    expect(resolveRootFileName(rootPath, 'App.ku')).toBe('App.ku.uvue')
    expect(resolveRootFileName(rootPath, 'App.ku.uvue')).toBe('App.ku.uvue')
  })

  it.each(['vue', 'nvue'])('falls back to an existing %s root', (fixture) => {
    expect(resolveRootFileName(fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url)), 'App.ku'))
      .toBe(`App.ku.${fixture}`)
  })

  it.each([
    { mode: 'H5 VDOM', platform: 'h5', vapor: undefined, dom2: undefined },
    { mode: 'Weixin VDOM', platform: 'mp-weixin', vapor: 'false', dom2: 'false' },
    { mode: 'Vapor', platform: 'app', vapor: 'true', dom2: undefined },
    { mode: 'DOM2', platform: 'app', vapor: undefined, dom2: 'true' },
  ])('uses global registration for the entry, root and page in $mode', async (build) => {
    vi.stubEnv('UNI_PLATFORM', build.platform)
    vi.stubEnv('UNI_APP_X_VAPOR', build.vapor)
    vi.stubEnv('UNI_APP_X_DOM2', build.dom2)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const plugin = UniKuRoot({ enabledGlobalRef: true })
    const mainResult = await transformFixture(plugin, 'main.ts')
    const rootResult = await transformFixture(plugin, 'App.ku.uvue')
    const pageResult = await transformFixture(plugin, 'pages/index.uvue')

    expect(mainResult?.code).toContain('import GlobalKuRoot from "./App.ku.uvue";')
    expect(mainResult?.code).toContain('app.component("global-ku-root", GlobalKuRoot);')
    expect(rootResult?.code).toContain('<slot />')
    expect(rootResult?.code).not.toContain('ku-root-view')
    expect(rootResult?.code).toContain('export default {}')
    expect(pageResult?.code).toContain('<global-ku-root ref="uniKuRoot">')
    expect(pageResult?.code).toContain('\n</global-ku-root>\n</template>')
    expect(pageResult?.code).toContain('const title: string = \'Home\'')
    expect(pageResult?.code).not.toContain('import GlobalKuRoot')
    expect(warn).not.toHaveBeenCalled()
  })

  it('uses the project directory when UNI_INPUT_DIR is unset', async () => {
    vi.stubEnv('UNI_INPUT_DIR', undefined)
    vi.spyOn(process, 'cwd').mockReturnValue(rootPath)
    const result = await transformFixture(UniKuRoot(), 'pages/index.uvue')

    expect(result?.code).toContain('<global-ku-root>')
    expect(result?.code).toContain('<script setup>')
    expect(result?.code).toContain('const title: string = \'Home\'')
  })

  it('wraps pages without adding a script block', async () => {
    vi.stubEnv('UNI_APP_X_VAPOR', 'true')
    const result = await transformFixture(UniKuRoot(), 'pages/no-script.uvue')

    expect(result?.code).toContain('<global-ku-root>')
    expect(result?.code).not.toContain('<script')
  })

  it.each(['pages/options.uvue', 'pages/uts.uvue'])('preserves the script in %s', async (fileName) => {
    vi.stubEnv('UNI_APP_X_VAPOR', 'true')
    const source = readFileSync(join(rootPath, fileName), 'utf-8')
    const result = await transformFixture(UniKuRoot(), fileName)

    expect(result?.code).toContain('<global-ku-root>')
    expect(result?.code).toContain(source.match(/<script[\s\S]*?<\/script>/)![0])
    expect(result?.code).not.toContain('import GlobalKuRoot')
  })

  it('ignores virtualHost in Vapor mode with a warning', async () => {
    vi.stubEnv('UNI_APP_X_VAPOR', 'true')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await transformFixture(UniKuRoot({ enabledVirtualHost: true }), 'App.ku.uvue')

    expect(result?.code).toContain('<slot />')
    expect(result?.code).not.toContain('virtualHost')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('enabledVirtualHost'))
  })

  it.each([undefined, 'true'])('loads all three suffixes with UNI_APP_X=%s', (uniAppX) => {
    vi.stubEnv('UNI_APP_X', uniAppX)

    expect(loadPagePaths(join(rootPath, 'pages.json'), rootPath)).toEqual([
      `${rootPath}/pages/index.vue`,
      `${rootPath}/pages/index.nvue`,
      `${rootPath}/pages/index.uvue`,
      `${rootPath}/pages/options.uvue`,
      `${rootPath}/pages/uts.uvue`,
      `${rootPath}/pages/no-script.uvue`,
    ])
  })

  it('matches platform uvue paths', async () => {
    vi.stubEnv('UNI_PLATFORM', 'mp-weixin')
    const plugin = UniKuRoot()
    const configResolved = plugin.configResolved as (config: { plugins: { name: string }[] }) => void
    configResolved({ plugins: [{ name: 'vite-plugin-uni-platform' }] })
    const result = await transformFixture(plugin, 'pages/index.uvue', 'pages/index.mp-weixin.uvue')

    expect(normalizePlatformPath(`${rootPath}/pages/index.mp-weixin.uvue`)).toBe(`${rootPath}/pages/index.uvue`)
    expect(result?.code).toContain('<global-ku-root>')
  })
})
