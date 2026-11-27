import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { route } from './router.ts'

export function startServer(port = Number(process.env.PORT ?? 8787)) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const result = await route(request.method ?? 'GET', url.pathname)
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
