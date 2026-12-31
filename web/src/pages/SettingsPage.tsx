import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeAlert,
  BadgeCheck,
  CalendarCheck2,
  Database,
  HardDrive,
  Info,
  KeyRound,
  LoaderCircle,
  Monitor,
  Moon,
  RefreshCw,
  Save,
  Sun,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { AppPage, PageHeader } from '@/components/Layout'
import { Badge, Button, Card, ConfirmDialog, Input, Separator, Switch } from '@/components/ui'
import { useScrollRestoration } from '@/hooks/useScrollRestoration'
import { api, type AccountState } from '@/lib/api'
import type { ThemeMode } from '@/lib/theme'
import { cn, formatBytes, formatDateTime } from '@/lib/utils'

export function SettingsPage({
  theme,
  onThemeChange,
}: {
  theme: ThemeMode
  onThemeChange: (next: ThemeMode) => void
}) {
  const queryClient = useQueryClient()
  useScrollRestoration(true, 'settings')

  const accountQuery = useQuery({
    queryKey: ['account'],
    queryFn: api.getAccount,
    staleTime: 10_000,
  })

  const systemQuery = useQuery({
    queryKey: ['system-info'],
    queryFn: api.getSystemInfo,
    staleTime: 15_000,
  })

  const state = accountQuery.data
  const savedUserRef = useRef<string | null | undefined>(undefined)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [autoLogin, setAutoLogin] = useState(true)
  const [autoSignIn, setAutoSignIn] = useState(true)

  useEffect(() => {
    if (state && state.username !== savedUserRef.current) {
      savedUserRef.current = state.username
      setUsername(state.username ?? '')
      setPassword('')
      setAutoLogin(state.autoLogin)
      setAutoSignIn(state.autoSignIn)
    }
  }, [state])

  const saveAccountMutation = useMutation({
    mutationFn: api.saveAccount,
    onSuccess: (next) => {
      savedUserRef.current = next.username
      setUsername(next.username ?? '')
      setPassword('')
      setAutoLogin(next.autoLogin)
      setAutoSignIn(next.autoSignIn)
      queryClient.setQueryData(['account'], next)
      queryClient.invalidateQueries({ queryKey: ['forum-meta'] })
      queryClient.invalidateQueries({ queryKey: ['forum-posts'] })
      toast.success('账号已保存并登录成功')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '登录失败'),
  })

  const clearAccountMutation = useMutation({
    mutationFn: api.clearAccount,
    onSuccess: (next) => {
      savedUserRef.current = null
      setUsername('')
      setPassword('')
      setAutoLogin(true)
      setAutoSignIn(true)
      queryClient.setQueryData(['account'], next)
      queryClient.removeQueries({ queryKey: ['forum-meta'] })
      queryClient.removeQueries({ queryKey: ['forum-posts'] })
      toast.success('已退出并清除服务端保存的账号')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '退出失败'),
  })

  const signInMutation = useMutation({
    mutationFn: api.triggerSignIn,
    onSuccess: (next) => {
      queryClient.setQueryData(['account'], next)
      toast.success(next.lastSignInDetail || '今日浏览签到已完成')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '签到失败'),
  })

  const refreshProfileMutation = useMutation({
    mutationFn: api.refreshProfile,
    onSuccess: (next) => {
      queryClient.setQueryData(['account'], next)
      toast.success('用户信息已刷新')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '刷新失败'),
  })

  const clearCacheMutation = useMutation({
    mutationFn: api.clearCache,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      toast.success('服务端图片缓存已清理')
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : '清理失败'),
  })

  const isBusy =
    accountQuery.isLoading ||
    saveAccountMutation.isPending ||
    clearAccountMutation.isPending
  const canSave = username.trim().length > 0 && (password.trim().length > 0 || Boolean(state?.username))

  const user = state?.user
  const levelPercent = user
    ? Math.min(
        100,
        Math.max(
          0,
          user.nextLevelPoint > user.curLevelPoint
            ? ((user.levelPoint - user.curLevelPoint) /
                (user.nextLevelPoint - user.curLevelPoint)) *
                100
            : 100,
        ),
      )
    : 0

  return (
    <AppPage contentClassName="max-w-4xl gap-8" showBackTop={false}>
      <PageHeader title="设置" description="账号托管、每日自动签到、外观主题与本地存储管理" />

      <Card className="space-y-8 p-6">
        {/* Version */}
        <section className="space-y-4">
          <SectionTitle icon={<Info className="size-4" />} title="关于" />
          <SettingRow
            title="WPY Boom"
            description="青年湖底全板块只读浏览与本地 SQLite 收藏系统"
            inline
          >
            <Badge variant="outline">v{systemQuery.data?.version || '0.1.0'}</Badge>
          </SettingRow>
        </section>

        <Separator />

        {/* Appearance */}
        <section className="space-y-4">
          <SectionTitle icon={<Sun className="size-4" />} title="外观" />
          <SettingRow title="主题模式" description="选择界面的显示配色" inline>
            <div className="inline-flex rounded-lg border border-border p-0.5">
              {(
                [
                  { id: 'system', label: '系统', icon: Monitor },
                  { id: 'light', label: '浅色', icon: Sun },
                  { id: 'dark', label: '深色', icon: Moon },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onThemeChange(opt.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition cursor-pointer',
                      theme === opt.id
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="size-3.5" />
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </SettingRow>
        </section>

        <Separator />

        {/* Account & Auto Sign-in */}
        <section className="space-y-5">
          <SectionTitle icon={<KeyRound className="size-4" />} title="账号与签到" />

          <SettingRow
            title="微北洋账号密码"
            description="加密保存在本地 SQLite 中，由服务端自动登录维护 token（不经过第三方）"
          >
            <div className="grid gap-2 sm:min-w-96 sm:grid-cols-2">
              <Input
                value={username}
                disabled={isBusy}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="学号 / 天外天用户名"
              />
              <Input
                value={password}
                disabled={isBusy}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                type="password"
                placeholder={state?.username ? '留空保持原密码' : '密码'}
              />
            </div>
          </SettingRow>

          {/* User Level Card when logged in */}
          {user ? (
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{user.nickname}</span>
                  <Badge variant="default">LV{user.level}</Badge>
                  {user.levelName ? (
                    <span className="text-xs text-muted-foreground">{user.levelName}</span>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={refreshProfileMutation.isPending}
                  onClick={() => refreshProfileMutation.mutate()}
                >
                  <RefreshCw
                    className={cn('size-3.5', refreshProfileMutation.isPending && 'animate-spin')}
                  />
                  刷新等级
                </Button>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{ width: `${levelPercent}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>UID #{user.id}</span>
                <span>
                  经验 {user.levelPoint} / {user.nextLevelPoint}
                </span>
              </div>
            </div>
          ) : null}

          <SettingRow title="登录状态" description="青年湖底服务端令牌状态" inline>
            <StatusBadge status={state?.loginStatus} />
          </SettingRow>

          <SettingRow
            title="每日签到状态"
            description={
              state?.lastSignInDetail
                ? `${state.lastSignInDetail}${state.lastSignInAt ? ` · ${formatDateTime(state.lastSignInAt)}` : ''}`
                : '自动触发湖底每日首次浏览帖子（+3 经验），不发帖不评论'
            }
            inline
          >
            <SignInBadge status={state?.signInStatus} />
          </SettingRow>

          <SettingRow title="自动登录" description="容器启动或令牌失效时自动使用已保存账号登录" inline>
            <Switch checked={autoLogin} disabled={isBusy} onCheckedChange={setAutoLogin} />
          </SettingRow>

          <SettingRow
            title="自动签到"
            description="登录成功后及每日（北京时间）自动完成一次浏览打卡拿每日经验"
            inline
          >
            <Switch checked={autoSignIn} disabled={isBusy} onCheckedChange={setAutoSignIn} />
          </SettingRow>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={isBusy || state?.loginStatus !== 'loggedIn' || signInMutation.isPending}
              onClick={() => signInMutation.mutate()}
            >
              {signInMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <CalendarCheck2 className="size-4" />
              )}
              立即签到
            </Button>

            <Button
              variant="default"
              size="sm"
              disabled={isBusy || !canSave}
              onClick={() =>
                saveAccountMutation.mutate({
                  username,
                  password: password || undefined,
                  autoLogin,
                  autoSignIn,
                })
              }
            >
              {saveAccountMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              保存并登录
            </Button>

            <ConfirmDialog
              trigger={
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isBusy || !state?.username}
                >
                  <Trash2 className="size-4" />
                  退出登录
                </Button>
              }
              title="退出并清除账号"
              description="这会删除本地 SQLite 中保存的微北洋账号密码与登录令牌（不会删除你的本地收藏和浏览历史）。"
              confirmText="确认退出"
              loading={clearAccountMutation.isPending}
              onConfirm={() => clearAccountMutation.mutateAsync().then(() => {})}
            />
          </div>
        </section>

        <Separator />

        {/* Storage & Image Cache */}
        <section className="space-y-5">
          <SectionTitle icon={<HardDrive className="size-4" />} title="本地数据与缓存" />

          <SettingRow
            title="SQLite 持久化记录"
            description="保存在容器挂载卷 /app/data/app.db 中"
            inline
          >
            <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
              <Database className="size-3.5" />
              <span>收藏帖子 {systemQuery.data?.favoriteCount ?? 0} 篇</span>
              <span>·</span>
              <span>收藏评论 {systemQuery.data?.favoriteCommentCount ?? 0} 条</span>
              <span>·</span>
              <span>历史 {systemQuery.data?.historyCount ?? 0} 条</span>
            </div>
          </SettingRow>

          <SettingRow
            title="收藏离线图片（永久保存）"
            description="独立存储在 /app/data/favorites_media，不占用 LRU 缓存配额，不会被自动淘汰或随缓存清理删除；取消对应收藏时自动释放"
            inline
          >
            <Badge variant="outline" className="h-7 px-3 tabular-nums">
              {systemQuery.data
                ? `${systemQuery.data.favoriteMedia.fileCount} 张 · ${formatBytes(
                    systemQuery.data.favoriteMedia.totalBytes,
                  )}`
                : '加载中...'}
            </Badge>
          </SettingRow>

          <SettingRow
            title="浏览图片缓存（LRU）"
            description={
              systemQuery.data
                ? `已缓存 ${systemQuery.data.cache.fileCount} 个文件 · ${formatBytes(
                    systemQuery.data.cache.totalBytes,
                  )} / ${formatBytes(systemQuery.data.cache.maxBytes)}（仅用于日常浏览加速，清理不会删除已收藏的永久图片）`
                : '加载中...'
            }
            inline
          >
            <Button
              variant="outline"
              size="sm"
              disabled={clearCacheMutation.isPending || !systemQuery.data?.cache.fileCount}
              onClick={() => clearCacheMutation.mutate()}
            >
              {clearCacheMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              清理浏览缓存
            </Button>
          </SettingRow>
        </section>
      </Card>
    </AppPage>
  )
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-2 text-sm font-semibold">
      {icon}
      <span>{title}</span>
    </div>
  )
}

function SettingRow({
  title,
  description,
  inline = false,
  children,
}: {
  title: string
  description: string
  inline?: boolean
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        inline && 'flex-row items-center justify-between',
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground break-words">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function StatusBadge({ status }: { status?: AccountState['loginStatus'] }) {
  const ok = status === 'loggedIn'
  const label = status === 'loggedIn' ? '已登录' : status === 'loggingIn' ? '正在登录' : '未登录'
  return (
    <Badge variant={ok ? 'success' : 'outline'} className="h-7 px-3">
      {ok ? <BadgeCheck className="size-3.5" /> : <BadgeAlert className="size-3.5" />}
      {label}
    </Badge>
  )
}

function SignInBadge({ status }: { status?: AccountState['signInStatus'] }) {
  const ok = status === 'signedIn'
  const label =
    status === 'signedIn'
      ? '今日已签到'
      : status === 'signingIn'
        ? '签到中'
        : status === 'failed'
          ? '签到失败'
          : '待签到'
  return (
    <Badge
      variant={ok ? 'success' : status === 'failed' ? 'destructive' : 'outline'}
      className="h-7 px-3"
    >
      {ok ? <BadgeCheck className="size-3.5" /> : <BadgeAlert className="size-3.5" />}
      {label}
    </Badge>
  )
}
