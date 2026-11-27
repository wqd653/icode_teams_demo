import { appendAudit } from '../audit/log.ts'
import { maskCustomerNo } from '../audit/mask.ts'
import { json, type RouteResult } from '../http/result.ts'

const DEMO_CUSTOMER = '622202123456789012'

export async function limitsRoute(traceId: string): Promise<RouteResult> {
  await appendAudit({ actor: 'demo', customerNo: maskCustomerNo(DEMO_CUSTOMER), traceId, decision: 'credit.limits' })
  return json(200, { limits: [{ productCode: 'CONSUMER_LOAN', limitMin: 10000, limitMax: 50000 }] })
}
