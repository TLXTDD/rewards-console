import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { EmptyState } from '../components/ui'
import { useI18n } from '../i18n'

export function NotFoundPage() {
  const { t } = useI18n()
  return (
    <div className="page-stack">
      <div className="card">
        <EmptyState
          icon={<Compass size={26} aria-hidden="true" />}
          title={t('这一页不在路线里')}
          description={t('地址可能写错了，或者页面已经被移走。回到概览，继续看账号和任务。')}
          action={
            <Link to="/" className="btn btn-primary btn-md">
              {t('返回概览')}
            </Link>
          }
        />
      </div>
    </div>
  )
}
