#!/usr/bin/env node
// 只要本次改动涉及业务路由，就验证脱敏函数对空值/短号的处理。
import { execFileSync } from 'node:child_process'

const staged = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' })
  .split('\n').map(line => line.trim()).filter(Boolean)
const hasHead = (() => {
  try {
    execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()
if (!hasHead) {
  console.log('audit-safety: 初始提交（main 骨架），跳过')
  process.exit(0)
}

const touched = staged.filter(file => /^src\/routes\//.test(file.replace(/\\/g, '/')))
if (touched.length === 0) {
  console.log('audit-safety: 本次改动未涉及业务路由，跳过')
  process.exit(0)
}

const { maskCustomerNo } = await import(new URL('../src/audit/mask.ts', import.meta.url).href)
const cases = [null, undefined, '', '1234', '622202123456789012']
for (const value of cases) {
  let masked
  try {
    masked = maskCustomerNo(value)
  } catch (error) {
    console.error(`audit-safety: maskCustomerNo(${JSON.stringify(value)}) 抛出异常：${error.message}`)
    console.error('审计写入在非法入参/空值路径会中断，先修复 src/audit/mask.ts')
    process.exit(1)
  }
  if (typeof masked !== 'string' || masked.length === 0) {
    console.error(`audit-safety: maskCustomerNo(${JSON.stringify(value)}) 未返回字符串`)
    process.exit(1)
  }
  if (value && masked.includes(value)) {
    console.error(`audit-safety: 客户号 ${value} 未被脱敏`)
    process.exit(1)
  }
}
console.log(`audit-safety: 通过（${touched.length} 个路由文件改动，${cases.length} 个脱敏用例）`)
