/** 18 位客户号：保留前 4 位与后 4 位。 */
export function maskCustomerNo(value: string): string {
  return `${value.slice(0, 4)}****${value.slice(-4)}`
}
