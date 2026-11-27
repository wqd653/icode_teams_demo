import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { auditPath } from '../src/audit/log.ts'
import { startServer } from '../src/server.ts'

const auditDir = await mkdtemp(join(tmpdir(), 'credit-core-audit-'))
process.env.AUDIT_DIR = auditDir
const server = startServer(0)
await once(server, 'listening')
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`

after(async () => {
  server.close()
  await rm(auditDir, { recursive: true, force: true })
})

test('三个查询接口返回 200', async () => {
  for (const path of ['/api/v1/credit/limits', '/api/v1/credit/products', '/api/v1/credit/decisions/d-1']) {
    const response = await fetch(`${base}${path}`)
    assert.equal(response.status, 200, path)
  }
})

test('每次查询都写审计，且 18 位客户号已脱敏', async () => {
  const lines = (await readFile(auditPath(), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.ok(lines.length >= 3)
  assert.ok(lines.every(entry => typeof entry.traceId === 'string' && entry.traceId.length > 0))
  assert.ok(lines.every(entry => entry.customerNo === '6222****9012'))
  assert.ok(!lines.some(entry => entry.customerNo.includes('622202123456789012')))
})
