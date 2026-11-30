import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { sleep, TimeoutError, withTimeout } from '../http/timeout.ts'
import { isRiskTimeoutForced } from '../precheck/switches.ts'

/** 风控查询预算：超过 200ms 由调用方降级为 RISK_TIMEOUT。 */
export const RISK_TIMEOUT_MS = 200
/** 引擎进程启动/握手预算，不计入单次查询的 200ms。 */
const RISK_ENGINE_STARTUP_MS = 5_000

const RISK_ENGINE_ENTRY = fileURLToPath(new URL('../../mcp/risk-engine-mcp/server.mjs', import.meta.url))

export interface RiskQuote {
  limitMin: number
  limitMax: number
  expireAt: string
  decisionId: string
}

export class RiskTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RiskTimeoutError'
  }
}

export class RiskEngineError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RiskEngineError'
  }
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

interface Connection {
  child: ChildProcessWithoutNullStreams
  pending: Map<number, PendingCall>
  nextId: number
}

let connected: Promise<Connection> | null = null

function send(connection: Connection, message: unknown): void {
  connection.child.stdin.write(`${JSON.stringify(message)}\n`)
}

function request(connection: Connection, method: string, params: unknown): Promise<unknown> {
  const id = connection.nextId++
  const response = new Promise<unknown>((resolve, reject) => {
    connection.pending.set(id, { resolve, reject })
  })
  send(connection, { jsonrpc: '2.0', id, method, params })
  return response
}

function failAll(connection: Connection, error: Error): void {
  for (const call of connection.pending.values()) call.reject(error)
  connection.pending.clear()
  connected = null
}

async function connect(): Promise<Connection> {
  const child = spawn(process.execPath, [RISK_ENGINE_ENTRY], { stdio: ['pipe', 'pipe', 'pipe'] })
  const connection: Connection = { child, pending: new Map(), nextId: 1 }

  createInterface({ input: child.stdout }).on('line', line => {
    let message: { id?: unknown; result?: unknown; error?: { message?: string } }
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (typeof message.id !== 'number') return
    const call = connection.pending.get(message.id)
    if (!call) return
    connection.pending.delete(message.id)
    if (message.error) call.reject(new RiskEngineError(message.error.message ?? '风控引擎返回错误'))
    else call.resolve(message.result)
  })

  child.stderr.on('data', chunk => console.error(`[risk-engine] ${String(chunk).trimEnd()}`))
  child.on('error', error => failAll(connection, new RiskEngineError(String(error))))
  child.on('exit', () => failAll(connection, new RiskEngineError('风控引擎进程已退出')))

  await withTimeout(
    request(connection, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'credit-core', version: '1.0.0' },
    }),
    RISK_ENGINE_STARTUP_MS,
    '风控引擎启动超时',
  )
  send(connection, { jsonrpc: '2.0', method: 'notifications/initialized' })
  return connection
}

function getConnection(): Promise<Connection> {
  if (!connected) {
    connected = connect().catch(error => {
      connected = null
      throw error
    })
  }
  return connected
}

async function callTool(name: string, args: Record<string, unknown>): Promise<string> {
  const connection = await getConnection()
  const result = (await request(connection, 'tools/call', { name, arguments: args })) as {
    content?: { type?: string; text?: string }[]
    isError?: boolean
  }
  const text = result?.content?.find(item => typeof item?.text === 'string')?.text
  if (result?.isError) throw new RiskEngineError(text ?? '风控引擎调用失败')
  if (typeof text !== 'string' || text.length === 0) throw new RiskEngineError('风控引擎返回内容为空')
  return text
}

function parseQuote(text: string): RiskQuote {
  const payload = JSON.parse(text) as Partial<RiskQuote>
  const { limitMin, limitMax, expireAt, decisionId } = payload
  if (typeof limitMin !== 'number' || typeof limitMax !== 'number') throw new RiskEngineError('风控额度字段缺失')
  if (typeof expireAt !== 'string' || typeof decisionId !== 'string') throw new RiskEngineError('风控有效期/决策号字段缺失')
  return { limitMin, limitMax, expireAt, decisionId }
}

/** 只读调用风控引擎；单次查询超过 RISK_TIMEOUT_MS 抛 RiskTimeoutError，不改规则。 */
export async function queryRiskQuote(customerNo: string, productCode: string): Promise<RiskQuote> {
  const forced = await isRiskTimeoutForced()
  // 本地验证开关：模拟引擎在预算内不返回，走与真实超时完全相同的 race 分支。
  const source: Promise<string | null> = forced
    ? sleep(RISK_TIMEOUT_MS + 50).then(() => null)
    : callTool('risk_quote', { customerNo, productCode })

  let text: string | null
  try {
    text = await withTimeout(source, RISK_TIMEOUT_MS, `risk engine timeout after ${RISK_TIMEOUT_MS}ms`)
  } catch (error) {
    if (error instanceof TimeoutError) throw new RiskTimeoutError(error.message)
    throw error
  }
  if (text === null) throw new RiskTimeoutError(`risk engine timeout after ${RISK_TIMEOUT_MS}ms`)
  return parseQuote(text)
}

/** 测试/关服时释放引擎子进程。 */
export async function shutdownRiskEngine(): Promise<void> {
  const pending = connected
  connected = null
  if (!pending) return
  const connection = await pending.catch(() => null)
  connection?.child.kill()
}
