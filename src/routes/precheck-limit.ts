import { appendAudit } from '../audit/log.ts'
import { maskCustomerNo } from '../audit/mask.ts'
import { json, type RouteResult } from '../http/result.ts'
import { inGrayBucket } from '../precheck/gray.ts'
import { isGrayOff } from '../precheck/switches.ts'
import { isWhitelisted } from '../precheck/whitelist.ts'
import { queryRiskQuote, RiskTimeoutError } from '../risk/client.ts'

export const PRECHECK_LIMIT_PATH = '/api/v1/credit/precheck/limit'

const SUPPORTED_PRODUCTS = new Set(['CONSUMER_LOAN'])
const CUSTOMER_NO_PATTERN = /^\d{18}$/
const ACTOR = 'credit-precheck'
const DECISION = 'credit.precheck.limit'

type Outcome = 'limit_available' | 'not_whitelisted' | 'risk_timeout' | 'invalid_argument'

const notWhitelisted = (): RouteResult => json(403, { code: 'CREDIT_NOT_WHITELISTED', message: '未在白名单内' })

/** 每次请求恰好一行审计：操作人、脱敏客户号、请求标识、决策（outcome 区分三条路径）。 */
async function audit(traceId: string, maskedCustomerNo: string, outcome: Outcome): Promise<void> {
  await appendAudit({ actor: ACTOR, customerNo: maskedCustomerNo, traceId, decision: DECISION, outcome })
}

export async function precheckLimitRoute(body: unknown, traceId: string): Promise<RouteResult> {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const customerNo = typeof input.customerNo === 'string' ? input.customerNo : undefined
  const productCode = typeof input.productCode === 'string' ? input.productCode : undefined
  // 复用公共脱敏规则（空值/空串/短号统一返回 ****），非法入参也照写审计。
  const masked = maskCustomerNo(customerNo)

  if (!customerNo || !CUSTOMER_NO_PATTERN.test(customerNo) || !productCode || !SUPPORTED_PRODUCTS.has(productCode)) {
    await audit(traceId, masked, 'invalid_argument')
    return json(400, { code: 'INVALID_ARGUMENT', message: 'customerNo 需为 18 位数字，productCode 当前仅支持 CONSUMER_LOAN' })
  }

  // 判定顺序：灰度开关 → 5% 分流 → 白名单。
  if (await isGrayOff()) {
    await audit(traceId, masked, 'not_whitelisted')
    return notWhitelisted()
  }
  if (!inGrayBucket(customerNo)) {
    await audit(traceId, masked, 'not_whitelisted')
    return notWhitelisted()
  }
  if (!(await isWhitelisted(customerNo))) {
    await audit(traceId, masked, 'not_whitelisted')
    return notWhitelisted()
  }

  try {
    const quote = await queryRiskQuote(customerNo, productCode)
    await audit(traceId, masked, 'limit_available')
    return json(200, {
      available: true,
      customerNo: masked,
      productCode,
      limitMin: quote.limitMin,
      limitMax: quote.limitMax,
      expireAt: quote.expireAt,
      riskDecisionId: quote.decisionId,
    })
  } catch (error) {
    if (!(error instanceof RiskTimeoutError)) console.error(`[precheck] 风控调用失败，按暂不可用降级：${String(error)}`)
    // 超时不报服务端错误：200 + available:false，不返回额度字段。
    await audit(traceId, masked, 'risk_timeout')
    return json(200, { available: false, code: 'RISK_TIMEOUT', message: '暂不可用' })
  }
}
