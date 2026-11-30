import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maskCustomerNo } from '../src/audit/mask.ts'

test('空值：null / undefined 不抛错，返回 ****', () => {
  assert.equal(maskCustomerNo(null), '****')
  assert.equal(maskCustomerNo(undefined), '****')
})

test('空串：返回 ****', () => {
  assert.equal(maskCustomerNo(''), '****')
})

test('短号：返回 ****，不泄露原文', () => {
  for (const short of ['1', '1234', '62220212345678901']) {
    const masked = maskCustomerNo(short)
    assert.equal(masked, '****', short)
    assert.ok(!masked.includes(short), `脱敏结果不应包含原文：${short}`)
  }
})

test('18 位客户号：保留前 4 位与后 4 位，不泄露原文', () => {
  const masked = maskCustomerNo('622202123456789012')
  assert.equal(masked, '6222****9012')
  assert.ok(!masked.includes('622202123456789012'))
})
