import { describe, expect, it } from 'vitest'
import { applyTaskConfig } from '../src/tasks/catalog'
import {
  OTHER_SIGN_IN_METHODS_PATTERN,
  PASSWORD_SIGN_IN_METHOD_PATTERN,
  parseAvailablePointsFromText,
  parseRewardsProgress,
} from '../src/tasks/live-runtime'

describe('浏览器运行器：从 Rewards 面板读取可用积分', () => {
  it('解析新版中文面板的「可用积分」文本', () => {
    expect(parseAvailablePointsFromText('首页\n可用积分\n\n24,985\n\n兑换\n\n可领取\n\n0\n\n领取')).toBe(24985)
    expect(parseAvailablePointsFromText('可用积分：1,234')).toBe(1234)
    expect(parseAvailablePointsFromText('可用积分 0')).toBe(0)
  })

  it('解析英文面板，并忽略与积分无关的数字', () => {
    expect(parseAvailablePointsFromText('Available points\n\n12,345\nRedeem')).toBe(12345)
    expect(parseAvailablePointsFromText('Your progress\n15 days\n2,100 points')).toBeNull()
  })

  it('未登录页面或异常文本返回 null', () => {
    expect(parseAvailablePointsFromText('登录 使用你的 Microsoft 帐户')).toBeNull()
    expect(parseAvailablePointsFromText('可用积分\n暂无')).toBeNull()
    expect(parseAvailablePointsFromText('')).toBeNull()
  })
})

describe('浏览器运行器：新版 Rewards 连续打卡进度', () => {
  it('解析必应搜索、每日活动与移动应用签到进度', () => {
    const text = [
      '连续打卡任务',
      '必应搜索连续打卡 已完成连续打卡 2 天，共 7 天。完成下一天即可赚取 3 积分。搜索: 1/1',
      '每日连续打卡活动 已完成连续打卡 0 天，共 7 天。完成下一天即可赚取 30 积分。活动: 0/3',
      '必应应用连续打卡 已完成连续打卡 0 天，共 7 天。完成下一天即可赚取 5 积分。签到: 0/1',
      '日常任务 15/40 嘻哈的根源 +15 自然奇观 15已完成',
    ].join('\n')
    expect(parseRewardsProgress(text)).toEqual({
      search: { done: 1, total: 1 },
      daily: { done: 0, total: 3 },
      mobile: { done: 0, total: 1 },
      dailyTasks: { done: 15, total: 40 },
    })
    expect(parseRewardsProgress('登录后查看奖励')).toEqual({})
  })

  it('把旧版搜索默认配置迁移为每天 1 次，并保留用户自定义次数', () => {
    expect(applyTaskConfig('rewards.search', { desktopCount: 30, mobileCount: 20, pauseSeconds: 3 })).toEqual({
      desktopCount: 1,
    })
    expect(
      applyTaskConfig('rewards.search', { desktopCount: 30, mobileCount: 20, pauseSeconds: 3 }, { desktopCount: 5 }),
    ).toEqual({ desktopCount: 5 })
    expect(applyTaskConfig('rewards.search', { desktopCount: 35, mobileCount: 20, pauseSeconds: 4 })).toEqual({
      desktopCount: 35,
    })
  })
})

describe('浏览器运行器：GitHub 联合登录页改用密码登录', () => {
  it('识别「其他登录方法」入口，且不会误点 GitHub 登录或下一步', () => {
    expect(OTHER_SIGN_IN_METHODS_PATTERN.test('其他登录方法')).toBe(true)
    expect(OTHER_SIGN_IN_METHODS_PATTERN.test('Other sign-in options')).toBe(true)
    expect(OTHER_SIGN_IN_METHODS_PATTERN.test('使用 GitHub 登录')).toBe(false)
    expect(OTHER_SIGN_IN_METHODS_PATTERN.test('下一步')).toBe(false)
  })

  it('只选择「使用密码」，不会误选使用 GitHub 或通行密钥登录', () => {
    expect(PASSWORD_SIGN_IN_METHOD_PATTERN.test('使用密码')).toBe(true)
    expect(PASSWORD_SIGN_IN_METHOD_PATTERN.test('使用你的密码')).toBe(true)
    expect(PASSWORD_SIGN_IN_METHOD_PATTERN.test('Use your password')).toBe(true)
    expect(PASSWORD_SIGN_IN_METHOD_PATTERN.test('使用 GitHub 登录')).toBe(false)
    expect(PASSWORD_SIGN_IN_METHOD_PATTERN.test('使用人脸、指纹、PIN 或安全密钥')).toBe(false)
  })
})
