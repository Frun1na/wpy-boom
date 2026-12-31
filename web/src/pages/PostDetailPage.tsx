import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  BookmarkX,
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
import { getSavedTabUrl } from '@/lib/tabMemory'
import { api, type FavoriteCommentItem, type OfficialReply, type QnhdFloor } from '@/lib/api'
import {
  avatarColor,
  avatarLetter,
  cn,
  formatDateTime,
  formatRelativeTime,
  qnhdImageUrl,
} from '@/lib/utils'

function makeOfficialKey(postId: number, reply: OfficialReply, idx: number) {
  if (reply.id) return `official-${reply.id}`
  return `official-${postId}-${idx}-${reply.created_at || '0'}`
}

export function PostDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const postId = Number(id)

  const { isFavorited, isCommentFavorited, toggleQnhd, toggleComment, removeComment, isBusy } =
    useFavorites()
  const [floorPage, setFloorPage] = useState(1)
  const [sortOrder, setSortOrder] = useState<0 | 1>(0) // 0 最新, 1 最热
  const [onlyOwner, setOnlyOwner] = useState<0 | 1>(0)
  const [commentTab, setCommentTab] = useState<'all' | 'saved'>('all')
  const [lightboxImages, setLightboxImages] = useState<string[]>([])
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [avatarErr, setAvatarErr] = useState(false)

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    setFloorPage(1)
    setCommentTab('all')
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
  const savedComments = postQuery.data?.savedComments ?? []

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
    enabled: !!post && !isOfflineSnapshot && commentTab === 'all',
    staleTime: 60_000,
    retry: false,
  })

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
      navigate(getSavedTabUrl('explore'), { state: { restoreScroll: true } })
    }
  }

  function handleToggleFloor(floor: QnhdFloor, kind: 'floor' | 'sub_floor', parentFloorId = 0) {
    if (!post) return
    const key = kind === 'floor' ? `floor-${floor.id}` : `sub-${floor.id}`
    toggleComment({
      commentKey: key,
      postId: post.id,
      commentId: floor.id,
      kind,
      parentFloorId,
      author: floor.nickname || '匿名用户',
      content: floor.content || '',
      imageUrl: floor.image_url || '',
      replyToName: floor.reply_to_name || '',
      isOwner: Boolean(floor.is_owner),
      likeCount: floor.like_count ?? 0,
      createdAt: floor.created_at || '',
      postTitle: post.title || '',
      snapshot: floor,
    })
  }

  function handleToggleOfficial(reply: OfficialReply, idx: number) {
    if (!post) return
    const key = makeOfficialKey(post.id, reply, idx)
    toggleComment({
      commentKey: key,
      postId: post.id,
      commentId: reply.id ?? 0,
      kind: 'official',
      parentFloorId: 0,
      author: reply.department?.name || post.department?.name || reply.nickname || '校务部门',
      content: reply.content || '',
      imageUrl: reply.image_url || '',
      replyToName: '',
      isOwner: false,
      likeCount: 0,
      createdAt: reply.created_at || '',
      postTitle: post.title || '',
      snapshot: reply,
    })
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
              {fav ? '已收藏主贴' : '收藏主贴'}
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
                上游帖子暂不可访问（可能已被删除或离线），当前展示的是本地永久离线快照
                {savedComments.length > 0 ? `（含你手动收藏的 ${savedComments.length} 条精选评论）` : ''}。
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
              <span className="text-muted-foreground/80">只读模式 · 可单独收藏主贴或任意评论</span>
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
                {officialReplies.map((reply, idx) => {
                  const oKey = makeOfficialKey(post.id, reply, idx)
                  const saved = isCommentFavorited(oKey)
                  return (
                    <div
                      key={reply.id ?? idx}
                      className="space-y-2 border-t border-border/60 pt-3 first:border-t-0 first:pt-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-primary">
                            {reply.department?.name || post.department?.name || reply.nickname || '校务部门'}
                          </span>
                          <span className="text-muted-foreground">{formatDateTime(reply.created_at)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleOfficial(reply, idx)}
                          title={saved ? '取消收藏这条校务回复' : '永久离线收藏这条校务回复'}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs transition cursor-pointer',
                            saved
                              ? 'bg-primary/10 text-primary'
                              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                          )}
                        >
                          <Bookmark className={cn('size-3.5', saved && 'fill-current')} />
                          {saved ? '已收藏' : '收藏'}
                        </button>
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
                  )
                })}
              </div>
            </Card>
          ) : null}

          {/* Offline Snapshot Saved Comments Section */}
          {isOfflineSnapshot ? (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <BookmarkCheck className="size-4 text-primary" />
                  已归档的精选评论
                  <span className="text-muted-foreground">({savedComments.length})</span>
                </h2>
              </div>
              {savedComments.length === 0 ? (
                <EmptyState
                  emoji="(･_･)"
                  title="未单独收藏该帖评论"
                  description="在线浏览时可点击任意评论或校务回复右侧的书签，单独保存进本地离线归档。"
                  className="py-10"
                />
              ) : (
                <SavedCommentsList
                  items={savedComments}
                  onRemove={(key) => removeComment(key, postId)}
                  onPreview={(url) => openLightbox([url], 0)}
                />
              )}
            </section>
          ) : (
            /* Online Comments Section (Read-only + Selective Bookmarking) */
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant={commentTab === 'all' ? 'default' : 'outline'}
                    onClick={() => setCommentTab('all')}
                  >
                    全部评论 {totalFloors > 0 ? `(${totalFloors})` : ''}
                  </Button>
                  <Button
                    size="sm"
                    variant={commentTab === 'saved' ? 'default' : 'outline'}
                    onClick={() => setCommentTab('saved')}
                  >
                    <Bookmark className={cn('size-3.5', savedComments.length > 0 && 'fill-current')} />
                    已收藏评论 ({savedComments.length})
                  </Button>
                </div>

                {commentTab === 'all' ? (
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
                ) : null}
              </div>

              {commentTab === 'saved' ? (
                savedComments.length === 0 ? (
                  <EmptyState
                    emoji="(･o･;)"
                    title="本帖还没有收藏任何评论"
                    description="切回「全部评论」，点击任意评论、楼中楼或校务回复旁边的书签即可手动精选收藏。"
                    className="py-12"
                  />
                ) : (
                  <SavedCommentsList
                    items={savedComments}
                    onRemove={(key) => removeComment(key, postId)}
                    onPreview={(url) => openLightbox([url], 0)}
                  />
                )
              ) : floorsQuery.isLoading ? (
                <div className="flex justify-center py-10">
                  <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : floors.length === 0 ? (
                <EmptyState emoji="(･_･)" title="暂无评论" className="py-12" />
              ) : (
                <>
                  <Card className="divide-y divide-border p-4">
                    {floors.map((floor) => (
                      <FloorBlock
                        key={floor.id}
                        floor={floor}
                        hideAvatar={post.type === 1}
                        isCommentFavorited={isCommentFavorited}
                        onToggleFloor={handleToggleFloor}
                        onPreview={(url) => openLightbox([url], 0)}
                      />
                    ))}
                  </Card>

                  <PaginationBar
                    page={floorPage}
                    hasMore={floors.length >= 15}
                    disabled={floorsQuery.isFetching}
                    onPageChange={(next) => {
                      setFloorPage(next)
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  />
                </>
              )}
            </section>
          )}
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

function SavedCommentsList({
  items,
  onRemove,
  onPreview,
}: {
  items: FavoriteCommentItem[]
  onRemove: (commentKey: string) => void
  onPreview: (url: string) => void
}) {
  return (
    <Card className="divide-y divide-border p-4">
      {items.map((item) => (
        <div key={item.commentKey} className="space-y-2 py-4 first:pt-1 last:pb-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold">{item.author || '匿名用户'}</span>
              {item.kind === 'official' ? (
                <Badge variant="default">校务回复</Badge>
              ) : item.kind === 'sub_floor' ? (
                <Badge variant="secondary">楼中楼</Badge>
              ) : null}
              {item.isOwner ? <Badge variant="default">楼主</Badge> : null}
              <span className="text-xs text-muted-foreground">
                {formatDateTime(item.createdAt || item.favoritedAt)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onRemove(item.commentKey)}
              title="取消收藏该评论"
              className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
            >
              <BookmarkX className="size-4" />
            </button>
          </div>
          {item.replyToName ? (
            <p className="text-xs text-muted-foreground">
              回复 <span className="font-medium text-foreground">{item.replyToName}</span>
            </p>
          ) : null}
          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{item.content}</p>
          {item.imageUrl ? (
            <img
              src={qnhdImageUrl(item.imageUrl, 'origin')}
              alt=""
              loading="lazy"
              onClick={() => onPreview(qnhdImageUrl(item.imageUrl, 'origin'))}
              className="max-h-56 cursor-pointer rounded-lg object-cover"
            />
          ) : null}
        </div>
      ))}
    </Card>
  )
}

function FloorBlock({
  floor,
  hideAvatar,
  isCommentFavorited,
  onToggleFloor,
  onPreview,
}: {
  floor: QnhdFloor
  hideAvatar: boolean
  isCommentFavorited: (key: string) => boolean
  onToggleFloor: (floor: QnhdFloor, kind: 'floor' | 'sub_floor', parentFloorId?: number) => void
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
  const floorSaved = isCommentFavorited(`floor-${floor.id}`)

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

        <div className="flex items-center gap-2">
          {floor.like_count ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <ThumbsUp className="size-3.5" />
              {floor.like_count}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => onToggleFloor(floor, 'floor', 0)}
            title={floorSaved ? '取消收藏该评论' : '手动收藏该评论（离线永久保存）'}
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs transition cursor-pointer',
              floorSaved
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <Bookmark className={cn('size-3.5', floorSaved && 'fill-current')} />
            <span className="hidden sm:inline">{floorSaved ? '已收藏' : '收藏'}</span>
          </button>
        </div>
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
            {displayedSubs.map((sub) => {
              const subSaved = isCommentFavorited(`sub-${sub.id}`)
              return (
                <div key={sub.id} className="flex items-start justify-between gap-2 leading-relaxed">
                  <div className="min-w-0 flex-1 break-words">
                    <span className="font-semibold text-foreground">{sub.nickname || '匿名'}</span>
                    {sub.reply_to_name ? (
                      <span className="text-muted-foreground"> 回复 {sub.reply_to_name}</span>
                    ) : null}
                    <span className="text-muted-foreground">：</span>
                    <span className="whitespace-pre-wrap">{sub.content}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleFloor(sub, 'sub_floor', floor.id)}
                    title={subSaved ? '取消收藏该回复' : '收藏该回复'}
                    className={cn(
                      'inline-flex shrink-0 items-center rounded p-0.5 transition cursor-pointer',
                      subSaved
                        ? 'text-primary'
                        : 'text-muted-foreground/60 hover:text-foreground',
                    )}
                  >
                    <Bookmark className={cn('size-3.5', subSaved && 'fill-current')} />
                  </button>
                </div>
              )
            })}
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
