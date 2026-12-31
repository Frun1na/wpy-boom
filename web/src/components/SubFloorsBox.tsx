import { useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui'
import type { QnhdFloor } from '@/lib/api'
import { cn, qnhdImageUrl } from '@/lib/utils'

export function getArchivedSubFloors(
  snapshot: Record<string, unknown> | undefined | null,
): QnhdFloor[] {
  if (!snapshot || typeof snapshot !== 'object') return []
  const raw = (snapshot as { sub_floors?: unknown }).sub_floors
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is QnhdFloor => Boolean(item) && typeof item === 'object')
}

export function SubFloorsBox({
  items,
  onPreview,
  initialLimit,
  compact = false,
  footer,
  className,
}: {
  items: QnhdFloor[]
  onPreview: (url: string) => void
  initialLimit?: number
  compact?: boolean
  footer?: ReactNode
  className?: string
}) {
  const [expanded, setExpanded] = useState(false)

  if (items.length === 0 && !footer) return null

  const canCollapse = typeof initialLimit === 'number' && items.length > initialLimit
  const visibleItems = canCollapse && !expanded ? items.slice(0, initialLimit) : items

  return (
    <div className={cn('space-y-2 rounded-lg bg-muted/60 p-3 text-xs', className)}>
      {visibleItems.map((sub, idx) => {
        const imgSrc = sub.image_url ? qnhdImageUrl(sub.image_url, 'origin') : ''
        const text = (sub.content || '').trim()
        return (
          <div key={sub.id ?? idx} className="space-y-1.5 leading-relaxed">
            <div className="min-w-0 break-words">
              <span className="font-semibold text-foreground">{sub.nickname || '匿名'}</span>
              {sub.is_owner ? (
                <Badge variant="default" className="ml-1 px-1 py-0 text-[10px]">
                  楼主
                </Badge>
              ) : null}
              {sub.reply_to_name ? (
                <span className="text-muted-foreground"> 回复 {sub.reply_to_name}</span>
              ) : null}
              <span className="text-muted-foreground">：</span>
              {text ? <span className="whitespace-pre-wrap">{sub.content}</span> : null}
            </div>

            {imgSrc ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  onPreview(imgSrc)
                }}
                className="relative z-10 block w-fit overflow-hidden rounded-lg bg-background/60 cursor-pointer"
              >
                <img
                  src={imgSrc}
                  alt="回复图片"
                  loading="lazy"
                  className={cn(
                    compact ? 'max-h-32' : 'max-h-44',
                    'rounded-lg object-cover transition-opacity hover:opacity-90',
                  )}
                />
              </button>
            ) : null}
          </div>
        )
      })}

      {canCollapse ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setExpanded((v) => !v)
          }}
          className="relative z-10 pt-0.5 text-xs font-medium text-primary hover:underline cursor-pointer"
        >
          {expanded ? '收起回复' : `展开全部 ${items.length} 条回复`}
        </button>
      ) : null}

      {footer}
    </div>
  )
}
