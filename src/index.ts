import type { MagicString, SFCDescriptor } from '@vue/compiler-sfc'
import type { FSWatcher } from 'chokidar'
import type { Plugin } from 'vite'

import { resolve } from 'node:path'

import chokidar from 'chokidar'
import { createFilter, normalizePath } from 'vite'

import { getVaporPageIssue, transformNvuePage, transformPage, transformVaporPage } from './page'
import { rebuildKuApp, registerKuApp } from './root'
import { isUniAppXProject, isUniAppXVapor, resolveProjectRoot } from './uni-app-x'
import { getRelativePath, loadPagePaths, normalizePlatformPath, parseSFC, resolveRootFileName, toArray } from './utils'

interface UniKuRootOptions {
  /**
   * 是否启用虚拟节点
   * uni-app-x 蒸汽模式忽略此选项。
   * @default false
   */
  enabledVirtualHost?: boolean;
  /**
   * 是否启用全局ref
   * @default false
   */
  enabledGlobalRef?: boolean;
  /**
   * 根文件名，注意不要携带 .vue
   * @default 'App.ku'
   */
  rootFileName?: string;
  /**
   * 需要排除根组件的页面，支持 glob 匹配
   * @example
   * ```
   * ['pages/some.vue', 'pages/exclude/*.vue']
   * ```
   */
  excludePages?: string | string[];
}

export default function UniKuRoot(options?: UniKuRootOptions): Plugin {
  options = {
    enabledVirtualHost: false,
    enabledGlobalRef: false,
    rootFileName: 'App.ku',
    ...options,
  }

  const rootPath = resolveProjectRoot()
  const appKuFileName = resolveRootFileName(rootPath, options.rootFileName || 'App.ku')
  const appKuPath = normalizePath(resolve(rootPath, appKuFileName))
  const appKuImportPath = getRelativePath(normalizePath(resolve(rootPath, 'main.ts')), appKuPath)
  const pagesPath = normalizePath(resolve(rootPath, 'pages.json'))
  const excludedPaths = toArray(options.excludePages).filter(Boolean).map(path => normalizePath(resolve(rootPath, path!)))
  const mainFiles = [
    normalizePath(resolve(rootPath, 'main.ts')),
    normalizePath(resolve(rootPath, 'main.js')),
  ]
  const filterMain = createFilter(mainFiles)
  const filterKuRoot = createFilter(appKuPath)

  let pagePaths = loadPagePaths(pagesPath, rootPath)

  let watcher: FSWatcher | null = null

  let hasPlatformPlugin = false

  return {
    name: 'vite-plugin-uni-root',
    enforce: 'pre',
    configResolved({ plugins }) {
      hasPlatformPlugin = plugins.some(v => v.name === 'vite-plugin-uni-platform')
    },
    buildStart() {
      watcher = chokidar.watch(pagesPath).on('all', (event) => {
        if (['add', 'change'].includes(event)) {
          pagePaths = loadPagePaths(pagesPath, rootPath)
        }
      })
    },
    async transform(code, id) {
      const isMain = filterMain(id)
      const isKuRoot = filterKuRoot(id)
      const pageId = hasPlatformPlugin ? normalizePlatformPath(id) : id
      const filterPage = createFilter(pagePaths, excludedPaths)
      const isPage = filterPage(pageId)

      if (!isMain && !isKuRoot && !isPage) {
        return
      }

      if (isUniAppXProject() && !isUniAppXVapor()) {
        console.warn(`[vite-plugin-uni-root] "${id}" is in a uni-app-x project in VDOM mode; VDOM mode is not supported, skipping`)
        return
      }

      let vaporSfc: SFCDescriptor | undefined
      if (isUniAppXVapor() && (isKuRoot || isPage)) {
        vaporSfc = await parseSFC(code)
        const issue = getVaporPageIssue(vaporSfc)
        if (issue) {
          const target = isKuRoot ? 'root component' : 'page'
          console.warn(`[vite-plugin-uni-root] ${target} "${id}" ${issue}, skipping`)
          return
        }
      }

      let ms: MagicString | null = null

      if (isMain) {
        ms = await registerKuApp(code, appKuImportPath)
      }

      if (isKuRoot) {
        ms = await rebuildKuApp(code, options.enabledVirtualHost)
      }

      if (isPage) {
        if (isUniAppXVapor()) {
          ms = await transformVaporPage(
            code,
            getRelativePath(id, appKuPath),
            options.enabledGlobalRef,
            vaporSfc,
          )
        }
        else {
          ms = id.endsWith('.nvue')
            ? await transformNvuePage(code, getRelativePath(id, appKuPath), options.enabledGlobalRef)
            : await transformPage(code, options.enabledGlobalRef)
        }
      }

      if (ms) {
        return {
          code: ms.toString(),
          map: ms.generateMap({ hires: true }),
        }
      }
    },
    buildEnd() {
      if (watcher) {
        watcher.close()
      }
    },
  }
}
