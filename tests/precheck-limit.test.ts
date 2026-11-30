import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { auditPath } from '../src/audit/log.ts'
import { TimeoutError, withTimeout } from '../src/http/timeout.ts'
import { grayBucket, inGrayBucket } from '../src/precheck/gray.ts'
import { shutdownRiskEngine } from '../src/risk/client.ts'
import { startServer } from '../src/server.ts'

// 白名单 + 灰度分桶样例：HIT 落 0 桶，HIT_2 落 1 桶（不在白名单），MISS 落 13 桶（在白名单）。
const HIT = '622202123456100017'
const HIT_2 = '622202123456100020'
const MISS = '622202123456100000'
const PRODUCT = 'CONSUMER_LOAN'

const workDir = await mkdtemp(join(tmpdir(), 'credit-core-precheck-'))
const auditDir = join(workDir, 'audit')
const whitelistFile = join(workDir, 'whitelist.json')
const graySwitchFile = join(workDir, 'precheck-gray-off')
const timeoutMarker = join(workDir, 'risk-timeout')

process.env.AUDIT_DIR = auditDir
process.env.WHITELIST_FILE = whitelistFile
process.env.PRECHECK_SWITCH_FILE = graySwitchFile
process.env.RISK_TIMEOUT_MARKER = timeoutMarker
await writeFile(whitelistFile, JSON.stringify([HIT, MISS]))

const server = startServer(0)
await once(server, 'listening')
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
const endpoint = `${base}/api/v1/credit/precheck/limit`

let requests = 0

async function post(payload: unknown) {
  requests += 1
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  return {
    status: response.status,
    requestId: response.headers.get('x-request-id'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: (await response.json()) as any,
  }
}

interface AuditRow {
  actor: string
  customerNo: string
  traceId: string
  decision: string
  outcome?: string
  at: string
}

async function auditRows(): Promise<AuditRow[]> {
  const text = await readFile(auditPath(), 'utf8')
  return text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as AuditRow)
}

after(async () => {
  server.close()
  await shutdownRiskEngine()
  await rm(workDir, { recursive: true, force: true })
})

test('灰度分桶：同一客户号恒定命中，样本比例约 5%', () => {
  assert.equal(grayBucket(HIT), grayBucket(HIT))
  assert.equal(inGrayBucket(HIT), true)
  assert.equal(inGrayBucket(MISS), false)

  let hits = 0
  const total = 1000
  for (let index = 0; index < total; index += 1) {
    if (inGrayBucket(`622202123456${String(100000 + index).slice(0, 6)}`)) hits += 1
  }
  const ratio = hits / total
  assert.ok(ratio >= 0.02 && ratio <= 0.08, `5% 分流比例应在 2%~8%，实际 ${(ratio * 100).toFixed(1)}%`)
})

test('正常路径：白名单 + 灰度命中返回额度区间，审计脱敏且请求标识同值', async () => {
  const result = await post({ customerNo: HIT, productCode: PRODUCT })

  assert.equal(result.status, 200)
  assert.equal(result.body.available, true)
  assert.equal(result.body.customerNo, '6222****0017')
  assert.equal(result.body.productCode, PRODUCT)
  assert.equal(result.body.limitMin, 10000)
  assert.equal(result.body.limitMax, 50000)
  assert.equal(result.body.expireAt, '2026-12-31T23:59:59Z')
  assert.equal(result.body.riskDecisionId, 'risk-demo-1')
  assert.ok(result.requestId && result.requestId.length > 0, '响应头应带 X-Request-Id')

  const row = (await auditRows()).at(-1)
  assert.equal(row?.actor, 'credit-precheck')
  assert.equal(row?.customerNo, '6222****0017')
  assert.equal(row?.traceId, result.requestId)
  assert.equal(row?.decision, 'credit.precheck.limit')
  assert.equal(row?.outcome, 'limit_available')
})

test('非白名单返回 403 CREDIT_NOT_WHITELISTED：灰度未命中与不在白名单各一例', async () => {
  const grayMiss = await post({ customerNo: MISS, productCode: PRODUCT })
  assert.equal(grayMiss.status, 403)
  assert.equal(grayMiss.body.code, 'CREDIT_NOT_WHITELISTED')
  assert.ok(grayMiss.requestId)
  assert.equal((await auditRows()).at(-1)?.outcome, 'not_whitelisted')

  const notListed = await post({ customerNo: HIT_2, productCode: PRODUCT })
  assert.equal(notListed.status, 403)
  assert.equal(notListed.body.code, 'CREDIT_NOT_WHITELISTED')
  assert.equal((await auditRows()).at(-1)?.outcome, 'not_whitelisted')
})

test('参数不对被拒绝，且审计不中断', async () => {
  // 非法入参也照常写审计：18 位客户号按公共规则脱敏，空值/短号统一记 ****。
  const cases: { payload: unknown; masked: string }[] = [
    { payload: { productCode: PRODUCT }, masked: '****' },
    { payload: { customerNo: '62220212345678901', productCode: PRODUCT }, masked: '****' },
    { payload: { customerNo: HIT, productCode: 'UNKNOWN' }, masked: '6222****0017' },
    { payload: '{', masked: '****' },
  ]
  const before = (await auditRows()).length
  for (const item of cases) {
    const result = await post(item.payload)
    assert.equal(result.status, 400, JSON.stringify(item.payload))
    assert.equal(result.body.code, 'INVALID_ARGUMENT')
    assert.ok(result.requestId, '错误响应也应带 X-Request-Id')
  }
  const rows = await auditRows()
  assert.equal(rows.length, before + cases.length)
  assert.deepEqual(rows.slice(-cases.length).map(row => row.outcome), cases.map(() => 'invalid_argument'))
  assert.deepEqual(rows.slice(-cases.length).map(row => row.customerNo), cases.map(item => item.masked))
})

test('灰度开关文件存在时一律按非白名单处理，删除后恢复', async () => {
  await writeFile(graySwitchFile, '')
  try {
    const blocked = await post({ customerNo: HIT, productCode: PRODUCT })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.body.code, 'CREDIT_NOT_WHITELISTED')
    assert.equal((await auditRows()).at(-1)?.outcome, 'not_whitelisted')
  } finally {
    await rm(graySwitchFile, { force: true })
  }

  const recovered = await post({ customerNo: HIT, productCode: PRODUCT })
  assert.equal(recovered.status, 200)
  assert.equal(recovered.body.available, true)
})

test('风控超时：返回 200 + RISK_TIMEOUT/暂不可用，不报服务端错误，审计照写', async () => {
  await writeFile(timeoutMarker, '')
  try {
    const startedAt = Date.now()
    const result = await post({ customerNo: HIT, productCode: PRODUCT })
    const elapsed = Date.now() - startedAt

    assert.equal(result.status, 200)
    assert.equal(result.body.available, false)
    assert.equal(result.body.code, 'RISK_TIMEOUT')
    assert.equal(result.body.message, '暂不可用')
    assert.ok(!('limitMin' in result.body) && !('limitMax' in result.body), '降级响应不返回额度字段')
    assert.ok(elapsed >= 180, `应在 200ms 预算后降级，实际 ${elapsed}ms`)
    assert.equal((await auditRows()).at(-1)?.outcome, 'risk_timeout')
  } finally {
    await rm(timeoutMarker, { force: true })
  }
})

test('审计对账：请求数等于审计行数，且无明文客户号', async () => {
  const rows = await auditRows()
  assert.equal(rows.length, requests)
  assert.ok(rows.every(row => typeof row.traceId === 'string' && row.traceId.length > 0))
  const plain = [HIT, HIT_2, MISS]
  assert.ok(rows.every(row => !plain.includes(row.customerNo)))
  assert.ok(rows.every(row => row.customerNo === '****' || /^\d{4}\*{4}\d{4}$/.test(row.customerNo)))
})

test('withTimeout 在 200ms 预算内以 TimeoutError 结束', async () => {
  const startedAt = Date.now()
  await assert.rejects(
    () => withTimeout(new Promise<void>(() => {}), 200, 'risk engine timeout after 200ms'),
    (error: unknown) => error instanceof TimeoutError,
  )
  const elapsed = Date.now() - startedAt
  assert.ok(elapsed >= 180 && elapsed <= 2000, `超时应在 200ms 附近触发，实际 ${elapsed}ms`)
})
