import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AppLanguage } from '@rewards-console/contracts'
import { api } from '../lib/api'
import {
  detectInitialLanguage,
  persistLanguage,
  setI18nLanguage,
  translate,
  type TranslationVars,
} from './core'

export * from './core'

export interface I18nContextValue {
  language: AppLanguage
  /** 仅切换本地界面语言并写入 localStorage；登录页使用。 */
  setLanguage: (language: AppLanguage) => void
  t: (source: string, vars?: TranslationVars) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children, initialLanguage }: { children: ReactNode; initialLanguage?: AppLanguage }) {
  const [language, setLanguageState] = useState<AppLanguage>(() => {
    const initial = initialLanguage ?? detectInitialLanguage()
    setI18nLanguage(initial)
    return initial
  })

  useEffect(() => {
    setI18nLanguage(language)
  }, [language])

  const setLanguage = useCallback((next: AppLanguage) => {
    setI18nLanguage(next)
    persistLanguage(next)
    setLanguageState(next)
  }, [])

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      t: (source, vars) => translate(language, source, vars),
    }),
    [language, setLanguage],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext)
  if (!context) throw new Error('useI18n 必须在 I18nProvider 内使用')
  return context
}

/**
 * 切换界面语言并同步到服务端 app_settings.language。
 * 乐观切换本地语言；PATCH 成功后刷新查询（任务目录、运行/步骤名等由服务端按新语言生成），
 * 失败则回滚到之前的语言并抛出错误，由调用方展示 toast。
 */
export function useLanguageSwitcher() {
  const { language, setLanguage } = useI18n()
  const queryClient = useQueryClient()

  const switchLanguage = useCallback(
    async (next: AppLanguage, options: { syncServer?: boolean; invalidate?: boolean } = {}): Promise<void> => {
      if (next === language) return
      const previous = language
      setLanguage(next)
      if (options.syncServer === false) return
      try {
        await api.patch('/api/settings', { language: next })
        if (options.invalidate !== false) {
          await queryClient.invalidateQueries({ queryKey: ['tasks'] })
          await queryClient.invalidateQueries()
        }
      } catch (error) {
        setLanguage(previous)
        throw error
      }
    },
    [language, queryClient, setLanguage],
  )

  return { language, switchLanguage }
}
