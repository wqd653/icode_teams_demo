import { randomUUID } from 'node:crypto'
import { decisionRoute } from './routes/decisions.ts'
import { limitsRoute } from './routes/limits.ts'
import { productsRoute } from './routes/products.ts'
import { json, type RouteResult } from './http/result.ts'

const decisionPattern = /^\/api\/v1\/credit\/decisions\/([^/]+)$/

export async function route(method: string, pathname: string): Promise<RouteResult> {
  const traceId = randomUUID()
  if (method === 'GET') {
    if (pathname === '/api/v1/credit/limits') return limitsRoute(traceId)
    if (pathname === '/api/v1/credit/products') return productsRoute(traceId)
    const decision = decisionPattern.exec(pathname)
    if (decision) return decisionRoute(decodeURIComponent(decision[1]), traceId)
  }
  return json(404, { code: 'NOT_FOUND' })
}
