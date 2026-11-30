const MASK = '****'
const CUSTOMER_NO_PATTERN = /^\d{18}$/

/**
 * 18 位客户号：保留前 4 位与后 4 位。
 * 空值、空串、短号等非 18 位输入一律返回 ****：不抛错（保证审计不中断）、不泄露原文。
 */
export function maskCustomerNo(value: string | null | undefined): string {
  if (typeof value !== 'string' || !CUSTOMER_NO_PATTERN.test(value)) return MASK
  return `${value.slice(0, 4)}${MASK}${value.slice(-4)}`
}
