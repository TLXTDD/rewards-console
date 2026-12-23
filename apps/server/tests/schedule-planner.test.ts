import { describe, expect, it } from 'vitest'
import {
  planAccountRuns,
  randomWindowMinutesFromSeconds,
  randomWindowSecondsFromMinutes,
} from '../src/services/schedule-planner'

describe('计划随机错峰时间规划', () => {
  it('把分钟转换为整秒，并允许 0 表示关闭随机', () => {
    expect(randomWindowSecondsFromMinutes(undefined)).toBe(1800)
    expect(randomWindowSecondsFromMinutes(30)).toBe(1800)
    expect(randomWindowSecondsFromMinutes(0)).toBe(0)
    expect(randomWindowSecondsFromMinutes(0.05)).toBe(3)
    expect(randomWindowSecondsFromMinutes(999)).toBe(10800)
    expect(randomWindowMinutesFromSeconds(3)).toBe(0.05)
    expect(randomWindowMinutesFromSeconds(1800)).toBe(30)
  })

  it('同一批账号分到不同的随机时间，且结果确定、可预览', () => {
    const base = new Date('2026-12-24T00:00:00.000Z')
    const ids = ['acc_a', 'acc_b', 'acc_c']
    const first = planAccountRuns('seed-1', base, ids, 1800)
    const second = planAccountRuns('seed-1', base, ids, 1800)
    expect(first).toEqual(second)
    expect(first.map((item) => item.accountId).sort()).toEqual([...ids].sort())
    expect(first.every((item) => item.offsetSeconds >= 0 && item.offsetSeconds <= 1800)).toBe(true)
    expect(new Set(first.map((item) => item.offsetSeconds)).size).toBe(ids.length)
    expect([...first].sort((a, b) => a.offsetSeconds - b.offsetSeconds)).toEqual(first)
    for (const item of first) {
      expect(item.runAt).toBe(new Date(base.getTime() + item.offsetSeconds * 1000).toISOString())
    }
    // 毫秒被归一到秒，预览和实际触发使用同一基准。
    const shifted = planAccountRuns('seed-1', new Date(base.getTime() + 432), ids, 1800)
    expect(shifted).toEqual(first)
  })

  it('不同日期批次重新随机，关闭窗口时全部在基准时间触发', () => {
    const dayOne = planAccountRuns('seed-1', new Date('2026-12-24T00:00:00Z'), ['acc_a', 'acc_b'], 1800)
    const dayTwo = planAccountRuns('seed-1', new Date('2026-12-25T00:00:00Z'), ['acc_a', 'acc_b'], 1800)
    expect(dayOne.map((item) => item.offsetSeconds)).not.toEqual(dayTwo.map((item) => item.offsetSeconds))

    const off = planAccountRuns('seed-1', new Date('2026-12-24T00:00:00Z'), ['acc_a', 'acc_b'], 0)
    expect(off.map((item) => item.offsetSeconds)).toEqual([0, 0])
    expect(off.every((item) => item.runAt === '2026-12-24T00:00:00.000Z')).toBe(true)
  })

  it('一分钟窗口内多个账号仍有互不相同的秒级偏移', () => {
    const plans = planAccountRuns(
      'seed-many',
      new Date('2026-12-24T00:00:00Z'),
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      60,
    )
    expect(plans).toHaveLength(8)
    expect(new Set(plans.map((item) => item.offsetSeconds)).size).toBe(8)
    expect(Math.max(...plans.map((item) => item.offsetSeconds))).toBeLessThanOrEqual(60)
  })
})
