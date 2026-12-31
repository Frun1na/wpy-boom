import { useEffect } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

export function ImageLightbox({
  images,
  index,
  onClose,
  onChangeIndex,
}: {
  images: string[]
  index: number | null
  onClose: () => void
  onChangeIndex: (idx: number) => void
}) {
  useEffect(() => {
    if (index === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && index > 0) onChangeIndex(index - 1)
      if (e.key === 'ArrowRight' && index < images.length - 1) onChangeIndex(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, images.length, onClose, onChangeIndex])

  if (index === null || !images[index]) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="fixed top-4 right-4 inline-flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
        aria-label="关闭预览"
      >
        <X className="size-5" />
      </button>

      {index > 0 ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onChangeIndex(index - 1)
          }}
          className="fixed left-4 inline-flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          aria-label="上一张"
        >
          <ChevronLeft className="size-5" />
        </button>
      ) : null}

      <img
        src={images[index]}
        alt={`预览 ${index + 1}`}
        className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      />

      {index < images.length - 1 ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onChangeIndex(index + 1)
          }}
          className="fixed right-4 inline-flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          aria-label="下一张"
        >
          <ChevronRight className="size-5" />
        </button>
      ) : null}

      {images.length > 1 ? (
        <span className="fixed bottom-5 rounded-full bg-black/60 px-3 py-1 text-xs text-white tabular-nums">
          {index + 1} / {images.length}
        </span>
      ) : null}
    </div>
  )
}
