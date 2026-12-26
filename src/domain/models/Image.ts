import type { ImageCredit } from './ImageCredit'
import { Dimensions } from '../value-objects/Dimensions';

/**
 * Image data containing the source URL and optional blob
 */
export interface ImageData {
  readonly url: string;
  readonly blob?: Blob;
  readonly credit?: ImageCredit;
}

/**
 * Domain model for an image with dimensions and data.
 * Abstracts away rendering library specifics (Three.js Texture, etc.)
 */
export class Image {
  constructor(
    public readonly id: string,
    public readonly dimensions: Dimensions,
    public readonly data: ImageData
  ) {
    if (!id) {
      throw new Error('Image ID is required');
    }
    if (!data.url) {
      throw new Error('Image URL is required');
    }
  }

  /**
   * Get the dimensions of the image
   */
  getDimensions(): Dimensions {
    return this.dimensions;
  }

  /**
   * Load image from a File object
   */
  static async fromFile(file: File): Promise<Image> {
    if (!file.type.startsWith('image/')) {
      throw new Error(`File must be an image, got ${file.type}`);
    }

    const url = URL.createObjectURL(file);
    try {
      return await Image.load({ url, blob: file });
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }

  static fromUrl(url: string, credit?: ImageCredit): Promise<Image> {
    return Image.load({ url, credit });
  }

  private static async load(data: ImageData): Promise<Image> {
    const img = new window.Image();
    if (!data.blob) img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      // A saved URL can contain the entire private photo.
      img.onerror = () => reject(new Error(data.blob
        ? 'Failed to load image'
        : 'Could not read this image. Check the file or try a different copy.'));
      img.src = data.url;
    });
    return new Image(crypto.randomUUID(), new Dimensions(img.width, img.height), data);
  }

  /**
   * Release the URL when the owning document drops its final reference.
   */
  dispose(): void {
    // Only revoke blob URLs (ones we created)
    if (this.data.blob && this.data.url.startsWith('blob:')) {
      URL.revokeObjectURL(this.data.url);
    }
  }
}
