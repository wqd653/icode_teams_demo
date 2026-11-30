import { appendFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export interface AuditEntry {
  actor: string
  /** 已脱敏客户号 */
  customerNo: string
  traceId: string
  decision: string
  /** 结果区分（命中/拒绝/降级/非法入参），可选，保持既有审计行兼容。 */
  outcome?: string
  at: string
}

/** 审计落盘位置，测试用 AUDIT_DIR 指向临时目录。 */
export const auditPath = (): string => join(process.env.AUDIT_DIR ?? '.audit', 'audit.jsonl')

export async function appendAudit(entry: Omit<AuditEntry, 'at'>): Promise<void> {
  const file = auditPath()
  await mkdir(dirname(file), { recursive: true })
  await appendFile(file, `${JSON.stringify({ ...entry, at: new Date().toISOString() })}\n`, 'utf8')
}
