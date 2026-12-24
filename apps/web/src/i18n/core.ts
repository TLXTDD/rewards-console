import type { AppLanguage } from '@rewards-console/contracts'
import { EN_COMMON } from './en-common'
import { EN_COMPONENTS } from './en-components'
import { EN_PAGES } from './en-pages'

export type TranslationVars = Record<string, string | number>

/** 英文词典值：字符串，或按 `{count}` 为 1 / 其它选择的单复数形式。 */
export type EnglishEntry = string | { one: string; other: string }

export const LANGUAGE_STORAGE_KEY = 'rewards-console.language'

export const LANGUAGE_OPTIONS: { value: AppLanguage; label: string; shortLabel: string }[] = [
  { value: 'zh-CN', label: '简体中文', shortLabel: '中文' },
  { value: 'en-US', label: 'English', shortLabel: 'EN' },
]

export const LANGUAGE_LABELS: Record<AppLanguage, string> = {
  'zh-CN': '简体中文',
  'en-US': 'English',
}

/**
 * UI 词典：key 是中文原文（含 `{name}` 占位符），value 是英文译文。
 * 中文模式直接返回原文，无需中文词典；英文缺失时回退中文，并记录到 missingEnglish。
 */
const EN: Record<string, EnglishEntry> = {
  ...EN_COMMON,
  ...EN_COMPONENTS,
  ...EN_PAGES,
}

export const missingEnglish = new Set<string>()

let currentLanguage: AppLanguage = 'zh-CN'

export function isAppLanguage(value: unknown): value is AppLanguage {
  return value === 'zh-CN' || value === 'en-US'
}

export function getI18nLanguage(): AppLanguage {
  return currentLanguage
}

export function setI18nLanguage(language: AppLanguage): void {
  currentLanguage = language
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language
  }
}

export function readStoredLanguage(): AppLanguage | null {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    return isAppLanguage(stored) ? stored : null
  } catch {
    return null
  }
}

export function persistLanguage(language: AppLanguage): void {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    // 私密模式 / 禁用 storage 时仍允许切换，只是不记忆。
  }
}

/** 未登录时：优先上次选择，其次浏览器语言；非中文浏览器默认英文。 */
export function detectInitialLanguage(): AppLanguage {
  const stored = readStoredLanguage()
  if (stored) return stored
  if (typeof navigator !== 'undefined') {
    const browser = (navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase()
    if (browser && !browser.startsWith('zh')) return 'en-US'
  }
  return 'zh-CN'
}

function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key]
    return value === undefined ? match : String(value)
  })
}

export function translate(language: AppLanguage, source: string, vars?: TranslationVars): string {
  let template = source
  if (language === 'en-US') {
    const english = EN[source]
    if (english === undefined) {
      missingEnglish.add(source)
    } else if (typeof english === 'string') {
      template = english
    } else {
      template = Number(vars?.count) === 1 ? english.one : english.other
    }
  }
  return interpolate(template, vars)
}

/** 非组件环境 / 已订阅 useI18n 的组件内使用的全局翻译函数。 */
export function t(source: string, vars?: TranslationVars): string {
  return translate(currentLanguage, source, vars)
}

export function hasEnglish(source: string): boolean {
  return Object.prototype.hasOwnProperty.call(EN, source)
}

export function englishDictionary(): Readonly<Record<string, EnglishEntry>> {
  return EN
}
