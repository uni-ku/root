import { resolve } from 'node:path'
import process from 'node:process'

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
