import { createInterface } from 'node:readline'

const tools = [
  {
    name: 'risk_quote',
    description: '查询客户在指定产品下的预授信额度区间（模拟风控引擎）',
    inputSchema: {
      type: 'object',
      properties: { customerNo: { type: 'string' }, productCode: { type: 'string' } },
      required: ['customerNo', 'productCode'],
    },
  },
  {
    name: 'risk_timeout',
    description: '模拟风控引擎 200ms 超时，用于验证降级语义',
    inputSchema: { type: 'object', properties: {} },
  },
]

const send = (id, result, error) => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...(error ? { error } : { result }) })}\n`)
}

createInterface({ input: process.stdin }).on('line', line => {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  const { id, method, params } = message
  if (method === 'initialize') {
    return send(id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'risk-engine-mcp', version: '1.0.0' },
    })
  }
  if (method === 'notifications/initialized') return
  if (method === 'tools/list') return send(id, { tools })
  if (method === 'tools/call') {
    if (params?.name === 'risk_quote') {
      return send(id, {
        content: [{
          type: 'text',
          text: JSON.stringify({ limitMin: 10000, limitMax: 50000, expireAt: '2026-12-31T23:59:59Z', decisionId: 'risk-demo-1' }),
        }],
      })
    }
    if (params?.name === 'risk_timeout') {
      return send(id, { content: [{ type: 'text', text: 'risk engine timeout after 200ms' }], isError: true })
    }
    return send(id, undefined, { code: -32602, message: `unknown tool ${params?.name}` })
  }
  if (id !== undefined) send(id, undefined, { code: -32601, message: `unknown method ${method}` })
})
