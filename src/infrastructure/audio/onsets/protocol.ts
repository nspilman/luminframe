// Keep bounded previews on the same chunk boundaries and context as full-song analysis.
export const ONSET_CHUNK_SECONDS = 8
export const ONSET_PADDING_SECONDS = 1
export interface HitMap { hits: number[]; lowHits: number[] }
export type DetectorMessage =
  // Progress carries newly finalized events, never the whole accumulated map.
  | ({ type:'progress'; progress:number; analyzedUntil:number } & HitMap)
  | ({ type:'complete'; elapsedMs:number; analyzedUntil:number; detector:unknown } & HitMap)
  | { type:'error'; message:string }
export interface AnalysisProgress extends HitMap { analyzedUntil:number }
export type AnalysisResult = HitMap & { elapsedMs:number; analyzedUntil:number }
