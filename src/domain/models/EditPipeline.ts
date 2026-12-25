import type { StrongRef } from '@/types/atproto'
import { SoundRouting } from '@/domain/audio/SoundBinding'
import { Image } from './Image'
import { EffectKey, ShaderInputVars } from '@/types/shader'

/**
 * A single effect committed into an edit: its type and the parameter values it
 * was committed with. Immutable — operations on the pipeline return new values.
 */
export interface AppliedEffect {
  readonly type: EffectKey
  readonly params: ShaderInputVars
  /** Muted: the effect keeps its place and params but is skipped when rendering. */
  readonly hidden?: boolean
  readonly sound?: SoundRouting
}

/**
 * The center the editor organizes around: an ordered stack of committed
 * effects, folded over a source. "Apply" appends, and undo, reorder, and
 * before/after are all views onto this one structure rather than separate
 * features — which is why the edit is modelled as a pipeline.
 *
 * A photo and its provenance travel together through history.
 * Every operation returns a new EditPipeline; instances are never mutated.
 */
export class EditPipeline {
  private constructor(
    public readonly source: Image | null,
    public readonly effects: readonly AppliedEffect[],
    public readonly remixOf: StrongRef | null = null
  ) {}

  /** An edit with no source and no committed effects. */
  static empty(): EditPipeline {
    return new EditPipeline(null, [])
  }

  /** The same edit anchored to a (new) source image. */
  withSource(source: Image, remixOf: StrongRef | null = null): EditPipeline {
    return new EditPipeline(source, this.effects, remixOf)
  }

  /** A recipe can be chosen before or after the photo. Keep any existing provenance. */
  withEffects(effects: readonly AppliedEffect[]): EditPipeline {
    // Repeated uses of one step need distinct identities for subsequent retuning.
    return new EditPipeline(this.source, effects.map(step => ({ ...step })), this.remixOf)
  }

  /** A trial is either one new layer or a replacement of one existing occurrence. */
  preview(type: EffectKey | null, params: ShaderInputVars, index: number | null, sound?: SoundRouting) {
    if (!type) return this
    if (index === null) return this.append(type, params, false, sound)
    if (this.effects[index]?.type !== type) throw Error('The layer being edited changed.')
    return this.replaceAt(index, params, sound ?? [])
  }

  get visibleEffects() {
    return this.effects.filter(e => !e.hidden)
  }

  /** Commit an effect on top of the pipeline. */
  append(type: EffectKey, params: ShaderInputVars, hidden?: boolean, sound?: SoundRouting): EditPipeline {
    return new EditPipeline(
      this.source,
      [...this.effects, { type, params, ...(hidden ? { hidden } : {}), ...(sound ? { sound } : {}) }],
      this.remixOf
    )
  }

  /**
   * Retune the effect at `index` — same effect, same place in the order, new
   * parameter values. The counterpart to `append`: that one adds a step, this
   * one revises a step already standing. An out-of-range index is a no-op.
   * An omitted sound connection preserves the existing one; disable a
   * connection with enabled:false.
   * Revising also clears `hidden`: retuning a step you cannot see is
   * meaningless, so touching its knobs is the gesture that reveals it.
   */
  replaceAt(index: number, params: ShaderInputVars, sound?: SoundRouting): EditPipeline {
    if (index < 0 || index >= this.effects.length) {
      return this
    }
    return new EditPipeline(
      this.source,
      this.effects.map((e, i) =>
        i === index ? { type: e.type, params, ...((sound ?? e.sound) ? { sound: sound ?? e.sound } : {}) } : e
      ),
      this.remixOf
    )
  }

  /**
   * Flip the effect at `index` between shown and hidden — muted, not removed:
   * it keeps its params and its place in the order. An out-of-range index is a
   * no-op.
   */
  toggleHiddenAt(index: number): EditPipeline {
    if (index < 0 || index >= this.effects.length) {
      return this
    }
    return new EditPipeline(
      this.source,
      this.effects.map((e, i) => (i === index ? { ...e, hidden: !e.hidden } : e)),
      this.remixOf
    )
  }

  /** Drop the effect at `index`. An out-of-range index is a no-op. */
  removeAt(index: number): EditPipeline {
    if (index < 0 || index >= this.effects.length) {
      return this
    }
    return new EditPipeline(
      this.source,
      this.effects.filter((_, i) => i !== index),
      this.remixOf
    )
  }

  /**
   * Move the effect at `from` to position `to`, shifting the rest. Order is the
   * edit — effects fold in sequence, so reordering changes the result. An
   * out-of-range index is a no-op.
   */
  move(from: number, to: number): EditPipeline {
    const last = this.effects.length - 1
    if (from < 0 || from > last || to < 0 || to > last || from === to) {
      return this
    }
    const next = [...this.effects]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return new EditPipeline(this.source, next, this.remixOf)
  }
}
