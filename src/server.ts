import { createServer, type IncomingMessage } from 'node:http'
import { pathToFileURL } from 'node:url'
import { route } from './router.ts'

/** 请求体上限，避免无界读取；超限按非法入参处理，不返回 5xx。 */
const MAX_BODY_BYTES = 64 * 1024

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_BODY_BYTES) return undefined
    chunks.push(buffer)
  }
  if (chunks.length === 0) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

export function startServer(port = Number(process.env.PORT ?? 8787)) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const body = request.method === 'POST' ? await readJsonBody(request) : undefined
      const result = await route(request.method ?? 'GET', url.pathname, body)
      response.writeHead(result.status, { 'content-type': 'application/json; charset=utf-8', ...result.headers })
      response.end(JSON.stringify(result.body))
    } catch (error) {
      console.error(error)
      response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ code: 'INTERNAL_ERROR' }))
    }
  })
  server.listen(port)
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = startServer()
  server.on('listening', () => console.log(`credit-core listening on http://127.0.0.1:${(server.address() as { port: number }).port}`))
}
