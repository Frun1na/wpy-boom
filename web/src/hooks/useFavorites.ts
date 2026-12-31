import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, type FavoriteInput, type QnhdPost } from '@/lib/api'

export function useFavorites() {
  const queryClient = useQueryClient()

  const keysQuery = useQuery({
    queryKey: ['favorite-keys'],
    queryFn: api.getFavoriteKeys,
    staleTime: 15_000,
  })

  const keySet = useMemo(() => new Set(keysQuery.data?.keys ?? []), [keysQuery.data])

  const saveMutation = useMutation({
    mutationFn: (input: FavoriteInput) => api.saveFavorite(input),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      queryClient.invalidateQueries({ queryKey: ['forum-post', res.item.postId] })
      toast.success('已加入本地收藏（已保存离线快照）')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '收藏失败')
    },
  })

  const removeMutation = useMutation({
    mutationFn: (postId: number) => api.removeFavorite('qnhd', postId),
    onSuccess: (_, postId) => {
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      queryClient.invalidateQueries({ queryKey: ['forum-post', postId] })
      toast.success('已取消本地收藏')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '取消收藏失败')
    },
  })

  function isFavorited(postId: number) {
    return keySet.has(`qnhd:${postId}`)
  }

  function toggleQnhd(post: QnhdPost, boardName = '') {
    if (isFavorited(post.id)) {
      removeMutation.mutate(post.id)
    } else {
      saveMutation.mutate({
        source: 'qnhd',
        postId: post.id,
        boardId: post.type ?? 0,
        boardName,
        title: post.title || '(无标题)',
        content: post.content || '',
        author: post.nickname || '匿名用户',
        tagName: post.tag?.name || post.department?.name || '',
        coverImage: post.image_urls?.[0] || '',
        images: post.image_urls ?? [],
        snapshot: post,
        postCreatedAt: post.created_at || '',
      })
    }
  }

  return {
    keySet,
    isFavorited,
    toggleQnhd,
    isBusy: saveMutation.isPending || removeMutation.isPending,
  }
}
