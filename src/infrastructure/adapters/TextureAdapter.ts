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
  private textureCache = new Map<string, TextureHandle>();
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
    if (cached) {
      return cached;
    }

    // Create new texture with callbacks
    const texture = this.textureLoader.load(
      image.data.url,
      // onLoad
      (tex) => {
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
        console.error('[TextureAdapter] Failed to load texture:', image.id, error);
      }
    );

    const handle: TextureHandle = {
      id: image.id,
      texture,
      source: image
    };

    this.textureCache.set(image.id, handle);
    return handle;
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
    this.textureCache.forEach(handle => {
      handle.texture.dispose();
    });
    this.textureCache.clear();
  }

  /**
   * Get the number of cached textures
   */
  get cacheSize(): number {
    return this.textureCache.size;
  }
}
