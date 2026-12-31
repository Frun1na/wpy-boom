import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  api,
  type FavoriteCommentInput,
  type FavoriteInput,
  type QnhdPost,
} from '@/lib/api'

export function useFavorites() {
  const queryClient = useQueryClient()

  const keysQuery = useQuery({
    queryKey: ['favorite-keys'],
    queryFn: api.getFavoriteKeys,
    staleTime: 15_000,
  })

  const commentKeysQuery = useQuery({
    queryKey: ['favorite-comment-keys'],
    queryFn: api.getFavoriteCommentKeys,
    staleTime: 15_000,
  })

  const keySet = useMemo(() => new Set(keysQuery.data?.keys ?? []), [keysQuery.data])
  const commentKeySet = useMemo(
    () => new Set(commentKeysQuery.data?.keys ?? []),
    [commentKeysQuery.data],
  )

  const saveMutation = useMutation({
    mutationFn: (input: FavoriteInput) => api.saveFavorite(input),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['favorite-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      queryClient.invalidateQueries({ queryKey: ['forum-post', res.item.postId] })
      toast.success('已加入本地收藏（正文与原图已永久归档）')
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

  const saveCommentMutation = useMutation({
    mutationFn: (input: FavoriteCommentInput) => api.saveFavoriteComment(input),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['favorite-comment-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-comments'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      queryClient.invalidateQueries({ queryKey: ['forum-post', res.item.postId] })
      const rawSubs = (res.item.snapshot as { sub_floors?: unknown } | null)?.sub_floors
      const subCount = Array.isArray(rawSubs) ? rawSubs.length : 0
      toast.success(
        subCount > 0
          ? `已收藏该评论及下属 ${subCount} 条回复（含永久图片归档）`
          : '已收藏这条评论（含永久图片归档）',
      )
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '收藏评论失败')
    },
  })

  const removeCommentMutation = useMutation({
    mutationFn: ({ commentKey }: { commentKey: string; postId?: number }) =>
      api.removeFavoriteComment(commentKey),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['favorite-comment-keys'] })
      queryClient.invalidateQueries({ queryKey: ['favorite-comments'] })
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      queryClient.invalidateQueries({ queryKey: ['system-info'] })
      if (vars.postId) {
        queryClient.invalidateQueries({ queryKey: ['forum-post', vars.postId] })
      }
      toast.success('已取消收藏该评论')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '取消收藏评论失败')
    },
  })

  function isFavorited(postId: number) {
    return keySet.has(`qnhd:${postId}`)
  }

  function isCommentFavorited(commentKey: string) {
    return commentKeySet.has(commentKey)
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

  function toggleComment(input: FavoriteCommentInput) {
    if (isCommentFavorited(input.commentKey)) {
      removeCommentMutation.mutate({
        commentKey: input.commentKey,
        postId: input.postId,
      })
    } else {
      saveCommentMutation.mutate(input)
    }
  }

  return {
    keySet,
    commentKeySet,
    isFavorited,
    isCommentFavorited,
    toggleQnhd,
    toggleComment,
    removeComment: (commentKey: string, postId?: number) =>
      removeCommentMutation.mutate({ commentKey, postId }),
    isBusy:
      saveMutation.isPending ||
      removeMutation.isPending ||
      saveCommentMutation.isPending ||
      removeCommentMutation.isPending,
  }
}
