import { randomUUID } from 'node:crypto'
import { decisionRoute } from './routes/decisions.ts'
import { limitsRoute } from './routes/limits.ts'
import { precheckLimitRoute, PRECHECK_LIMIT_PATH } from './routes/precheck-limit.ts'
import { productsRoute } from './routes/products.ts'
import { json, type RouteResult } from './http/result.ts'

const decisionPattern = /^\/api\/v1\/credit\/decisions\/([^/]+)$/

export async function route(method: string, pathname: string, body?: unknown): Promise<RouteResult> {
  const traceId = randomUUID()
  const result = await dispatch(method, pathname, body, traceId)
  // 请求标识与审计 traceId 同值，成功与错误响应都回传。
  return { ...result, headers: { ...result.headers, 'X-Request-Id': traceId } }
}

async function dispatch(method: string, pathname: string, body: unknown, traceId: string): Promise<RouteResult> {
  if (method === 'POST' && pathname === PRECHECK_LIMIT_PATH) return precheckLimitRoute(body, traceId)
  if (method === 'GET') {
    if (pathname === '/api/v1/credit/limits') return limitsRoute(traceId)
    if (pathname === '/api/v1/credit/products') return productsRoute(traceId)
    const decision = decisionPattern.exec(pathname)
    if (decision) return decisionRoute(decodeURIComponent(decision[1]), traceId)
  }
  return json(404, { code: 'NOT_FOUND' })
}
