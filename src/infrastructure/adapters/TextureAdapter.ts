import { Texture, TextureLoader } from 'three';
import { Image } from '@/domain/models/Image';

/**
 * Handle for a Three.js texture that includes the source image
 */
export interface TextureHandle {
  readonly id: string;
  readonly texture: Texture;
  readonly source: Image;
}

/**
 * Adapter for creating and managing Three.js textures from domain Image models.
 * Abstracts Three.js details from the rest of the application.
 */
export class TextureAdapter {
  private textureLoader = new TextureLoader();
  private textureCache = new Map<string, TextureHandle & {
    ready: Promise<boolean>;
    cancel: () => void;
  }>();
  private onTextureLoadCallback?: () => void;

  /**
   * Set a callback to be called when a texture finishes loading
   */
  setOnTextureLoad(callback: () => void): void {
    this.onTextureLoadCallback = callback;
  }

  /**
   * Create a Three.js texture from a domain Image
   * Uses caching to avoid recreating textures for the same image
   */
  createTexture(image: Image): TextureHandle {
    // Check cache first
    const cached = this.textureCache.get(image.id);
    if (cached?.source === image) return cached;
    if (cached) this.disposeTexture(image.id);

    // Never reject an unobserved preview load. Captures check every input,
    // including secondary slots, and eviction settles outstanding waits.
    let finish!: (ok: boolean) => void;
    const ready = new Promise<boolean>(resolve => { finish = resolve; });
    const texture = this.textureLoader.load(
      image.data.url,
      // onLoad
      (tex) => {
        finish(true);
        const img = tex.image as { width?: number; height?: number } | undefined;
        console.log(`[texture] loaded ${img?.width ?? '?'}x${img?.height ?? '?'} for image ${image.id}`);
        // Trigger re-render callback
        if (this.textureCache.get(image.id)?.texture === tex && this.onTextureLoadCallback) {
          this.onTextureLoadCallback();
        }
      },
      // onProgress
      undefined,
      // onError
      (error) => {
        finish(false);
        console.error('[TextureAdapter] Failed to load texture:', image.id, error);
      }
    );

    const handle = {
      ready, cancel: () => finish(false),
      id: image.id,
      texture,
      source: image
    };

    this.textureCache.set(image.id, handle);
    return handle;
  }

  async waitForInputs(): Promise<void> {
    await Promise.all(Array.from(this.textureCache.values(), async handle => {
      if (!await handle.ready) throw Error('An image was replaced or could not be loaded.');
    }));
  }

  /**
   * Get a texture from cache by image ID
   */
  getTexture(imageId: string): TextureHandle | undefined {
    return this.textureCache.get(imageId);
  }

  /**
   * Check if a texture exists in cache
   */
  hasTexture(imageId: string): boolean {
    return this.textureCache.has(imageId);
  }

  /**
   * Dispose of a texture and remove from cache
   */
  disposeTexture(id: string): void {
    const handle = this.textureCache.get(id);
    if (handle) {
      handle.cancel();
      handle.texture.dispose();
      this.textureCache.delete(id);
    }
  }

  /** Keep only textures the current surface can draw. Undo can upload a borrowed image again. */
  retain(ids: ReadonlySet<string>): void {
    for (const id of this.textureCache.keys()) if (!ids.has(id)) this.disposeTexture(id);
  }

  /**
   * Clear all textures from cache and dispose of them
   */
  clearCache(): void {
    for (const id of this.textureCache.keys()) this.disposeTexture(id);
  }

  /**
   * Get the number of cached textures
   */
  get cacheSize(): number {
    return this.textureCache.size;
  }
}
