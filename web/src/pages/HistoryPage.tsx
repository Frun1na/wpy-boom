import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckSquare, LoaderCircle, Square, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { AppPage, PageHeader } from '@/components/Layout'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PaginationBar,
} from '@/components/ui'
import { useScrollRestoration } from '@/hooks/useScrollRestoration'
import { api } from '@/lib/api'
import { cn, formatDateTime, qnhdImageUrl } from '@/lib/utils'

const PAGE_SIZE = 20

export function HistoryPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  function setPage(next: number) {
    const params = new URLSearchParams(searchParams)
    if (next <= 1) params.delete('page')
    else params.set('page', String(next))
    setSearchParams(params)
  }

  const historyQuery = useQuery({
    queryKey: ['history', page],
    queryFn: () => api.listHistory(page, PAGE_SIZE),
    staleTime: 30_000,
    refetchOnMount: true,
  })

  const removeManyMutation = useMutation({
    mutationFn: (keys: string[]) => api.removeHistoryMany(keys),
    onSuccess: () => {
      setSelected(new Set())
      setSelecting(false)
      queryClient.invalidateQueries({ queryKey: ['history'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('已删除选中的浏览记录')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '删除失败'),
  })

  const clearMutation = useMutation({
    mutationFn: api.clearHistory,
    onSuccess: () => {
      setPage(1)
      setSelected(new Set())
      setSelecting(false)
      queryClient.invalidateQueries({ queryKey: ['history'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('浏览历史已清空')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '清空失败'),
  })

  const items = historyQuery.data?.items ?? []
  const total = historyQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const allSelected = items.length > 0 && items.every((i) => selected.has(i.itemKey))
  const { saveNow } = useScrollRestoration(!historyQuery.isLoading && items.length > 0, 'history')

  function toggleOne(key: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleAll() {
    if (allSelected) {
      setSelected(new Set())
    } else {
      setSelected(new Set(items.map((i) => i.itemKey)))
    }
  }

  return (
    <AppPage>
      <PageHeader title="历史" description={`本地服务端记录的最近浏览足迹（共 ${total} 条）`}>
        {selecting ? (
          <>
            <Button variant="outline" size="sm" onClick={toggleAll}>
              {allSelected ? '取消全选' : '全选本页'}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={selected.size === 0 || removeManyMutation.isPending}
              onClick={() => removeManyMutation.mutate([...selected])}
            >
              <Trash2 className="size-4" />
              删除选中 ({selected.size})
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelecting(false)
                setSelected(new Set())
              }}
            >
              <X className="size-4" />
              取消
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={total === 0}
              onClick={() => setSelecting(true)}
            >
              选择清除
            </Button>
            <ConfirmDialog
              trigger={
                <Button variant="destructive" size="sm" disabled={total === 0 || clearMutation.isPending}>
                  <Trash2 className="size-4" />
                  清除全部
                </Button>
              }
              title="清除全部浏览历史"
              description="这会删除当前实例中所有设备共享的本地浏览历史，操作后无法恢复。"
              confirmText="确认清除"
              loading={clearMutation.isPending}
              onConfirm={() => clearMutation.mutateAsync().then(() => {})}
            />
          </>
        )}
      </PageHeader>

      {historyQuery.isLoading ? (
        <div className="flex flex-1 items-center justify-center py-20">
          <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState emoji="(˙ᯅ˙)" title="浏览历史还是空的" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {items.map((item) => {
              const isChecked = selected.has(item.itemKey)
              const cover = item.coverImage ? qnhdImageUrl(item.coverImage, 'thumb') : ''
              return (
                <Card
                  key={item.itemKey}
                  onClick={selecting ? () => toggleOne(item.itemKey) : undefined}
                  className={cn(
                    'group relative flex items-start gap-3 p-4 transition-all hover:border-foreground/25',
                    selecting && 'cursor-pointer',
                    selecting && isChecked && 'border-primary bg-primary/5',
                  )}
                >
                  {selecting ? (
                    <span className="mt-0.5 text-primary">
                      {isChecked ? (
                        <CheckSquare className="size-4" />
                      ) : (
                        <Square className="size-4 text-muted-foreground" />
                      )}
                    </span>
                  ) : null}
                  {cover ? (
                    <img
                      src={cover}
                      alt=""
                      loading="lazy"
                      className="size-16 shrink-0 rounded-lg bg-muted object-cover"
                    />
                  ) : null}
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    {item.boardName || item.tagName ? (
                      <div className="flex items-center gap-1.5">
                        {item.boardName ? <Badge variant="secondary">{item.boardName}</Badge> : null}
                        {item.tagName ? <Badge variant="outline">#{item.tagName}</Badge> : null}
                      </div>
                    ) : null}
                    <h3 className="line-clamp-1 text-sm font-semibold group-hover:text-primary">
                      {selecting ? (
                        item.title
                      ) : (
                        <Link
                          to={`/post/${item.postId}`}
                          onClick={saveNow}
                          className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
                        >
                          {item.title}
                        </Link>
                      )}
                    </h3>
                    {item.content ? (
                      <p className="line-clamp-1 text-xs text-muted-foreground">{item.content}</p>
                    ) : null}
                    <div className="flex items-center justify-between pt-0.5 text-[11px] text-muted-foreground">
                      <span className="truncate">
                        {item.author || '匿名'} · #MP{item.postId}
                      </span>
                      <span className="shrink-0">{formatDateTime(item.lastReadAt)}</span>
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
              disabled={historyQuery.isFetching}
              onPageChange={(next) => {
                setPage(next)
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            />
          ) : null}
        </>
      )}
    </AppPage>
  )
}
