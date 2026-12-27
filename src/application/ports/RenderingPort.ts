import { RenderLayout } from '@/domain/rendering/RenderLayout';
import { SoundRouting } from '@/domain/audio/SoundBinding';
import type { SoundSample } from './SoundSessionPort';
import { Image } from '@/domain/models/Image';
import { Dimensions } from '@/domain/value-objects/Dimensions';
import { ImageFormat } from '@/domain/value-objects/ImageFormat';
import { ShaderEffect } from '@/types/shader';
import { ShaderInputVars } from '@/types/shader';

/**
 * One effect in a render chain: the resolved shader and the parameter values to
 * render it with. The pass's input texture is not named here — it is the chain
 * position (the source for the first pass, the previous pass's output after).
 */
export interface RenderPass {
  readonly effect: ShaderEffect;
  readonly params: ShaderInputVars;
  readonly sound?: SoundRouting;
}

/**
 * Port for rendering operations.
 * Abstracts away rendering engine specifics (Three.js, WebGL, Canvas, etc.)
 *
 * This is an OUTPUT port - the application uses this to render scenes.
 */
export interface SoundRenderInput {
  sample: () => SoundSample;
  active: () => boolean;
  reducedMotion: () => boolean;
}

/** A fresh iteration replays the same render from time zero, including feedback. */
export interface AnimationFrames extends Iterable<ImageData> {
  readonly width: number;
  readonly height: number;
}

export interface RenderingPort {
  /** Changes only when the source, layers or surface are replaced. */
  readonly editRevision?: number;
  waitForInputs?(): Promise<void>;
  clearEdit?(): void;
  setPreviewActive?(active: boolean): void;
  /** Live numeric modulation; omitted by offscreen/static renderers. */
  setSoundInput?(input: SoundRenderInput | null): void;
  /**
   * Render a chain of effects as a single GPU pipeline: the source flows through
   * each pass in order, each pass sampling the previous pass's output, and only
   * the final pass drawing to the canvas. Intermediate results stay on the GPU
   * (offscreen framebuffers) — no canvas readback, no async round-trip between
   * passes, so the whole chain is one synchronous, race-free render.
   *
   * @param source - The image the chain starts from
   * @param passes - The effects to fold over the source, in order
   * @param sourceSize - The source image's [width, height] in pixels, fed to
   *   each pass as the `resolution` uniform. Deliberately NOT the size of the
   *   buffer being drawn into, which follows the canvas in the editor and the
   *   image in export: sizing grain, dots and cells off the source is what
   *   makes the live view predict the exported file.
   */
  renderChain(
    source: Image,
    passes: ReadonlyArray<RenderPass>,
    sourceSize: [number, number]
  ): void;

  /**
   * Export the current edit to a blob at the source's native resolution.
   *
   * @param format - The image format (PNG, JPEG, WebP)
   * @returns A blob containing the exported image
   */
  exportCanvas(format: ImageFormat): Promise<Blob>;

  /**
   * Run `body` against the canvas while it holds the current edit rendered at
   * the source's native resolution, then restore the display render. This is
   * the one correct way to read the canvas for saving: the display buffer's
   * size is a rendering detail (letterbox fit × devicePixelRatio, or a default
   * before layout settles) and capturing it directly bakes that size — and any
   * mismatch with the image's aspect — into the exported pixels.
   */
  exportAtSourceSize<T>(body: (canvas: HTMLCanvasElement) => Promise<T>): Promise<T>;

  /**
   * Whether the current edit animates — it has a time- or feedback-driven effect,
   * so it redraws continuously and a single-frame export would freeze the motion.
   */
  isAnimated(): boolean;
  /** Preferred clip length for a periodic edit. Unspecified for free-running motion. */
  loopSeconds?(): number | undefined;

  /**
   * Render a run of frames of the current animated edit at evenly stepped times,
   * each sized to fit `maxSize` on its longest side (aspect preserved). The frames
   * are read lazily inside the capture scope so encoders can provide backpressure.
   */
  captureAnimationFrames<T>(
    opts: { frameCount: number; fps: number; maxSize: number },
    consume: (frames: AnimationFrames) => Promise<T>
  ): Promise<T>;

  /**
   * Get the current canvas element for external operations
   *
   * @returns The canvas element or null if not available
   */
  getCanvas(): HTMLCanvasElement | null;

  /**
   * Update canvas dimensions
   *
   * @param dimensions - New canvas dimensions
   */
  updateDimensions(dimensions: Dimensions, layout?: RenderLayout): void;

  /**
   * Clean up rendering resources
   */
  dispose(): void;
}
