import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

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
 * Remembers window.scrollY per (pathname + search) and restores it seamlessly
 * when navigating back (POP) once the list content is ready.
 */
export function useScrollRestoration(ready: boolean) {
  const location = useLocation()
  const navigationType = useNavigationType()
  const key = storageKey(location.pathname, location.search)
  const restoredKeyRef = useRef<string | null>(null)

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

  // Restore scroll position on POP navigation once content has rendered
  useLayoutEffect(() => {
    if (!ready) return
    if (restoredKeyRef.current === key) return

    if (navigationType === 'POP') {
      const raw = sessionStorage.getItem(key)
      const targetY = raw ? Number(raw) : 0
      restoredKeyRef.current = key
      if (Number.isFinite(targetY) && targetY > 0) {
        window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior })
        // Second pass on next frame in case cards/images settle layout height
        const raf = window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior })
        })
        return () => window.cancelAnimationFrame(raf)
      }
    } else {
      restoredKeyRef.current = key
    }
  }, [key, navigationType, ready])

  const saveNow = useCallback(() => {
    saveScrollForLocation(location.pathname, location.search)
  }, [location.pathname, location.search])

  return { saveNow }
}
