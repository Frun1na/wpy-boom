import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function qnhdImageUrl(raw: string | undefined | null, kind: 'origin' | 'thumb' = 'origin'): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('/api/media/')) return trimmed
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const u = new URL(trimmed)
      if (u.hostname === 'qnhdpic.twt.edu.cn') {
        const clean = u.pathname.replace(/^\/+/, '')
        if (clean.startsWith('download/origin/')) {
          return `/api/media/qnhd/${kind}/${clean.slice('download/origin/'.length)}`
        }
        if (clean.startsWith('download/thumb/')) {
          return `/api/media/qnhd/${kind}/${clean.slice('download/thumb/'.length)}`
        }
        return `/api/media/qnhd/raw/${clean}`
      }
      if (u.hostname === 'qnhd.twt.edu.cn') {
        return `/api/media/qnhd/static/${u.pathname.replace(/^\/+/, '')}`
      }
      return ''
    } catch {
      return ''
    }
  }
  return `/api/media/qnhd/${kind}/${trimmed.replace(/^\/+/, '')}`
}

export function parsePostIdSearch(keyword: string): number | null {
  const m = /^(?:#?mp)(\d{1,7})$/i.exec(keyword.trim())
  if (!m) return null
  const id = Number(m[1])
  return Number.isFinite(id) && id > 0 ? id : null
}

export function formatRelativeTime(input: string | number | undefined | null): string {
  if (!input) return ''
  const d = typeof input === 'number' ? new Date(input) : new Date(input)
  if (Number.isNaN(d.getTime())) return String(input)
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000)
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)} 天前`
  return formatDateTime(d)
}

export function formatDateTime(input: string | number | Date | undefined | null): string {
  if (!input) return ''
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return String(input)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${h}:${min}`
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx += 1
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`
}

const AVATAR_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#78716c',
  '#6366f1',
]

export function avatarColor(seed: number | string | undefined): string {
  const n =
    typeof seed === 'number'
      ? seed
      : String(seed || '0')
          .split('')
          .reduce((a, c) => a + c.charCodeAt(0), 0)
  return AVATAR_COLORS[Math.abs(n) % AVATAR_COLORS.length]
}

export function avatarLetter(name: string | undefined | null): string {
  const text = (name || '匿').trim()
  const zh = text.replace(/[^\u4e00-\u9fa5]/g, '')
  return zh ? zh[0] : (text[0] || '匿').toUpperCase()
}
