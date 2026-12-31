import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { saveTabUrl, type NavTabId } from '@/lib/tabMemory'

const STORAGE_PREFIX = 'vby_scroll:'

function storageKey(pathname: string, search: string) {
  return `${STORAGE_PREFIX}${pathname}${search}`
}

export function saveScrollForLocation(pathname: string, search: string) {
  try {
    sessionStorage.setItem(storageKey(pathname, search), String(Math.round(window.scrollY)))
  } catch {
    // ignore quota/private mode errors
  }
}

export function clearScrollForLocation(pathname: string, search: string) {
  try {
    sessionStorage.removeItem(storageKey(pathname, search))
  } catch {
    // ignore
  }
}

/**
 * Remembers both the last URL for a top-level nav tab and the exact window.scrollY
 * per (pathname + search). Restores scroll position on browser back/forward (POP)
 * OR when returning to the tab via FloatingNav (location.state.restoreScroll).
 */
export function useScrollRestoration(ready: boolean, tabId?: NavTabId) {
  const location = useLocation()
  const navigationType = useNavigationType()
  const key = storageKey(location.pathname, location.search)
  const visitKey = `${location.key}:${key}`
  const restoredVisitRef = useRef<string | null>(null)

  // Remember latest URL for this tab so switching tabs and coming back restores exact board/page/filter
  useEffect(() => {
    if (!tabId) return
    saveTabUrl(tabId, `${location.pathname}${location.search}`)
  }, [tabId, location.pathname, location.search])

  // Continuously persist scroll position for the active route key
  useEffect(() => {
    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        try {
          sessionStorage.setItem(key, String(Math.round(window.scrollY)))
        } catch {
          // ignore
        }
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [key])

  // Restore scroll position on POP navigation or tab-switch return once content has rendered
  useLayoutEffect(() => {
    if (!ready) return
    if (restoredVisitRef.current === visitKey) return

    const navState = location.state as { restoreScroll?: boolean } | null
    const shouldRestore = navigationType === 'POP' || navState?.restoreScroll === true
    restoredVisitRef.current = visitKey

    if (shouldRestore) {
      const raw = sessionStorage.getItem(key)
      const targetY = raw ? Number(raw) : 0
      if (Number.isFinite(targetY) && targetY > 0) {
        window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior })
        // Re-apply on next frame in case cards/images finish layout
        const raf = window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior })
        })
        return () => window.cancelAnimationFrame(raf)
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    }
  }, [key, visitKey, navigationType, location.state, ready])

  const saveNow = useCallback(() => {
    saveScrollForLocation(location.pathname, location.search)
  }, [location.pathname, location.search])

  return { saveNow }
}
