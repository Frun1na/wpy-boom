export type NavTabId = 'explore' | 'favorites' | 'history' | 'settings'

const TAB_URL_PREFIX = 'vby_tab_url:'

export const DEFAULT_TAB_URLS: Record<NavTabId, string> = {
  explore: '/',
  favorites: '/favorites',
  history: '/history',
  settings: '/settings',
}

export function saveTabUrl(tabId: NavTabId, url: string) {
  try {
    sessionStorage.setItem(`${TAB_URL_PREFIX}${tabId}`, url)
  } catch {
    // ignore storage errors
  }
}

export function getSavedTabUrl(tabId: NavTabId): string {
  try {
    const saved = sessionStorage.getItem(`${TAB_URL_PREFIX}${tabId}`)
    if (saved && saved.startsWith('/')) return saved
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TAB_URLS[tabId]
}
