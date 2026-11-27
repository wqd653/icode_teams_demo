import { mkdir, rm, writeFile } from 'node:fs/promises'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8787'
const endpoint = `${base}/api/v1/credit/precheck/limit`

async function post(body) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, requestId: response.headers.get('x-request-id'), body: await response.text() }
}

function show(name, result) {
  console.log(`\n[${name}] status=${result.status} X-Request-Id=${result.requestId ?? '(缺失)'}`)
  console.log(result.body)
}

await mkdir('.runtime', { recursive: true })

show('正常', await post({ customerNo: '622202123456789012', productCode: 'CONSUMER_LOAN' }))

await writeFile('.runtime/risk-timeout', '')
show('超时降级', await post({ customerNo: '622202123456789012', productCode: 'CONSUMER_LOAN' }))
await rm('.runtime/risk-timeout', { force: true })

show('非法入参', await post({ productCode: 'UNKNOWN' }))
