import { Dimensions } from '../value-objects/Dimensions';

/**
 * Image data containing the source URL and optional blob
 */
export interface ImageData {
  readonly url: string;
  readonly blob?: Blob;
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

    return new Promise((resolve, reject) => {
      const img = new window.Image();
      const url = URL.createObjectURL(file);

      img.onload = () => {
        try {
          const dimensions = new Dimensions(img.width, img.height);
          const image = new Image(
            crypto.randomUUID(),
            dimensions,
            { url, blob: file }
          );
          resolve(image);
        } catch (error) {
          URL.revokeObjectURL(url);
          reject(error);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to load image'));
      };

      img.src = url;
    });
  }

  /**
   * Load image from a URL
   */
  static async fromUrl(url: string): Promise<Image> {
    return new Promise((resolve, reject) => {
      const img = new window.Image();

      img.onload = () => {
        try {
          const dimensions = new Dimensions(img.width, img.height);
          const image = new Image(
            crypto.randomUUID(),
            dimensions,
            { url }
          );
          resolve(image);
        } catch (error) {
          reject(error);
        }
      };

      img.onerror = () => {
        // A saved image URL can contain the entire private photo.
        reject(new Error('Could not read this image. Check the file or try a different copy.'));
      };

      img.crossOrigin = 'anonymous';
      img.src = url;
    });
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
