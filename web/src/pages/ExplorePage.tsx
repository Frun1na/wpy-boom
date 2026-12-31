import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  BadgeCheck,
  Building2,
  Flame,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { AppPage, PageHeader } from '@/components/Layout'
import { PostCard } from '@/components/PostCard'
import { Badge, Button, Card, EmptyState, Input, PaginationBar } from '@/components/ui'
import { useFavorites } from '@/hooks/useFavorites'
import { useScrollRestoration } from '@/hooks/useScrollRestoration'
import { api, ApiError } from '@/lib/api'
import { cn, parsePostIdSearch } from '@/lib/utils'

const PAGE_SIZE = 16

export function ExplorePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { isFavorited, toggleQnhd } = useFavorites()

  // Derive all filter/pagination state from URL search params so browser Back restores exact board & page
  const boardParam = searchParams.get('board') || 'all'
  const sortMode: 0 | 1 = searchParams.get('sort') === '0' ? 0 : 1
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const appliedKeyword = searchParams.get('q') || ''
  const selectedDeptId = searchParams.get('dept') ? Number(searchParams.get('dept')) : null
  const tagIdParam = searchParams.get('tagId') || ''
  const tagNameParam = searchParams.get('tagName') || ''
  const selectedTag = tagIdParam ? { id: Number(tagIdParam), name: tagNameParam || `标签#${tagIdParam}` } : null

  const [searchInput, setSearchInput] = useState(appliedKeyword)
  const [showHotTags, setShowHotTags] = useState(boardParam === 'featured')

  useEffect(() => {
    setSearchInput(appliedKeyword)
  }, [appliedKeyword])

  function updateQuery(
    patch: Partial<{
      board: string
      sort: 0 | 1
      page: number
      q: string
      dept: number | null
      tagId: number | null
      tagName: string | null
    }>,
  ) {
    const next = new URLSearchParams(searchParams)
    if (patch.board !== undefined) {
      if (!patch.board || patch.board === 'all') next.delete('board')
      else next.set('board', patch.board)
    }
    if (patch.sort !== undefined) {
      if (patch.sort === 1) next.delete('sort')
      else next.set('sort', '0')
    }
    if (patch.page !== undefined) {
      if (patch.page <= 1) next.delete('page')
      else next.set('page', String(patch.page))
    }
    if (patch.q !== undefined) {
      if (!patch.q) next.delete('q')
      else next.set('q', patch.q)
    }
    if (patch.dept !== undefined) {
      if (!patch.dept) next.delete('dept')
      else next.set('dept', String(patch.dept))
    }
    if (patch.tagId !== undefined) {
      if (!patch.tagId) {
        next.delete('tagId')
        next.delete('tagName')
      } else {
        next.set('tagId', String(patch.tagId))
        if (patch.tagName) next.set('tagName', patch.tagName)
      }
    }
    setSearchParams(next)
  }

  const accountQuery = useQuery({
    queryKey: ['account'],
    queryFn: api.getAccount,
    staleTime: 20_000,
  })

  const metaQuery = useQuery({
    queryKey: ['forum-meta'],
    queryFn: api.getForumMeta,
    enabled: accountQuery.data?.loginStatus === 'loggedIn',
    staleTime: 5 * 60_000,
    retry: false,
  })

  const postTypes = metaQuery.data?.postTypes ?? []
  const departments = metaQuery.data?.departments ?? []
  const hotTags = metaQuery.data?.hotTags ?? []

  const boardNameMap = useMemo(() => {
    const map = new Map<number, string>()
    for (const pt of postTypes) {
      map.set(pt.id, pt.shortname || pt.name)
    }
    return map
  }, [postTypes])

  const numericBoardId =
    boardParam !== 'all' && boardParam !== 'featured' ? Number(boardParam) : null
  const activeBoardName =
    numericBoardId !== null ? boardNameMap.get(numericBoardId) || '' : ''
  const isSchoolAffairs =
    numericBoardId === 1 || activeBoardName.includes('校务')

  const forumQuery = useQuery({
    queryKey: [
      'forum-posts',
      boardParam,
      sortMode,
      page,
      appliedKeyword,
      selectedDeptId,
      selectedTag?.id ?? null,
    ],
    queryFn: () => {
      const boardType = numericBoardId ?? 0
      const etag =
        boardParam === 'featured' && !appliedKeyword && !selectedTag ? 'recommend' : ''
      return api.listForumPosts({
        boardType,
        page,
        pageSize: PAGE_SIZE,
        searchMode: appliedKeyword ? 1 : sortMode,
        etag,
        keyword: appliedKeyword,
        tagId: selectedTag ? String(selectedTag.id) : '',
        departmentId: isSchoolAffairs && selectedDeptId ? String(selectedDeptId) : '',
      })
    },
    enabled: accountQuery.data?.loginStatus === 'loggedIn',
    staleTime: 2 * 60_000,
    gcTime: 15 * 60_000,
  })

  const forumPosts = forumQuery.data?.list ?? []
  const { saveNow } = useScrollRestoration(!forumQuery.isLoading && forumPosts.length > 0, 'explore')

  function selectBoard(nextBoard: string) {
    updateQuery({
      board: nextBoard,
      page: 1,
      dept: null,
      tagId: null,
      tagName: null,
    })
    if (nextBoard === 'featured') {
      setShowHotTags(true)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault()
    const kw = searchInput.trim()
    const mpId = parsePostIdSearch(kw)
    if (mpId !== null) {
      saveNow()
      navigate(`/post/${mpId}`)
      return
    }
    updateQuery({
      q: kw,
      page: 1,
      board: boardParam === 'featured' && kw ? 'all' : boardParam,
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function clearSearch() {
    setSearchInput('')
    updateQuery({ q: '', page: 1 })
  }

  function handleTagSelect(id: number, name: string) {
    updateQuery({
      board: 'all',
      tagId: id,
      tagName: name,
      dept: null,
      page: 1,
    })
    setShowHotTags(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handlePageChange(next: number) {
    updateQuery({ page: next })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const account = accountQuery.data
  const notLoggedIn =
    accountQuery.isSuccess &&
    account?.loginStatus !== 'loggedIn' &&
    account?.loginStatus !== 'loggingIn'

  const isAuthError =
    (forumQuery.error instanceof ApiError && forumQuery.error.code === 'ACCOUNT_NOT_LOGGED_IN') ||
    (metaQuery.error instanceof ApiError && metaQuery.error.code === 'ACCOUNT_NOT_LOGGED_IN')

  return (
    <AppPage>
      <PageHeader
        title="青年湖底"
        description="全板块只读浏览 · 本地收藏快照 · 每日自动签到"
      >
        {account?.loginStatus === 'loggedIn' ? (
          <button
            type="button"
            onClick={() => {
              saveNow()
              navigate('/settings')
            }}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs transition hover:bg-accent cursor-pointer"
          >
            <BadgeCheck className="size-3.5 text-emerald-500" />
            <span className="font-medium">{account.user?.nickname || account.username}</span>
            {account.user?.level ? (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                LV{account.user.level}
              </span>
            ) : null}
            <span className="text-muted-foreground">·</span>
            <span
              className={
                account.signInStatus === 'signedIn'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-muted-foreground'
              }
            >
              {account.signInStatus === 'signedIn' ? '今日已签到' : '待签到'}
            </span>
          </button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => navigate('/settings')}>
            <KeyRound className="size-4" />
            登录微北洋账号
          </Button>
        )}
      </PageHeader>

      {account?.loginStatus === 'loggingIn' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-sm text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
          正在自动登录微北洋账号...
        </div>
      ) : notLoggedIn || isAuthError ? (
        <EmptyState
          emoji="(・_・;)"
          title="尚未登录微北洋账号"
          description="天大青年湖底所有板块均需登录后查看。账号密码将加密保存在你的本地 SQLite 中，用于自动登录与每日签到，不会执行发帖或评论。"
          actions={
            <Button onClick={() => navigate('/settings')}>
              <KeyRound className="size-4" />
              前往「设置 → 账号」登录
            </Button>
          }
        />
      ) : (
        <>
          {/* Search + Hot Tags trigger */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <form onSubmit={handleSearchSubmit} className="relative flex flex-1 items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={
                    metaQuery.data?.recTag?.name
                      ? `搜索全站内容，或输入 #MP帖子号直达（推荐：#${metaQuery.data.recTag.name}#）`
                      : '搜索全站内容，或输入 #MP12345 帖子号直达...'
                  }
                  className="pr-9 pl-9"
                />
                {searchInput ? (
                  <button
                    type="button"
                    onClick={clearSearch}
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

            {hotTags.length > 0 ? (
              <Button
                variant={showHotTags ? 'default' : 'outline'}
                size="md"
                onClick={() => setShowHotTags((v) => !v)}
              >
                <Flame className="size-4" />
                北洋热搜
              </Button>
            ) : null}
          </div>

          {/* All Boards Directory (wraps cleanly on desktop & mobile so no board is ever hidden) */}
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                全部板块（{postTypes.length + 2}）
              </span>
              {metaQuery.isFetching ? (
                <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" />
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <BoardChip
                active={boardParam === 'all'}
                onClick={() => selectBoard('all')}
              >
                全部板块
              </BoardChip>
              <BoardChip
                active={boardParam === 'featured'}
                onClick={() => selectBoard('featured')}
              >
                <Sparkles className="size-3.5" />
                精华
              </BoardChip>
              {postTypes.map((pt) => (
                <BoardChip
                  key={pt.id}
                  active={numericBoardId === pt.id}
                  onClick={() => selectBoard(String(pt.id))}
                >
                  {pt.shortname || pt.name}
                </BoardChip>
              ))}
            </div>

            {/* School Affairs Departments Sub-Filter */}
            {isSchoolAffairs && departments.length > 0 ? (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Building2 className="size-3.5" />
                  校务部门筛选（{departments.length}）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateQuery({ dept: null, page: 1 })}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs transition cursor-pointer',
                      selectedDeptId === null
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-secondary-foreground hover:bg-accent',
                    )}
                  >
                    全部部门
                  </button>
                  {departments.map((dept) => (
                    <button
                      key={dept.id}
                      type="button"
                      onClick={() => updateQuery({ dept: dept.id, page: 1 })}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs transition cursor-pointer',
                        selectedDeptId === dept.id
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary text-secondary-foreground hover:bg-accent',
                      )}
                    >
                      {dept.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Hot Tags Drawer */}
            {showHotTags && hotTags.length > 0 ? (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Flame className="size-3.5 text-orange-500" />
                  北洋热搜话题
                </div>
                <div className="flex flex-wrap gap-2">
                  {hotTags.map((tag, idx) => (
                    <button
                      key={tag.tag_id || tag.id}
                      type="button"
                      onClick={() => handleTagSelect(tag.tag_id || tag.id, tag.name)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs transition hover:border-primary/40 hover:bg-accent cursor-pointer"
                    >
                      <span className="font-mono text-[11px] font-bold text-orange-500">
                        {idx + 1}
                      </span>
                      <span className="font-medium">#{tag.name}</span>
                      {tag.point ? (
                        <span className="text-[11px] text-muted-foreground">{tag.point}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>

          {/* Active Filters & Sort Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={sortMode === 1 ? 'default' : 'outline'}
                onClick={() => updateQuery({ sort: 1, page: 1 })}
              >
                默认排序
              </Button>
              <Button
                size="sm"
                variant={sortMode === 0 ? 'default' : 'outline'}
                onClick={() => updateQuery({ sort: 0, page: 1 })}
              >
                最新发帖
              </Button>

              {selectedTag ? (
                <Badge variant="default" className="gap-1 py-1">
                  话题：#{selectedTag.name}
                  <button
                    type="button"
                    onClick={() => updateQuery({ tagId: null, tagName: null, page: 1 })}
                    className="ml-0.5 cursor-pointer"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ) : null}

              {appliedKeyword ? (
                <Badge variant="outline" className="gap-1 py-1">
                  关键词：{appliedKeyword}
                  <button type="button" onClick={clearSearch} className="ml-0.5 cursor-pointer">
                    <X className="size-3" />
                  </button>
                </Badge>
              ) : null}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void forumQuery.refetch()
                toast.success('已刷新列表')
              }}
            >
              <RefreshCw className={cn('size-3.5', forumQuery.isFetching && 'animate-spin')} />
              刷新
            </Button>
          </div>

          {/* Content Grid */}
          {forumQuery.isLoading ? (
            <LoadingGrid />
          ) : forumQuery.isError ? (
            <EmptyState
              emoji="Ò︵Ó"
              title="帖子加载失败"
              description={forumQuery.error instanceof Error ? forumQuery.error.message : '请稍后重试'}
              actions={
                <Button variant="outline" size="sm" onClick={() => forumQuery.refetch()}>
                  重试
                </Button>
              }
            />
          ) : forumPosts.length === 0 ? (
            <EmptyState title="当前板块暂无帖子" />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {forumPosts.map((post) => {
                  const bName = boardNameMap.get(post.type)
                  return (
                    <PostCard
                      key={post.id}
                      post={post}
                      boardName={boardParam === 'all' || boardParam === 'featured' ? bName : undefined}
                      isFavorited={isFavorited(post.id)}
                      onBeforeNavigate={saveNow}
                      onToggleFavorite={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        toggleQnhd(post, bName || '')
                      }}
                      onTagClick={handleTagSelect}
                    />
                  )
                })}
              </div>
              <PaginationBar
                page={page}
                hasMore={forumPosts.length >= PAGE_SIZE}
                disabled={forumQuery.isFetching}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </>
      )}
    </AppPage>
  )
}

function BoardChip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer',
        active
          ? 'bg-primary text-primary-foreground shadow-xs'
          : 'bg-secondary text-secondary-foreground hover:bg-accent',
      )}
    >
      {children}
    </button>
  )
}

function LoadingGrid() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <Card key={i} className="space-y-3 p-4">
          <div className="flex items-center gap-2.5">
            <div className="size-8 animate-pulse rounded-full bg-muted" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
              <div className="h-3 w-16 animate-pulse rounded bg-muted" />
            </div>
          </div>
          <div className="h-5 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-12 w-full animate-pulse rounded bg-muted" />
        </Card>
      ))}
    </div>
  )
}
