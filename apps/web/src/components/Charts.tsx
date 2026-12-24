import { useId, useMemo, useState, type PointerEvent } from 'react'
import type { PointsSeriesPoint } from '@rewards-console/contracts'
import { useI18n } from '../i18n'
import { cn } from '../lib/cn'
import { dateLabel, dayMonthLabel, formatNumber } from '../lib/format'
import { EmptyState } from './ui'

const WIDTH = 760
const HEIGHT = 250
const PAD_Y = 20
const PAD_X = 6

interface ChartPoint {
  x: number
  y: number
}

function smoothLine(points: ChartPoint[]): string {
  if (points.length === 0) return ''
  const first = points[0]!
  if (points.length === 1) return `M ${first.x} ${first.y}`
  let path = `M ${first.x} ${first.y}`
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!
    const current = points[index]!
    const middleX = (previous.x + current.x) / 2
    path += ` C ${middleX} ${previous.y}, ${middleX} ${current.y}, ${current.x} ${current.y}`
  }
  return path
}

export function TrendChart({
  data,
  className,
  height,
}: {
  data: PointsSeriesPoint[]
  className?: string
  height?: number
}) {
  const gradientId = useId().replace(/:/g, '')
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const { t } = useI18n()

  const geometry = useMemo(() => {
    if (data.length === 0) return null
    const values = data.map((point) => point.total)
    const rawMin = Math.min(...values)
    const rawMax = Math.max(...values)
    const spread = rawMax - rawMin || Math.max(1, Math.abs(rawMax) * 0.04)
    const min = Math.max(0, rawMin - spread * 0.18)
    const max = rawMax + spread * 0.18
    const usableHeight = HEIGHT - PAD_Y * 2
    const usableWidth = WIDTH - PAD_X * 2
    const points: ChartPoint[] = data.map((point, index) => {
      const ratio = data.length === 1 ? 0.5 : index / (data.length - 1)
      const x = PAD_X + ratio * usableWidth
      const y = HEIGHT - PAD_Y - ((point.total - min) / (max - min || 1)) * usableHeight
      return { x, y }
    })
    return { points, line: smoothLine(points) }
  }, [data])

  if (data.length === 0 || !geometry) {
    return (
      <EmptyState
        className="chart-empty"
        title={t('还没有积分趋势')}
        description={t('运行账号任务后，这里会按每次运行的积分快照自动生成走势。')}
      />
    )
  }

  const { points, line } = geometry
  const lastPoint = points[points.length - 1]!
  const firstPoint = points[0]!
  const area = `${line} L ${lastPoint.x} ${HEIGHT - PAD_Y} L ${firstPoint.x} ${HEIGHT - PAD_Y} Z`

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (bounds.width <= 0) return
    const relative = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    setHoverIndex(data.length === 1 ? 0 : Math.round(relative * (data.length - 1)))
  }

  const labelIndexes = Array.from(
    new Set([0, Math.floor((data.length - 1) / 3), Math.floor(((data.length - 1) * 2) / 3), data.length - 3, data.length - 1].filter((value) => value >= 0 && value < data.length)),
  ).sort((a, b) => a - b)
  const axisLabels = data.length <= 7 ? data.map((point) => point.date) : labelIndexes.map((index) => data[index]!.date)
  const hovered = hoverIndex !== null ? data[hoverIndex] : null
  const hoveredPoint = hoverIndex !== null ? points[hoverIndex] : null

  return (
    <div className={cn('trend-chart', className)} style={height ? { height } : undefined}>
      <div
        className="trend-plot"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIndex(null)}
        role="img"
        aria-label={t('积分趋势：{count} 个数据点，从 {from} 到 {to}', {
          count: data.length,
          from: formatNumber(data[0]!.total),
          to: formatNumber(data[data.length - 1]!.total),
        })}
      >
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="trend-svg" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5a9f6b" stopOpacity="0.28" />
              <stop offset="82%" stopColor="#5a9f6b" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {[0.22, 0.5, 0.78].map((ratio) => (
            <line
              key={ratio}
              x1={PAD_X}
              x2={WIDTH - PAD_X}
              y1={PAD_Y + (HEIGHT - PAD_Y * 2) * ratio}
              y2={PAD_Y + (HEIGHT - PAD_Y * 2) * ratio}
              stroke="var(--chart-grid)"
              strokeWidth="1"
              strokeDasharray="4 7"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={area} fill={`url(#${gradientId})`} />
          <path
            d={line}
            fill="none"
            stroke="var(--chart-line)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {hoveredPoint ? (
            <>
              <line
                x1={hoveredPoint.x}
                x2={hoveredPoint.x}
                y1={PAD_Y}
                y2={HEIGHT - PAD_Y}
                stroke="var(--chart-line)"
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="4 5"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={hoveredPoint.x} cy={hoveredPoint.y} r="5" fill="var(--chart-line)" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </>
          ) : (
            <circle cx={lastPoint.x} cy={lastPoint.y} r="4" fill="var(--chart-line)" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {hovered && hoveredPoint ? (
          <div
            className="trend-tooltip"
            style={{
              left: `${(hoveredPoint.x / WIDTH) * 100}%`,
              top: `${(hoveredPoint.y / HEIGHT) * 100}%`,
            }}
          >
            <span>{dayMonthLabel(hovered.date)}</span>
            <strong>{formatNumber(hovered.total)}</strong>
          </div>
        ) : null}
      </div>
      <div className="chart-axis" aria-hidden="true">
        {axisLabels.map((day) => (
          <span key={day}>{dateLabel(day)}</span>
        ))}
      </div>
    </div>
  )
}

export function Sparkline({
  values,
  tone = 'green',
  className,
}: {
  values: number[]
  tone?: 'green' | 'lime' | 'ink'
  className?: string
}) {
  if (values.length === 0) {
    return (
      <svg className={cn('sparkline', className)} viewBox="0 0 120 36" preserveAspectRatio="none" aria-hidden="true">
        <line x1="2" y1="26" x2="118" y2="26" stroke="currentColor" strokeOpacity="0.22" strokeDasharray="3 5" strokeWidth="1.5" />
      </svg>
    )
  }
  const min = Math.min(...values)
  const max = Math.max(...values)
  const spread = max - min || 1
  const points = values.map((value, index) => ({
    x: values.length === 1 ? 60 : 3 + (index / (values.length - 1)) * 114,
    y: 30 - ((value - min) / spread) * 24,
  }))
  const line = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ')
  return (
    <svg className={cn('sparkline', `sparkline-${tone}`, className)} viewBox="0 0 120 36" preserveAspectRatio="none" aria-hidden="true">
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
