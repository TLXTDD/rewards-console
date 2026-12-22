import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { EmptyState } from '../components/ui'

export function NotFoundPage() {
  return (
    <div className="page-stack">
      <div className="card">
        <EmptyState
          icon={<Compass size={26} aria-hidden="true" />}
          title="这一页不在路线里"
          description="地址可能写错了，或者页面已经被移走。回到概览，继续看账号和任务。"
          action={
            <Link to="/" className="btn btn-primary btn-md">
              返回概览
            </Link>
          }
        />
      </div>
    </div>
  )
}
