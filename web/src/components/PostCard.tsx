import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bookmark, Eye, MessageSquare, ThumbsUp } from 'lucide-react'
import type { QnhdPost } from '@/lib/api'
import {
  avatarColor,
  avatarLetter,
  cn,
  formatRelativeTime,
  qnhdImageUrl,
} from '@/lib/utils'
import { Badge, Card } from './ui'

export function PostCard({
  post,
  boardName,
  isFavorited,
  onBeforeNavigate,
  onToggleFavorite,
  onTagClick,
}: {
  post: QnhdPost
  boardName?: string
  isFavorited: boolean
  onBeforeNavigate?: () => void
  onToggleFavorite: (e: React.MouseEvent) => void
  onTagClick?: (tagId: number, tagName: string) => void
}) {
  const [avatarErr, setAvatarErr] = useState(false)
  const isPinned = post.is_top || post.e_tag === 'top'
  const rawAvatar = post.type === 1 ? '' : post.user_info?.avatar || post.avatar || ''
  const avatarSrc = rawAvatar && !avatarErr ? qnhdImageUrl(rawAvatar, 'origin') : ''
  const images = post.image_urls ?? []
  const postHref = `/post/${post.id}`

  return (
    <Card className="group relative flex flex-col gap-3 p-4 transition-all hover:border-foreground/25 hover:shadow-sm">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt=""
              onError={() => setAvatarErr(true)}
              className="size-8 shrink-0 rounded-full object-cover"
            />
          ) : (
            <div
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
              style={{ backgroundColor: avatarColor(post.uid || post.id) }}
            >
              {avatarLetter(post.nickname)}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-medium">{post.nickname || '匿名用户'}</span>
              {post.user_info?.level ? (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  LV{post.user_info.level}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{formatRelativeTime(post.created_at)}</p>
          </div>
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">#MP{post.id}</span>
          <button
            type="button"
            onClick={onToggleFavorite}
            title={isFavorited ? '取消本地收藏' : '加入本地收藏'}
            className={cn(
              'inline-flex size-8 items-center justify-center rounded-full transition-colors cursor-pointer',
              isFavorited
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <Bookmark className={cn('size-4', isFavorited && 'fill-current')} />
          </button>
        </div>
      </div>

      {/* Title & Badges */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {isPinned ? <Badge variant="destructive">置顶</Badge> : null}
          {boardName ? <Badge variant="outline">{boardName}</Badge> : null}
          {post.department?.name ? <Badge variant="secondary">{post.department.name}</Badge> : null}
          {post.tag?.name ? (
            <button
              type="button"
              onClick={(e) => {
                if (!onTagClick || !post.tag?.id) return
                e.preventDefault()
                e.stopPropagation()
                onTagClick(post.tag.id, post.tag.name)
              }}
              className="relative z-10 inline-flex cursor-pointer"
            >
              <Badge variant="secondary" className="hover:bg-accent">
                #{post.tag.name}
              </Badge>
            </button>
          ) : null}
        </div>
        <h3 className="line-clamp-2 text-base font-semibold leading-snug group-hover:text-primary">
          <Link
            to={postHref}
            onClick={onBeforeNavigate}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {post.title || '(无标题)'}
          </Link>
        </h3>
        {post.content ? (
          <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground whitespace-pre-line break-words">
            {post.content}
          </p>
        ) : null}
      </div>

      {/* Image thumbnails */}
      {images.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {images.slice(0, 3).map((img, i) => (
            <div key={i} className="relative size-20 overflow-hidden rounded-lg bg-muted">
              <img
                src={qnhdImageUrl(img, 'thumb')}
                alt=""
                loading="lazy"
                className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              {i === 2 && images.length > 3 ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-semibold text-white">
                  +{images.length - 3}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {/* Footer stats (read-only) */}
      <div className="mt-auto flex items-center justify-between border-t border-border/60 pt-2.5 text-xs text-muted-foreground">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="size-3.5" />
            {post.comment_count ?? 0}
          </span>
          <span className="inline-flex items-center gap-1">
            <ThumbsUp className="size-3.5" />
            {post.like_count ?? 0}
          </span>
        </div>
        <span className="inline-flex items-center gap-1">
          <Eye className="size-3.5" />
          {post.visit_count ?? 0} 次浏览
        </span>
      </div>
    </Card>
  )
}
