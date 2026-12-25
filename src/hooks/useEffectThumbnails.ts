import { useEffect, useRef, useState } from 'react'
import { Image } from '@/domain/models/Image'
import { EffectKey, ShaderEffect } from '@/types/shader'
import { renderEffectThumbnails } from '@/lib/effectThumbnails'

import type { AppliedEffect } from '@/domain/models/EditPipeline'

/** Render only visible choices. Keep finished tiles until the underlying picture or stack changes. */
export function useEffectThumbnails(
  source: Image | null,
  effects: Record<EffectKey, ShaderEffect>,
  stack: readonly AppliedEffect[],
  list: React.RefObject<HTMLDivElement>,
  sections: unknown,
  collapsed: readonly string[]
) {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({})
  const request = useRef<(key: string) => void>()
  useEffect(() => {
    setThumbnails({})
    if (!source) return
    let stopped = false
    let busy = false
    let timer: number
    const queued = new Set<string>()
    const seen = new Set<string>()
    const drain = async () => {
      if (stopped || busy || !queued.size) return
      busy = true
      const keys = Array.from(queued)
      queued.clear()
      try {
        const next = await renderEffectThumbnails(source, effects, stack, keys, () => stopped)
        if (!stopped) setThumbnails((current) => ({ ...current, ...next }))
      } catch {
        /* A tile can always fall back to its effect icon. */
      } finally {
        busy = false
        if (!stopped && queued.size) timer = window.setTimeout(drain, 60)
      }
    }
    request.current = (key) => {
      if (seen.has(key) || !effects[key]) return
      seen.add(key)
      queued.add(key)
      if (!busy && queued.size === 1) timer = window.setTimeout(drain, 60)
    }
    return () => {
      stopped = true
      request.current = undefined
      window.clearTimeout(timer)
    }
  }, [source, effects, stack])
  useEffect(() => {
    if (!list.current || !source) return
    const rows = list.current.querySelectorAll<HTMLElement>('[data-effect-key]')
    if (typeof IntersectionObserver === 'undefined') {
      rows.forEach((row) => request.current?.(row.dataset.effectKey!))
      return
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          request.current?.((entry.target as HTMLElement).dataset.effectKey!)
          observer.unobserve(entry.target)
        }
    })
    rows.forEach((row) => observer.observe(row))
    return () => observer.disconnect()
  }, [list, source, effects, stack, sections, collapsed])
  return thumbnails
}
