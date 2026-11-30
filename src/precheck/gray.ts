import { createHash } from 'node:crypto'

/** 灰度比例：客户号哈希落桶 < GRAY_PERCENT 才进入额度查询。 */
export const GRAY_PERCENT = 5

/** sha256(customerNo) 前 8 字节转无符号整数 mod 100，同一客户号恒定命中，无需落库。 */
export function grayBucket(customerNo: string): number {
  const hash = createHash('sha256').update(customerNo, 'utf8').digest()
  return Number(hash.readBigUInt64BE(0) % 100n)
}

export function inGrayBucket(customerNo: string): boolean {
  return grayBucket(customerNo) < GRAY_PERCENT
}
