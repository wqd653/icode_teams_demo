import { appendAudit } from '../audit/log.ts'
import { maskCustomerNo } from '../audit/mask.ts'
import { json, type RouteResult } from '../http/result.ts'

const DEMO_CUSTOMER = '622202123456789012'

export async function productsRoute(traceId: string): Promise<RouteResult> {
  await appendAudit({ actor: 'demo', customerNo: maskCustomerNo(DEMO_CUSTOMER), traceId, decision: 'credit.products' })
  return json(200, { products: [{ productCode: 'CONSUMER_LOAN', name: '个人消费贷', enabled: true }] })
}
