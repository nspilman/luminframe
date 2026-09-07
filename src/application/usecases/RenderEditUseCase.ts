import { SoundBinding } from '@/domain/audio/SoundBinding';
import { RenderingPort, RenderPass } from '@/application/ports/RenderingPort';
import { ShaderRepositoryPort } from '@/application/ports/ShaderRepositoryPort';
import { EditPipeline } from '@/domain/models/EditPipeline';
import { EffectKey, ShaderInputVars } from '@/types/shader';

/**
 * A live effect being tuned on top of the committed pipeline. Committing
 * (Apply) appends to the pipeline and opens a fresh draft. Usually one at a
 * time — a staged Look is a whole chain of them.
 */
export interface DraftEffect {
  type: EffectKey;
  params: ShaderInputVars;
  sound?: SoundBinding;
}

/**
 * Renders an edit: the committed pipeline folded over the source, then the live
 * draft on top.
 *
 * This use case only assembles the work — it resolves each effect type to its
 * shader and hands the ordered list to the rendering port as a single chain. The
 * port runs it as one synchronous GPU pipeline (each pass samples the previous
 * pass's output in an offscreen framebuffer), so there is no canvas readback and
 * no async round-trip between passes.
 *
 * The drafts list is empty when nothing is being tuned (the landing state,
 * before the user picks an effect). With no drafts and no committed effects
 * the chain is empty — the port renders the source unchanged, so the
 * original shows until an effect is chosen.
 */
export class RenderEditUseCase {
  constructor(
    private readonly shaders: ShaderRepositoryPort,
    private readonly rendering: RenderingPort
  ) {}

  execute(
    pipeline: EditPipeline,
    drafts: readonly DraftEffect[],
    sourceSize: [number, number]
  ): void {
    if (!pipeline.source) {
      return;
    }

    // Hidden effects stay in the pipeline (params, order, undo history) but
    // contribute no pass — muted, not removed. Filtering here, at the one
    // door every render walks through, keeps canvas, download, and save
    // showing the same picture.
    const passes: RenderPass[] = [
      ...pipeline.effects.filter((effect) => !effect.hidden).map((effect) => ({
        effect: this.shaders.getShader(effect.type),
        params: effect.params,
        ...(effect.sound ? { sound: effect.sound } : {}),
      })),
      ...drafts.map((draft) => ({ effect: this.shaders.getShader(draft.type), params: draft.params, ...(draft.sound ? { sound: draft.sound } : {}) })),
    ];

    this.rendering.renderChain(pipeline.source, passes, sourceSize);
  }
}
