import type { SFCDescriptor } from '@vue/compiler-sfc'

import { existsSync, readFileSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import process from 'node:process'

import { parse as VueParser } from '@vue/compiler-sfc'
import { parse as jsonParse } from 'jsonc-parser'
import { normalizePath } from 'vite'

/**
 * 返回当前构建是否为 uni-app-x 项目。
 * 编译器在启动 Vite 前设置 `UNI_APP_X=true`。
 */
export function isUniAppXProject(): boolean {
  return process.env.UNI_APP_X === 'true' || isUniAppXVapor()
}

/**
 * 返回当前构建是否启用 uni-app-x 蒸汽模式。
 * 编译器用 `UNI_APP_X_DOM2=true` 或 `UNI_APP_X_VAPOR=true` 标记蒸汽模式。
 */
export function isUniAppXVapor(): boolean {
  return process.env.UNI_APP_X_VAPOR === 'true' || process.env.UNI_APP_X_DOM2 === 'true'
}

/**
 * 返回项目根目录。
 * uni-app-x 使用项目根目录。其他项目默认使用 `src` 目录。
 */
export function resolveProjectRoot(): string {
  const inputDir = process.env.UNI_INPUT_DIR
  if (inputDir) {
    return normalizePath(inputDir)
  }

  if (isUniAppXProject()) {
    return normalizePath(process.cwd())
  }

  return normalizePath(resolve(process.env.INIT_CWD || process.cwd(), 'src'))
}

export async function parseSFC(code: string): Promise<SFCDescriptor> {
  try {
    return VueParser(code, { pad: 'space' }).descriptor || (VueParser as any)({ source: code })
  }
  catch {
    throw new Error(
      '[@uni-ku/root] Vue\'s version must be 3.2.13 or higher.',
    )
  }
}

const PAGE_FILE_EXTS = ['.vue', '.nvue']
const UNI_APP_X_PAGE_FILE_EXTS = ['.uvue', '.vue']

export function formatPagePaths(root: string, path: string): string[] {
  const joinedPath = join(root, path)
  const pathExt = extname(joinedPath)

  if (pathExt) {
    return [normalizePath(joinedPath)]
  }

  const uniAppX = isUniAppXProject()
  const pageFilePaths = (uniAppX ? UNI_APP_X_PAGE_FILE_EXTS : PAGE_FILE_EXTS)
    .map(fileExt => `${joinedPath}${fileExt}`)
    .filter(filePath => existsSync(filePath))

  if (uniAppX) {
    return [normalizePath(pageFilePaths[0] || `${joinedPath}.uvue`)]
  }

  if (pageFilePaths.length) {
    return pageFilePaths.map(filePath => normalizePath(filePath))
  }

  return [normalizePath(`${joinedPath}.vue`)]
}

export function formatPagePath(root: string, path: string) {
  return formatPagePaths(root, path)[0]
}

export function loadPagePaths(path: string, rootPath: string): string[] {
  const pagesJsonRaw = readFileSync(path, 'utf-8')

  const pagesJson = jsonParse(pagesJsonRaw)
  const { pages = [] } = pagesJson
  const subPackages = pagesJson.subPackages ?? pagesJson.subpackages ?? []

  return [
    ...pages
      .flatMap((page: any) => formatPagePaths(rootPath, page.path)),
    ...subPackages
      .map(({ pages = [], root = '' }: any) => {
        return pages.flatMap((page: any) => formatPagePaths(join(rootPath, root), page.path))
      })
      .flat(),
  ]
}

export function toKebabCase(str: string) {
  return str
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase()
}

export function toPascalCase(str: string) {
  return str
    .replace(/(^\w|-+\w)/g, match => match.toUpperCase().replace(/-/g, ''))
}

interface TagNode {
  loc: {
    source: string;
    start: {
      offset: number;
    };
    end: {
      offset: number;
    };
  };
}

export function findNode(sfc: SFCDescriptor, rawTagName: string): TagNode | undefined {
  const templateSource = sfc.template?.content

  if (!templateSource) {
    return
  }

  let tagName = ''

  if (templateSource.includes(`<${toKebabCase(rawTagName)}`)) {
    tagName = toKebabCase(rawTagName)
  }
  else if (templateSource.includes(`<${toPascalCase(rawTagName)}`)) {
    tagName = toPascalCase(rawTagName)
  }

  if (!tagName) {
    return
  }

  const nodeAst = sfc.template?.ast

  if (!nodeAst) {
    return
  }

  // 递归遍历AST节点
  const traverse = (nodes: any) => {
    for (const node of nodes) {
      if (node.type === 1) { // ElementNode
        // 检查标签是否匹配任一可能格式
        if (node.tag === tagName) {
          return node
        }
        // 递归搜索子节点
        if (node.children?.length) {
          const found = traverse(node.children) as TagNode
          if (found) {
            return found
          }
        }
      }
    }
    return undefined
  }

  return traverse(nodeAst.children)
}

export function normalizePlatformPath(id: string) {
  const idExt = extname(id)

  if (idExt !== '.vue' && idExt !== '.uvue') {
    return id
  }

  const platform = process.env.UNI_PLATFORM
  if (!platform || !id.includes(`.${platform}.`)) {
    return id
  }

  return id.replace(`.${platform}.`, '.')
}

export function toArray<T>(value: T | T[]): T[] {
  if (!value) {
    return []
  }

  return Array.isArray(value) ? value : [value]
}

export function resolveRootFileName(rootPath: string, rootFileName: string): string {
  if (rootFileName.endsWith('.vue') || rootFileName.endsWith('.uvue')) {
    return rootFileName
  }

  if (!isUniAppXProject()) {
    return `${rootFileName}.vue`
  }

  const uvueFileName = `${rootFileName}.uvue`
  if (existsSync(join(rootPath, uvueFileName))) {
    return uvueFileName
  }

  const vueFileName = `${rootFileName}.vue`
  if (existsSync(join(rootPath, vueFileName))) {
    return vueFileName
  }

  return uvueFileName
}

export function getRelativePath(fromFile: string, toFile: string) {
  const importPath = normalizePath(relative(dirname(fromFile), toFile))
  return importPath.startsWith('.') ? importPath : `./${importPath}`
}
