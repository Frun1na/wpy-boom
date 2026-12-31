import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookmarkX,
  Download,
  LoaderCircle,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { AppPage, PageHeader } from '@/components/Layout'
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

  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const keyword = searchParams.get('q') || ''
  const [searchInput, setSearchInput] = useState(keyword)

  useEffect(() => {
    setSearchInput(keyword)
  }, [keyword])

  function updateQuery(patch: Partial<{ page: number; q: string }>) {
    const next = new URLSearchParams(searchParams)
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
    staleTime: 30_000,
    refetchOnMount: true,
  })

  const removeMutation = useMutation({
    mutationFn: (item: FavoriteItem) => api.removeFavorite(item.source || 'qnhd', item.postId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('已从本地收藏移除')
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
      toast.success('本地收藏已清空')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '清空失败'),
  })

  const importMutation = useMutation({
    mutationFn: api.importOfficialFavorites,
    onSuccess: (res) => {
      updateQuery({ page: 1 })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success(`已从湖底官方收藏只读导入 ${res.imported} 条到本地`)
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '导入失败'),
  })

  const items = favQuery.data?.items ?? []
  const total = favQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const { saveNow } = useScrollRestoration(!favQuery.isLoading && items.length > 0)

  function submitSearch(e: React.FormEvent) {
    e.preventDefault()
    updateQuery({ q: searchInput.trim(), page: 1 })
  }

  return (
    <AppPage>
      <PageHeader
        title="收藏"
        description={`纯本地 SQLite 收藏夹（共 ${total} 条 · 含离线快照，原帖删除仍可阅读）`}
      >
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
            <Button variant="destructive" size="sm" disabled={total === 0 || clearMutation.isPending}>
              <Trash2 className="size-4" />
              清空收藏
            </Button>
          }
          title="清空服务端本地收藏"
          description="这会删除当前 SQLite 数据库中保存的全部本地收藏及离线快照，操作后无法恢复（不会影响你在微北洋官方的收藏）。"
          confirmText="确认清空"
          loading={clearMutation.isPending}
          onConfirm={() => clearMutation.mutateAsync().then(() => {})}
        />
      </PageHeader>

      {/* Local Search Bar */}
      <form onSubmit={submitSearch} className="relative flex w-full max-w-md items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="在本地收藏中搜索标题、正文、作者..."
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

      {favQuery.isLoading ? (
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
      ) : items.length === 0 ? (
        <EmptyState
          emoji="(･o･;)"
          title={keyword ? '没有匹配的收藏' : '暂无本地收藏'}
          description={
            keyword
              ? '换一个关键词试试看'
              : '浏览任意板块时点击卡片右上角书签即可存入本地 SQLite；也可以点击右上角「导入湖底官方收藏」一次性拉取。'
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {items.map((item) => {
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
      )}
    </AppPage>
  )
}
