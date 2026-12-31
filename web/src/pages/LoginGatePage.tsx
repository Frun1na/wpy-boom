import { useState } from 'react'
import { LoaderCircle, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Card, Input } from '@/components/ui'
import { api, setAccessToken } from '@/lib/api'

export function LoginGatePage({ onUnlocked }: { onUnlocked: () => void }) {
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!password.trim() || loading) return
    setLoading(true)
    try {
      const res = await api.loginGate(password)
      if (res.token) setAccessToken(res.token)
      toast.success('验证通过')
      onUnlocked()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '访问密码错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm space-y-6 p-6 shadow-md">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Lock className="size-5" />
          </div>
          <h1 className="text-xl font-bold">VBY Lake</h1>
          <p className="text-xs text-muted-foreground">请输入此实例的访问密码</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="访问密码"
            autoFocus
          />
          <Button type="submit" className="w-full" disabled={!password.trim() || loading}>
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : null}
            进入
          </Button>
        </form>
      </Card>
    </main>
  )
}
