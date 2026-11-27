export interface RouteResult {
  status: number
  body: unknown
  headers?: Record<string, string>
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): RouteResult => ({ status, body, headers })
