import { RenderingPort } from '@/application/ports/RenderingPort';
import { ImageExportPort } from '@/application/ports/ImageExportPort';
import { ImageFormat } from '@/domain/value-objects/ImageFormat';
import type { AnimationEncoding } from '@/lib/encodeAnimation';

/** Free-running motion gets 2.4s. Longer loops use at most 15 seconds worth of frames. */
const ANIM = { fps: 15, seconds: 2.4, maxFrames: 225, maxSize: 480 } as const;

/**
 * Use case for exporting the current edit to a downloadable file.
 *
 * A still edit exports as a single image at the source's native resolution. An
 * animated edit (a time- or feedback-driven effect like wave or echo) would freeze
 * to one arbitrary frame that way — so it instead captures a run of frames and
 * encodes them into an animation (MP4, or GIF where WebCodecs is unavailable),
 * preserving the motion the user sees.
 */
export class ExportCanvasUseCase {
  constructor(
    private readonly renderingPort: RenderingPort,
    private readonly imageExport: ImageExportPort
  ) {}

  /**
   * Export the current edit as a download. The extension is chosen by content:
   * `.mp4` (or `.gif` on browsers without WebCodecs) for an animated edit,
   * otherwise the still format's extension.
   *
   * @param baseName - The filename without extension
   * @param format - Still image format (PNG, JPEG, WebP) — ignored when animated
   */
  async execute(baseName: string, format: ImageFormat = ImageFormat.PNG): Promise<void> {
    // Guard that a canvas exists before asking the renderer to encode it.
    if (!this.renderingPort.getCanvas()) {
      throw new Error('No canvas available for export');
    }

    const revision = this.renderingPort.editRevision;
    const animation = await this.encodeAnimatedEdit();
    if (revision !== this.renderingPort.editRevision) throw Error('The edit changed during export.');
    if (animation) {
      const blob = new Blob([animation.bytes], { type: animation.mimeType });
      this.imageExport.download(blob, `${baseName}.${animation.extension}`);
      return;
    }

    const blob = await this.renderingPort.exportCanvas(format);
    if (revision !== this.renderingPort.editRevision) throw Error('The edit changed during export.');
    const ext = format.getMimeType().split('/')[1].replace('jpeg', 'jpg');
    this.imageExport.download(blob, `${baseName}.${ext}`);
  }

  /**
   * The current edit as an encoded animation, or null for a still.
   * An incomplete capture is an error, never a successful still export.
   * Shared by the download above and the save path, so capture settings and
   * format choice are decided once.
   */
  async encodeAnimatedEdit(): Promise<AnimationEncoding | null> {
    if (!this.renderingPort.isAnimated()) return null;
    const seconds = this.renderingPort.loopSeconds?.() ?? ANIM.seconds;
    const frameCount = Math.min(ANIM.maxFrames, Math.round(seconds * ANIM.fps));
    const fps = frameCount / seconds;
    return this.renderingPort.captureAnimationFrames({ frameCount, fps, maxSize: ANIM.maxSize }, async frames => {
      const { encodeAnimation } = await import('@/lib/encodeAnimation');
      let count = 0;
      const result = await encodeAnimation({
        width: frames.width, height: frames.height,
        *[Symbol.iterator]() {
          count = 0;
          for (const frame of frames) {
            count++;
            yield frame;
          }
        },
      }, fps);
      if (count !== frameCount) throw Error('Animation capture was incomplete.');
      return result;
    });
  }
}
