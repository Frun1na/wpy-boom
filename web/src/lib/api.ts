export class ApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const ACCESS_TOKEN_KEY = 'vby_access_token'

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY)
}

export function setAccessToken(token: string | null) {
  if (token) localStorage.setItem(ACCESS_TOKEN_KEY, token)
  else localStorage.removeItem(ACCESS_TOKEN_KEY)
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getAccessToken()
  if (token) headers.set('x-access-token', token)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
  })

  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    let code: string | undefined
    try {
      const data = (await res.json()) as { error?: string; code?: string }
      if (data.error) msg = data.error
      if (data.code) code = data.code
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(msg, res.status, code)
  }

  return (await res.json()) as T
}

// ---- Types ----

export interface PostType {
  id: number
  shortname: string
  name: string
}

export interface Department {
  id: number
  name: string
  introduction?: string
}

export interface HotTag {
  id: number
  tag_id: number
  name: string
  point?: number
}

export interface ForumMeta {
  postTypes: PostType[]
  departments: Department[]
  hotTags: HotTag[]
  recTag: HotTag | null
}

export interface QnhdPost {
  id: number
  uid?: number
  type: number
  campus?: number
  solved?: number
  title: string
  content: string
  nickname?: string
  avatar?: string
  created_at?: string
  comment_count?: number
  like_count?: number
  fav_count?: number
  visit_count?: number
  e_tag?: string
  is_top?: boolean
  image_urls?: string[]
  tag?: { id?: number; name: string } | null
  department?: { id?: number; name: string } | null
  user_info?: {
    level?: number
    avatar?: string
    avatar_frame?: string
  } | null
}

export interface QnhdFloor {
  id: number
  uid?: number
  post_id?: number
  content: string
  nickname?: string
  avatar?: string
  image_url?: string
  created_at?: string
  like_count?: number
  is_owner?: boolean
  reply_to_name?: string
  sub_floor_cnt?: number
  sub_floors?: QnhdFloor[]
  user_info?: {
    level?: number
    avatar?: string
  } | null
}

export interface OfficialReply {
  id?: number
  content: string
  nickname?: string
  image_url?: string
  created_at?: string
  department?: { id?: number; name: string } | null
}

export interface FavoriteItem {
  itemKey: string
  source: string
  postId: number
  boardId: number
  boardName: string
  title: string
  content: string
  author: string
  tagName: string
  coverImage: string
  images: string[]
  snapshot: Record<string, unknown>
  postCreatedAt: string
  favoritedAt: number
  savedCommentCount: number
}

export interface FavoriteInput {
  source: 'qnhd'
  postId: number
  boardId?: number
  boardName?: string
  title: string
  content?: string
  author?: string
  tagName?: string
  coverImage?: string
  images?: string[]
  snapshot?: unknown
  postCreatedAt?: string
}

export interface FavoriteCommentItem {
  commentKey: string
  postId: number
  commentId: number
  kind: 'floor' | 'sub_floor' | 'official' | string
  parentFloorId: number
  author: string
  content: string
  imageUrl: string
  replyToName: string
  isOwner: boolean
  likeCount: number
  createdAt: string
  postTitle: string
  snapshot: Record<string, unknown>
  favoritedAt: number
}

export interface FavoriteCommentInput {
  commentKey: string
  postId: number
  commentId?: number
  kind: 'floor' | 'official'
  parentFloorId?: number
  author?: string
  content: string
  imageUrl?: string
  replyToName?: string
  isOwner?: boolean
  likeCount?: number
  createdAt?: string
  postTitle?: string
  snapshot?: unknown
}

export interface HistoryItem {
  itemKey: string
  source: string
  postId: number
  boardId: number
  boardName: string
  title: string
  content: string
  author: string
  tagName: string
  coverImage: string
  postCreatedAt: string
  lastReadAt: number
}

export interface UserProfile {
  id: number
  nickname: string
  avatar: string
  level: number
  levelName: string
  levelPoint: number
  curLevelPoint: number
  nextLevelPoint: number
}

export interface AccountState {
  username: string | null
  autoLogin: boolean
  autoSignIn: boolean
  loginStatus: 'loggedOut' | 'loggingIn' | 'loggedIn'
  signInStatus: 'pending' | 'signingIn' | 'signedIn' | 'failed'
  lastSignInDate: string | null
  lastSignInAt: number | null
  lastSignInDetail: string | null
  user: UserProfile | null
}

export interface SystemInfo {
  version: string
  favoriteCount: number
  favoriteCommentCount: number
  historyCount: number
  cache: {
    fileCount: number
    totalBytes: number
    maxBytes: number
  }
  favoriteMedia: {
    fileCount: number
    totalBytes: number
  }
  qnhdBaseUrl: string
  accessGateEnabled: boolean
}

// ---- API Functions ----

export const api = {
  // Access gate
  getAuthConfig: () => request<{ enabled: boolean }>('/auth/config'),
  loginGate: (password: string) =>
    request<{ ok: boolean; token?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  // Forum read-only
  getForumMeta: () => request<ForumMeta>('/forum/meta'),
  listForumPosts: (params: {
    boardType: number
    page: number
    pageSize?: number
    searchMode?: number
    etag?: string
    keyword?: string
    tagId?: string
    departmentId?: string
  }) => {
    const qs = new URLSearchParams()
    qs.set('boardType', String(params.boardType))
    qs.set('page', String(params.page))
    qs.set('pageSize', String(params.pageSize ?? 16))
    qs.set('searchMode', String(params.searchMode ?? 1))
    if (params.etag) qs.set('etag', params.etag)
    if (params.keyword) qs.set('keyword', params.keyword)
    if (params.tagId) qs.set('tagId', params.tagId)
    if (params.departmentId) qs.set('departmentId', params.departmentId)
    return request<{ list?: QnhdPost[]; total?: number }>(`/forum/posts?${qs.toString()}`)
  },
  getForumPost: (id: number) =>
    request<{
      post: QnhdPost | null
      isFavorite: boolean
      offlineSnapshot: boolean
      savedComments?: FavoriteCommentItem[]
      upstreamError?: string
    }>(`/forum/posts/${id}`),
  getForumFloors: (id: number, params: { page: number; order: number; onlyOwner: number }) => {
    const qs = new URLSearchParams({
      page: String(params.page),
      pageSize: '15',
      order: String(params.order),
      onlyOwner: String(params.onlyOwner),
    })
    return request<{ list?: QnhdFloor[]; total?: number }>(`/forum/posts/${id}/floors?${qs.toString()}`)
  },
  getOfficialReplies: (id: number) =>
    request<{ list?: OfficialReply[]; replys?: OfficialReply[] }>(`/forum/posts/${id}/official-replies`),
  getFloorReplies: (floorId: number, page: number) =>
    request<{ list?: QnhdFloor[]; replys?: QnhdFloor[]; total?: number }>(
      `/forum/floors/${floorId}/replies?page=${page}`,
    ),

  // Local SQLite Favorites (Posts)
  listFavorites: (params: { page: number; pageSize?: number; keyword?: string }) => {
    const qs = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize ?? 20),
    })
    if (params.keyword) qs.set('keyword', params.keyword)
    return request<{ items: FavoriteItem[]; total: number; page: number; pageSize: number }>(
      `/favorites?${qs.toString()}`,
    )
  },
  getFavoriteKeys: () => request<{ keys: string[] }>('/favorites/keys'),
  saveFavorite: (input: FavoriteInput) =>
    request<{ item: FavoriteItem }>('/favorites', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  removeFavorite: (source: string, id: number) =>
    request<{ ok: boolean }>(`/favorites/${source}/${id}`, { method: 'DELETE' }),
  clearFavorites: () => request<{ ok: boolean }>('/favorites', { method: 'DELETE' }),
  importOfficialFavorites: () =>
    request<{ imported: number }>('/favorites/import-official', { method: 'POST' }),

  // Local SQLite Favorites (Comments)
  listFavoriteComments: (params: {
    page: number
    pageSize?: number
    postId?: number
    keyword?: string
  }) => {
    const qs = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize ?? 20),
    })
    if (params.postId) qs.set('postId', String(params.postId))
    if (params.keyword) qs.set('keyword', params.keyword)
    return request<{ items: FavoriteCommentItem[]; total: number; page: number; pageSize: number }>(
      `/favorites/comments?${qs.toString()}`,
    )
  },
  getFavoriteCommentKeys: () => request<{ keys: string[] }>('/favorites/comments/keys'),
  saveFavoriteComment: (input: FavoriteCommentInput) =>
    request<{ item: FavoriteCommentItem }>('/favorites/comments', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  removeFavoriteComment: (commentKey: string) =>
    request<{ ok: boolean }>(`/favorites/comments/${encodeURIComponent(commentKey)}`, {
      method: 'DELETE',
    }),
  clearFavoriteComments: () => request<{ ok: boolean }>('/favorites/comments', { method: 'DELETE' }),

  // Local SQLite Reading History
  listHistory: (page: number, pageSize = 20) =>
    request<{ items: HistoryItem[]; total: number; page: number; pageSize: number }>(
      `/history?page=${page}&pageSize=${pageSize}`,
    ),
  recordHistory: (input: {
    source: 'qnhd'
    postId: number
    boardId?: number
    boardName?: string
    title: string
    content?: string
    author?: string
    tagName?: string
    coverImage?: string
    postCreatedAt?: string
  }) =>
    request<{ item: HistoryItem }>('/history', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  removeHistoryMany: (keys: string[]) =>
    request<{ ok: boolean }>('/history/remove', {
      method: 'POST',
      body: JSON.stringify({ keys }),
    }),
  clearHistory: () => request<{ ok: boolean }>('/history', { method: 'DELETE' }),

  // Settings & Account & Check-in
  getAccount: () => request<AccountState>('/settings/account'),
  saveAccount: (input: {
    username: string
    password?: string
    autoLogin: boolean
    autoSignIn: boolean
  }) =>
    request<AccountState>('/settings/account', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  clearAccount: () => request<AccountState>('/settings/account', { method: 'DELETE' }),
  triggerSignIn: () => request<AccountState>('/settings/account/sign-in', { method: 'POST' }),
  refreshProfile: () => request<AccountState>('/settings/account/refresh', { method: 'POST' }),
  getSystemInfo: () => request<SystemInfo>('/settings/system'),
  clearCache: () =>
    request<{ ok: boolean; cache: SystemInfo['cache'] }>('/settings/cache', { method: 'DELETE' }),
}
