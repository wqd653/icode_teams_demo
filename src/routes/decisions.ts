import { appendAudit } from '../audit/log.ts'
import { maskCustomerNo } from '../audit/mask.ts'
import { json, type RouteResult } from '../http/result.ts'

const DEMO_CUSTOMER = '622202123456789012'

export async function decisionRoute(id: string, traceId: string): Promise<RouteResult> {
  await appendAudit({ actor: 'demo', customerNo: maskCustomerNo(DEMO_CUSTOMER), traceId, decision: 'credit.decision.get' })
  return json(200, { decisionId: id, productCode: 'CONSUMER_LOAN', outcome: 'APPROVED' })
}
