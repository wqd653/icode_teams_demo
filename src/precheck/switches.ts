import { access } from 'node:fs/promises'
import { join } from 'node:path'

/** 灰度开关：文件存在即全量按非白名单处理（秒级回滚，一次调用内生效）。 */
export const graySwitchPath = (): string => process.env.PRECHECK_SWITCH_FILE ?? join('.runtime', 'precheck-gray-off')

/** 风控超时验证标记：文件存在时模拟风控引擎在 200ms 窗口内无响应。 */
export const riskTimeoutMarkerPath = (): string => process.env.RISK_TIMEOUT_MARKER ?? join('.runtime', 'risk-timeout')

/** 只区分「不存在」与「其它」，读取失败按存在处理（fail-closed）。 */
export async function markerExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

export const isGrayOff = (): Promise<boolean> => markerExists(graySwitchPath())

export const isRiskTimeoutForced = (): Promise<boolean> => markerExists(riskTimeoutMarkerPath())
