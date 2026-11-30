import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * 白名单数据源不在仓库内，读侧只判定命中：WHITELIST_FILE 指向 JSON 字符串数组。
 * 读取或解析失败一律按「不在白名单」处理（fail-closed）。
 */
export const whitelistPath = (): string => process.env.WHITELIST_FILE ?? join('config', 'whitelist.json')

export async function isWhitelisted(customerNo: string): Promise<boolean> {
  let raw: string
  try {
    raw = await readFile(whitelistPath(), 'utf8')
  } catch {
    return false
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return false
    return parsed.some(entry => typeof entry === 'string' && entry === customerNo)
  } catch {
    return false
  }
}
