import type { StrongRef } from '@/types/atproto'

export const LUMINFRAME_PAGE_COLLECTION = 'com.luminframe.page'

export interface LuminframePageRecord {
  $type: 'com.luminframe.page'
  name: string
  description?: string
  visualizer: StrongRef
  createdAt: string
}

export interface LuminframePageParts {
  name: string
  description?: string
  visualizer: StrongRef
  createdAt: string
}

export function buildLuminframePageRecord(parts: LuminframePageParts): LuminframePageRecord {
  const record: LuminframePageRecord = {
    $type: 'com.luminframe.page',
    name: parts.name.trim() || 'Luminframe visualizer',
    visualizer: { uri: parts.visualizer.uri, cid: parts.visualizer.cid },
    createdAt: parts.createdAt,
  }
  if (parts.description?.trim()) record.description = parts.description.trim()
  return record
}
