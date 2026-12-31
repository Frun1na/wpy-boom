import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bookmark,
  BookmarkX,
  Download,
  LoaderCircle,
  MessageSquare,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { ImageLightbox } from '@/components/ImageLightbox'
import { AppPage, PageHeader } from '@/components/Layout'
import { SubFloorsBox, getArchivedSubFloors } from '@/components/SubFloorsBox'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  PaginationBar,
} from '@/components/ui'
import { useScrollRestoration } from '@/hooks/useScrollRestoration'
import { api, type FavoriteItem } from '@/lib/api'
import { formatDateTime, qnhdImageUrl } from '@/lib/utils'

const PAGE_SIZE = 20

export function FavoritesPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const tab: 'posts' | 'comments' = searchParams.get('tab') === 'comments' ? 'comments' : 'posts'
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const keyword = searchParams.get('q') || ''
  const [searchInput, setSearchInput] = useState(keyword)
  const [previewImg, setPreviewImg] = useState<string | null>(null)

  useEffect(() => {
    setSearchInput(keyword)
  }, [keyword])

  function updateQuery(patch: Partial<{ tab: 'posts' | 'comments'; page: number; q: string }>) {
    const next = new URLSearchParams(searchParams)
    if (patch.tab !== undefined) {
      if (patch.tab === 'posts') next.delete('tab')
      else next.set('tab', 'comments')
    }
    if (patch.page !== undefined) {
      if (patch.page <= 1) next.delete('page')
      else next.set('page', String(patch.page))
    }
    if (patch.q !== undefined) {
      if (!patch.q) next.delete('q')
      else next.set('q', patch.q)
    }
    setSearchParams(next)
  }

  const favQuery = useQuery({
    queryKey: ['favorites', page, keyword],
    queryFn: () => api.listFavorites({ page, pageSize: PAGE_SIZE, keyword }),
    enabled: tab === 'posts',
    staleTime: 30_000,
    refetchOnMount: true,
  })

  const commentsQuery = useQuery({
    queryKey: ['favorite-comments', page, keyword],
    queryFn: () => api.listFavoriteComments({ page, pageSize: PAGE_SIZE, keyword }),
    enabled: tab === 'comments',
    staleTime: 30_000,
    refetchOnMount: true,
  })

  const systemQuery = useQuery({
    queryKey: ['system-info'],
    queryFn: api.getSystemInfo,
    staleTime: 15_000,
  })

  const removeMutation = useMutation({
    mutationFn: (item: FavoriteItem) => api.removeFavorite(item.source || 'qnhd', item.postId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('已从本地收藏移除（独占图片已自动释放）')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '移除失败'),
  })

  const removeCommentMutation = useMutation({
    mutationFn: (commentKey: string) => api.removeFavoriteComment(commentKey),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorite-comments'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-comment-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('已移除该评论收藏')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '移除失败'),
  })

  const clearMutation = useMutation({
    mutationFn: api.clearFavorites,
    onSuccess: () => {
      updateQuery({ page: 1 })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('已清空收藏的主贴')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '清空失败'),
  })

  const clearCommentsMutation = useMutation({
    mutationFn: api.clearFavoriteComments,
    onSuccess: () => {
      updateQuery({ page: 1 })
      queryClient.invalidateQueries({ queryKey: ['favorite-comments'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-comment-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('已清空收藏的评论')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '清空失败'),
  })

  const importMutation = useMutation({
    mutationFn: api.importOfficialFavorites,
    onSuccess: (res) => {
      updateQuery({ tab: 'posts', page: 1 })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success(`已从湖底官方收藏只读导入 ${res.imported} 篇到本地（原图后台永久归档）`)
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '导入失败'),
  })

  const postItems = favQuery.data?.items ?? []
  const postTotal = favQuery.data?.total ?? systemQuery.data?.favoriteCount ?? 0
  const commentItems = commentsQuery.data?.items ?? []
  const commentTotal = commentsQuery.data?.total ?? systemQuery.data?.favoriteCommentCount ?? 0

  const activeTotal = tab === 'posts' ? postTotal : commentTotal
  const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE))
  const isReady =
    tab === 'posts'
      ? !favQuery.isLoading && postItems.length > 0
      : !commentsQuery.isLoading && commentItems.length > 0
  const { saveNow } = useScrollRestoration(isReady, 'favorites')

  function submitSearch(e: React.FormEvent) {
    e.preventDefault()
    updateQuery({ q: searchInput.trim(), page: 1 })
  }

  return (
    <AppPage>
      <PageHeader
        title="收藏"
        description="纯本地 SQLite 永久收藏 · 原图独立归档不占 LRU，原帖删除仍可阅读"
      >
        {tab === 'posts' ? (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={importMutation.isPending}
              onClick={() => importMutation.mutate()}
            >
              {importMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              导入湖底官方收藏
            </Button>

            <ConfirmDialog
              trigger={
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={postTotal === 0 || clearMutation.isPending}
                >
                  <Trash2 className="size-4" />
                  清空帖子收藏
                </Button>
              }
              title="清空本地帖子收藏"
              description="这会删除 SQLite 中保存的全部收藏主贴及其独占离线图片（不会删除单独收藏的精选评论，也不会影响微北洋官方收藏）。"
              confirmText="确认清空"
              loading={clearMutation.isPending}
              onConfirm={() => clearMutation.mutateAsync().then(() => {})}
            />
          </>
        ) : (
          <ConfirmDialog
            trigger={
              <Button
                variant="destructive"
                size="sm"
                disabled={commentTotal === 0 || clearCommentsMutation.isPending}
              >
                <Trash2 className="size-4" />
                清空评论收藏
              </Button>
            }
            title="清空本地评论收藏"
            description="这会删除全部手动收藏的评论与校务回复及其独占离线图片，操作后无法恢复。"
            confirmText="确认清空"
            loading={clearCommentsMutation.isPending}
            onConfirm={() => clearCommentsMutation.mutateAsync().then(() => {})}
          />
        )}
      </PageHeader>

      {/* Tabs + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={tab === 'posts' ? 'default' : 'outline'}
            onClick={() => updateQuery({ tab: 'posts', page: 1 })}
          >
            <Bookmark className="size-3.5" />
            收藏的帖子 ({systemQuery.data?.favoriteCount ?? postTotal})
          </Button>
          <Button
            size="sm"
            variant={tab === 'comments' ? 'default' : 'outline'}
            onClick={() => updateQuery({ tab: 'comments', page: 1 })}
          >
            <MessageSquare className="size-3.5" />
            收藏的评论 ({systemQuery.data?.favoriteCommentCount ?? commentTotal})
          </Button>
        </div>

        <form onSubmit={submitSearch} className="relative flex w-full max-w-sm items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                tab === 'posts' ? '搜索收藏的帖子标题、正文、作者...' : '搜索收藏的评论内容、作者、所属帖...'
              }
              className="pr-8 pl-9"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('')
                  updateQuery({ q: '', page: 1 })
                }}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <Button type="submit" variant="secondary" size="md">
            搜索
          </Button>
        </form>
      </div>

      {/* Posts Tab */}
      {tab === 'posts' ? (
        favQuery.isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : favQuery.isError ? (
          <EmptyState
            emoji="Ò︵Ó"
            title="收藏加载失败"
            actions={
              <Button variant="outline" size="sm" onClick={() => favQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : postItems.length === 0 ? (
          <EmptyState
            emoji="(･o･;)"
            title={keyword ? '没有匹配的收藏帖子' : '暂无本地帖子收藏'}
            description={
              keyword
                ? '换一个关键词试试看'
                : '浏览任意板块时点击卡片右上角书签即可存入本地 SQLite；原图会自动永久归档。'
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {postItems.map((item) => {
                const cover = item.coverImage ? qnhdImageUrl(item.coverImage, 'thumb') : ''
                return (
                  <Card
                    key={item.itemKey}
                    className="group relative flex gap-3.5 p-4 transition-all hover:border-foreground/25 hover:shadow-sm"
                  >
                    {cover ? (
                      <img
                        src={cover}
                        alt=""
                        loading="lazy"
                        className="size-20 shrink-0 rounded-lg bg-muted object-cover"
                      />
                    ) : null}
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.boardName ? <Badge variant="secondary">{item.boardName}</Badge> : null}
                          {item.tagName ? <Badge variant="outline">#{item.tagName}</Badge> : null}
                          {item.savedCommentCount > 0 ? (
                            <Badge variant="success">含 {item.savedCommentCount} 条收藏评论</Badge>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          title="取消收藏"
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            removeMutation.mutate(item)
                          }}
                          className="relative z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                        >
                          <BookmarkX className="size-4" />
                        </button>
                      </div>

                      <h3 className="line-clamp-1 text-base font-semibold group-hover:text-primary">
                        <Link
                          to={`/post/${item.postId}`}
                          onClick={saveNow}
                          className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
                        >
                          {item.title}
                        </Link>
                      </h3>
                      {item.content ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground break-words">
                          {item.content}
                        </p>
                      ) : null}
                      <div className="mt-auto flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
                        <span className="truncate">
                          {item.author || '匿名'} · #MP{item.postId}
                        </span>
                        <span className="shrink-0">收藏于 {formatDateTime(item.favoritedAt)}</span>
                      </div>
                    </div>
                  </Card>
                )
              })}
            </div>

            {totalPages > 1 ? (
              <PaginationBar
                page={page}
                totalPages={totalPages}
                hasMore={page < totalPages}
                disabled={favQuery.isFetching}
                onPageChange={(next) => {
                  updateQuery({ page: next })
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
            ) : null}
          </>
        )
      ) : /* Comments Tab */
      commentsQuery.isLoading ? (
        <div className="flex flex-1 items-center justify-center py-20">
          <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : commentsQuery.isError ? (
        <EmptyState
          emoji="Ò︵Ó"
          title="评论收藏加载失败"
          actions={
            <Button variant="outline" size="sm" onClick={() => commentsQuery.refetch()}>
              重试
            </Button>
          }
        />
      ) : commentItems.length === 0 ? (
        <EmptyState
          emoji="(･o･;)"
          title={keyword ? '没有匹配的收藏评论' : '暂无收藏的评论'}
          description="进入任意帖子详情页，点击单条评论或校务回复旁的书签即可手动精选收藏，其下全部回复与图片会自动一并归档。"
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {commentItems.map((c) => {
              const imgSrc = c.imageUrl ? qnhdImageUrl(c.imageUrl, 'origin') : ''
              const subFloors = getArchivedSubFloors(c.snapshot)
              return (
                <Card
                  key={c.commentKey}
                  className="group relative flex flex-col gap-2.5 p-4 transition-all hover:border-foreground/25 hover:shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{c.author || '匿名用户'}</span>
                      {c.kind === 'official' ? (
                        <Badge variant="default">校务回复</Badge>
                      ) : c.kind === 'sub_floor' ? (
                        <Badge variant="secondary">楼中楼</Badge>
                      ) : (
                        <Badge variant="outline">评论</Badge>
                      )}
                      {c.isOwner ? <Badge variant="default">楼主</Badge> : null}
                      {subFloors.length > 0 ? (
                        <Badge variant="secondary">含 {subFloors.length} 条回复</Badge>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      title="取消收藏该评论"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        removeCommentMutation.mutate(c.commentKey)
                      }}
                      className="relative z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                    >
                      <BookmarkX className="size-4" />
                    </button>
                  </div>

                  {c.replyToName ? (
                    <p className="text-xs text-muted-foreground">回复 {c.replyToName}</p>
                  ) : null}

                  {c.content ? (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {c.content}
                    </p>
                  ) : null}

                  {imgSrc ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setPreviewImg(imgSrc)
                      }}
                      className="relative z-10 w-fit overflow-hidden rounded-lg bg-muted cursor-pointer"
                    >
                      <img src={imgSrc} alt="" loading="lazy" className="max-h-40 object-cover" />
                    </button>
                  ) : null}

                  {subFloors.length > 0 ? (
                    <SubFloorsBox
                      items={subFloors}
                      onPreview={setPreviewImg}
                      initialLimit={3}
                      compact
                    />
                  ) : null}

                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                    <Link
                      to={`/post/${c.postId}`}
                      onClick={saveNow}
                      className="truncate font-medium text-foreground/80 hover:text-primary after:absolute after:inset-0 after:content-['']"
                    >
                      来自 #MP{c.postId} · {c.postTitle || '查看原帖 / 离线快照'}
                    </Link>
                    <span className="shrink-0 text-[11px]">{formatDateTime(c.favoritedAt)}</span>
                  </div>
                </Card>
              )
            })}
          </div>

          {totalPages > 1 ? (
            <PaginationBar
              page={page}
              totalPages={totalPages}
              hasMore={page < totalPages}
              disabled={commentsQuery.isFetching}
              onPageChange={(next) => {
                updateQuery({ page: next })
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            />
          ) : null}
        </>
      )}

      <ImageLightbox
        images={previewImg ? [previewImg] : []}
        index={previewImg ? 0 : null}
        onClose={() => setPreviewImg(null)}
        onChangeIndex={() => {}}
      />
    </AppPage>
  )
}
