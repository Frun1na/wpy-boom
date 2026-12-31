import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUp, Bookmark, Compass, History, Settings } from 'lucide-react'
import { saveScrollForLocation } from '@/hooks/useScrollRestoration'
import { getSavedTabUrl, type NavTabId } from '@/lib/tabMemory'
import { cn } from '@/lib/utils'

const NAV_ITEMS: ReadonlyArray<{
  id: NavTabId
  label: string
  basePath: string
  icon: typeof Compass
}> = [
  { id: 'explore', label: '板块', basePath: '/', icon: Compass },
  { id: 'favorites', label: '收藏', basePath: '/favorites', icon: Bookmark },
  { id: 'history', label: '历史', basePath: '/history', icon: History },
  { id: 'settings', label: '设置', basePath: '/settings', icon: Settings },
]

export function FloatingNav() {
  const { pathname, search } = useLocation()
  const isDetail = pathname.startsWith('/post/')
  if (isDetail) return null

  return (
    <nav className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-border/80 bg-background/85 p-1.5 shadow-lg backdrop-blur-md">
      <ul className="flex items-center gap-1">
        {NAV_ITEMS.map((item) => {
          const active =
            item.basePath === '/'
              ? pathname === '/' || pathname === '/explore'
              : pathname.startsWith(item.basePath)
          const Icon = item.icon
          const targetUrl = active ? `${pathname}${search}` : getSavedTabUrl(item.id)

          return (
            <li key={item.id}>
              <Link
                to={targetUrl}
                state={active ? undefined : { restoreScroll: true }}
                onClick={(e) => {
                  if (active) {
                    e.preventDefault()
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  } else {
                    saveScrollForLocation(pathname, search)
                  }
                }}
                title={item.label}
                aria-label={item.label}
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <Icon className="size-4" />
                <span className="hidden sm:inline">{item.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function BackTopButton() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 420)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  if (!visible) return null

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="返回顶部"
      className="fixed right-5 bottom-20 z-30 inline-flex size-10 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-md backdrop-blur transition hover:bg-accent cursor-pointer"
    >
      <ArrowUp className="size-4" />
    </button>
  )
}

export function AppPage({
  children,
  className,
  contentClassName,
  showBackTop = true,
}: {
  children: ReactNode
  className?: string
  contentClassName?: string
  showBackTop?: boolean
}) {
  return (
    <main className={cn('relative flex min-h-dvh flex-col bg-background px-4 pt-6 pb-24', className)}>
      <div className={cn('mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6', contentClassName)}>
        {children}
      </div>
      {showBackTop ? <BackTopButton /> : null}
    </main>
  )
}

export function PageHeader({
  title,
  description,
  children,
  inlineActions = false,
}: {
  title: string
  description: string
  children?: ReactNode
  inlineActions?: boolean
}) {
  return (
    <header
      className={cn(
        'flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end',
        inlineActions && 'flex-row items-end',
      )}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children ? <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  )
}
