import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  Bookmark,
  Building2,
  Eye,
  HardDrive,
  LoaderCircle,
  MessageSquare,
  ThumbsUp,
} from 'lucide-react'
import { ImageLightbox } from '@/components/ImageLightbox'
import { AppPage } from '@/components/Layout'
import { Badge, Button, Card, EmptyState, PaginationBar, Separator } from '@/components/ui'
import { useFavorites } from '@/hooks/useFavorites'
import { api, type QnhdFloor } from '@/lib/api'
import {
  avatarColor,
  avatarLetter,
  cn,
  formatDateTime,
  formatRelativeTime,
  qnhdImageUrl,
} from '@/lib/utils'

export function PostDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const postId = Number(id)

  const { isFavorited, toggleQnhd, isBusy } = useFavorites()
  const [floorPage, setFloorPage] = useState(1)
  const [sortOrder, setSortOrder] = useState<0 | 1>(0) // 0 最新, 1 最热
  const [onlyOwner, setOnlyOwner] = useState<0 | 1>(0)
  const [lightboxImages, setLightboxImages] = useState<string[]>([])
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [avatarErr, setAvatarErr] = useState(false)

  // Always start detail view from the top of the page when entering a post
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    setFloorPage(1)
    setAvatarErr(false)
  }, [postId])

  const postQuery = useQuery({
    queryKey: ['forum-post', postId],
    queryFn: () => api.getForumPost(postId),
    enabled: Number.isFinite(postId) && postId > 0,
    staleTime: 60_000,
    retry: false,
  })

  const post = postQuery.data?.post ?? null
  const isOfflineSnapshot = postQuery.data?.offlineSnapshot ?? false

  const officialQuery = useQuery({
    queryKey: ['forum-official-replies', postId],
    queryFn: () => api.getOfficialReplies(postId),
    enabled: !!post && !isOfflineSnapshot,
    staleTime: 60_000,
    retry: false,
  })

  const floorsQuery = useQuery({
    queryKey: ['forum-floors', postId, floorPage, sortOrder, onlyOwner],
    queryFn: () =>
      api.getForumFloors(postId, {
        page: floorPage,
        order: sortOrder,
        onlyOwner,
      }),
    enabled: !!post && !isOfflineSnapshot,
    staleTime: 60_000,
    retry: false,
  })

  // Record local reading history
  useEffect(() => {
    if (!post) return
    void api
      .recordHistory({
        source: 'qnhd',
        postId: post.id,
        boardId: post.type ?? 0,
        boardName: post.department?.name || '',
        title: post.title || '(无标题)',
        content: (post.content || '').slice(0, 300),
        author: post.nickname || '匿名用户',
        tagName: post.tag?.name || '',
        coverImage: post.image_urls?.[0] || '',
        postCreatedAt: post.created_at || '',
      })
      .catch(() => {})
  }, [post?.id])

  const postImageUrls = useMemo(
    () => (post?.image_urls ?? []).map((u) => qnhdImageUrl(u, 'origin')),
    [post],
  )

  const officialReplies = officialQuery.data?.list ?? officialQuery.data?.replys ?? []
  const floors = floorsQuery.data?.list ?? []
  const totalFloors = floorsQuery.data?.total ?? 0
  const fav = post ? isFavorited(post.id) : false
  const rawAvatar = post && post.type !== 1 ? post.user_info?.avatar || post.avatar || '' : ''
  const avatarSrc = rawAvatar && !avatarErr ? qnhdImageUrl(rawAvatar, 'origin') : ''

  function openLightbox(urls: string[], index: number) {
    setLightboxImages(urls)
    setLightboxIndex(index)
  }

  function handleBack() {
    const historyIdx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (historyIdx > 0) {
      navigate(-1)
    } else {
      navigate('/')
    }
  }

  return (
    <AppPage contentClassName="max-w-4xl">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={handleBack}>
          <ArrowLeft className="size-4" />
          返回
        </Button>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">#MP{postId}</span>
          {post ? (
            <Button
              variant={fav ? 'default' : 'outline'}
              size="sm"
              disabled={isBusy}
              onClick={() => toggleQnhd(post)}
            >
              <Bookmark className={cn('size-4', fav && 'fill-current')} />
              {fav ? '已收藏（本地）' : '加入本地收藏'}
            </Button>
          ) : null}
        </div>
      </div>

      {postQuery.isLoading ? (
        <Card className="space-y-4 p-6">
          <div className="h-6 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-muted" />
          <div className="h-32 w-full animate-pulse rounded bg-muted" />
        </Card>
      ) : postQuery.isError || !post ? (
        <EmptyState
          emoji="Ò︵Ó"
          title="无法加载该帖子"
          description={postQuery.error instanceof Error ? postQuery.error.message : '帖子不存在或已删除'}
          actions={
            <Button variant="outline" size="sm" onClick={handleBack}>
              返回列表
            </Button>
          }
        />
      ) : (
        <>
          {isOfflineSnapshot ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
              <HardDrive className="size-4 shrink-0" />
              <span>
                上游帖子暂不可访问（可能已被删除或离线），当前展示的是你保存在本地 SQLite 的收藏快照。
              </span>
            </div>
          ) : null}

          {/* Post Main Card */}
          <Card className="space-y-5 p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt=""
                    onError={() => setAvatarErr(true)}
                    className="size-10 rounded-full object-cover"
                  />
                ) : (
                  <div
                    className="flex size-10 items-center justify-center rounded-full text-sm font-semibold text-white"
                    style={{ backgroundColor: avatarColor(post.uid || post.id) }}
                  >
                    {avatarLetter(post.nickname)}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{post.nickname || '匿名用户'}</span>
                    {post.user_info?.level ? (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        LV{post.user_info.level}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{formatDateTime(post.created_at)}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {post.department?.name ? <Badge variant="secondary">{post.department.name}</Badge> : null}
                {post.tag?.name ? <Badge variant="outline">#{post.tag.name}</Badge> : null}
              </div>
            </div>

            <div className="space-y-3">
              <h1 className="text-xl font-bold leading-snug sm:text-2xl">{post.title}</h1>
              <div className="text-[15px] leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">
                {post.content}
              </div>
            </div>

            {postImageUrls.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {postImageUrls.map((src, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => openLightbox(postImageUrls, i)}
                    className="group relative aspect-square overflow-hidden rounded-lg bg-muted cursor-pointer"
                  >
                    <img
                      src={src}
                      alt={`图片 ${i + 1}`}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  </button>
                ))}
              </div>
            ) : null}

            <Separator />

            {/* Read-only stats */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1">
                  <ThumbsUp className="size-3.5" />
                  {post.like_count ?? 0} 赞
                </span>
                <span className="inline-flex items-center gap-1">
                  <MessageSquare className="size-3.5" />
                  {post.comment_count ?? 0} 评论
                </span>
                <span className="inline-flex items-center gap-1">
                  <Eye className="size-3.5" />
                  {post.visit_count ?? 0} 浏览
                </span>
              </div>
              <span className="text-muted-foreground/80">只读模式 · 仅支持本地收藏</span>
            </div>
          </Card>

          {/* Official Department Replies */}
          {officialReplies.length > 0 ? (
            <Card className="space-y-4 border-primary/20 p-5">
              <div className="flex items-center gap-2 font-semibold">
                <Building2 className="size-4 text-primary" />
                校务回复（{officialReplies.length}）
              </div>
              <div className="space-y-4">
                {officialReplies.map((reply, idx) => (
                  <div
                    key={reply.id ?? idx}
                    className="space-y-2 border-t border-border/60 pt-3 first:border-t-0 first:pt-0"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-primary">
                        {reply.department?.name || post.department?.name || reply.nickname || '校务部门'}
                      </span>
                      <span className="text-muted-foreground">{formatDateTime(reply.created_at)}</span>
                    </div>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{reply.content}</p>
                    {reply.image_url ? (
                      <img
                        src={qnhdImageUrl(reply.image_url, 'origin')}
                        alt=""
                        onClick={() => openLightbox([qnhdImageUrl(reply.image_url, 'origin')], 0)}
                        className="max-h-60 cursor-pointer rounded-lg object-cover"
                      />
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {/* Comments Section (Read-only) */}
          {!isOfflineSnapshot ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  评论 {totalFloors > 0 ? <span className="text-muted-foreground">({totalFloors})</span> : null}
                </h2>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant={onlyOwner === 1 ? 'default' : 'outline'}
                    onClick={() => {
                      setOnlyOwner((v) => (v === 1 ? 0 : 1))
                      setFloorPage(1)
                    }}
                  >
                    只看楼主
                  </Button>
                  <Button
                    size="sm"
                    variant={sortOrder === 0 ? 'default' : 'outline'}
                    onClick={() => {
                      setSortOrder(0)
                      setFloorPage(1)
                    }}
                  >
                    最新
                  </Button>
                  <Button
                    size="sm"
                    variant={sortOrder === 1 ? 'default' : 'outline'}
                    onClick={() => {
                      setSortOrder(1)
                      setFloorPage(1)
                    }}
                  >
                    最热
                  </Button>
                </div>
              </div>

              {floorsQuery.isLoading ? (
                <div className="flex justify-center py-10">
                  <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : floors.length === 0 ? (
                <EmptyState emoji="(･_･)" title="暂无评论" className="py-12" />
              ) : (
                <Card className="divide-y divide-border p-4">
                  {floors.map((floor) => (
                    <FloorBlock
                      key={floor.id}
                      floor={floor}
                      hideAvatar={post.type === 1}
                      onPreview={(url) => openLightbox([url], 0)}
                    />
                  ))}
                </Card>
              )}

              {floors.length > 0 ? (
                <PaginationBar
                  page={floorPage}
                  hasMore={floors.length >= 15}
                  disabled={floorsQuery.isFetching}
                  onPageChange={(next) => {
                    setFloorPage(next)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                />
              ) : null}
            </section>
          ) : null}
        </>
      )}

      <ImageLightbox
        images={lightboxImages}
        index={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />
    </AppPage>
  )
}

function FloorBlock({
  floor,
  hideAvatar,
  onPreview,
}: {
  floor: QnhdFloor
  hideAvatar: boolean
  onPreview: (url: string) => void
}) {
  const [avatarErr, setAvatarErr] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [subList, setSubList] = useState<QnhdFloor[]>([])
  const [subPage, setSubPage] = useState(1)
  const [loadingSub, setLoadingSub] = useState(false)
  const [hasMoreSub, setHasMoreSub] = useState(false)

  const rawAvatar = hideAvatar ? '' : floor.user_info?.avatar || floor.avatar || ''
  const avatarSrc = rawAvatar && !avatarErr ? qnhdImageUrl(rawAvatar, 'origin') : ''
  const subTotal = floor.sub_floor_cnt || floor.sub_floors?.length || 0
  const displayedSubs = expanded ? subList : (floor.sub_floors ?? []).slice(0, 3)

  async function loadSub(pageNum: number, reset: boolean) {
    if (loadingSub) return
    setLoadingSub(true)
    try {
      const res = await api.getFloorReplies(floor.id, pageNum)
      const items = res.list ?? res.replys ?? []
      setSubList((prev) => (reset ? items : [...prev, ...items]))
      setExpanded(true)
      setSubPage(pageNum)
      setHasMoreSub(items.length >= 10)
    } finally {
      setLoadingSub(false)
    }
  }

  return (
    <div className="space-y-2 py-4 first:pt-1 last:pb-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt=""
              onError={() => setAvatarErr(true)}
              className="size-8 rounded-full object-cover"
            />
          ) : (
            <div
              className="flex size-8 items-center justify-center rounded-full text-xs font-semibold text-white"
              style={{ backgroundColor: avatarColor(floor.uid || floor.id) }}
            >
              {avatarLetter(floor.nickname)}
            </div>
          )}
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium">{floor.nickname || '匿名用户'}</span>
              {floor.is_owner ? (
                <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                  楼主
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{formatRelativeTime(floor.created_at)}</p>
          </div>
        </div>
        {floor.like_count ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <ThumbsUp className="size-3.5" />
            {floor.like_count}
          </span>
        ) : null}
      </div>

      <div className="space-y-2 pl-10">
        {floor.reply_to_name ? (
          <p className="text-xs text-muted-foreground">
            回复 <span className="font-medium text-foreground">{floor.reply_to_name}</span>
          </p>
        ) : null}
        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{floor.content}</p>
        {floor.image_url ? (
          <img
            src={qnhdImageUrl(floor.image_url, 'origin')}
            alt=""
            loading="lazy"
            onClick={() => onPreview(qnhdImageUrl(floor.image_url, 'origin'))}
            className="max-h-52 cursor-pointer rounded-lg object-cover"
          />
        ) : null}

        {subTotal > 0 ? (
          <div className="space-y-1.5 rounded-lg bg-muted/60 p-3 text-xs">
            {displayedSubs.map((sub) => (
              <div key={sub.id} className="leading-relaxed break-words">
                <span className="font-semibold text-foreground">{sub.nickname || '匿名'}</span>
                {sub.reply_to_name ? (
                  <span className="text-muted-foreground"> 回复 {sub.reply_to_name}</span>
                ) : null}
                <span className="text-muted-foreground">：</span>
                <span className="whitespace-pre-wrap">{sub.content}</span>
              </div>
            ))}
            {!expanded && subTotal > displayedSubs.length ? (
              <button
                type="button"
                onClick={() => void loadSub(1, true)}
                className="pt-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                {loadingSub ? '加载中...' : `展开全部 ${subTotal} 条回复`}
              </button>
            ) : null}
            {expanded && hasMoreSub ? (
              <button
                type="button"
                onClick={() => void loadSub(subPage + 1, false)}
                className="pt-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                {loadingSub ? '加载中...' : '加载更多回复'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
