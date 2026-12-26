import { Image } from './Image';
import { Dimensions } from '../value-objects/Dimensions';

describe('Image', () => {
  describe('constructor', () => {
    it('should create valid image', () => {
      const dimensions = new Dimensions(100, 100);
      const image = new Image('test-id', dimensions, { url: 'test.jpg' });

      expect(image.id).toBe('test-id');
      expect(image.dimensions).toBe(dimensions);
      expect(image.data.url).toBe('test.jpg');
    });

    it('should throw error for empty ID', () => {
      const dimensions = new Dimensions(100, 100);
      expect(() => new Image('', dimensions, { url: 'test.jpg' }))
        .toThrow('Image ID is required');
    });

    it('should throw error for empty URL', () => {
      const dimensions = new Dimensions(100, 100);
      expect(() => new Image('test-id', dimensions, { url: '' }))
        .toThrow('Image URL is required');
    });
  });

  describe('getDimensions', () => {
    it('should return dimensions', () => {
      const dimensions = new Dimensions(100, 100);
      const image = new Image('test-id', dimensions, { url: 'test.jpg' });

      expect(image.getDimensions()).toBe(dimensions);
    });
  });

  const file = new File(['pixels'], 'test.png', { type: 'image/png' });
  function simulateImage(event: 'load' | 'error', width = 100, height = 200) {
    const img = document.createElement('img');
    img.width = width;
    img.height = height;
    jest.spyOn(window, 'Image').mockImplementation(() => img);
    jest.spyOn(img, 'src', 'set').mockImplementation(() => {
      queueMicrotask(() => img.dispatchEvent(new Event(event)));
    });
    return img;
  }

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe('fromFile', () => {
    it('loads the file and owns its blob URL', async () => {
      simulateImage('load');
      const image = await Image.fromFile(file);
      expect(image.dimensions).toEqual(new Dimensions(100, 200));
      expect(image.data.blob).toBe(file);
      expect(image.data.url).toMatch(/^blob:/);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      image.dispose();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(image.data.url);
    });

    it('rejects non-image files before creating a URL', async () => {
      const text = new File(['test'], 'test.txt', { type: 'text/plain' });
      await expect(Image.fromFile(text)).rejects.toThrow('File must be an image');
      expect(URL.createObjectURL).not.toHaveBeenCalled();
    });

    it.each([
      ['error', 100, 'Failed to load image'],
      ['load', 0, 'positive'],
    ] as const)('revokes the URL on %s with width %i', async (event, width, message) => {
      simulateImage(event, width);
      jest.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:failed');
      await expect(Image.fromFile(file)).rejects.toThrow(message);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:failed');
    });
  });

  describe('fromUrl', () => {
    it('loads the original URL anonymously', async () => {
      const img = simulateImage('load', 300, 400);
      const url = 'https://example.com/image.jpg';
      const image = await Image.fromUrl(url);
      expect(img.crossOrigin).toBe('anonymous');
      expect(image.dimensions).toEqual(new Dimensions(300, 400));
      expect(image.data).toEqual({ url });
      expect(image.data.blob).toBeUndefined();
    });

    it('keeps private image data out of load errors', async () => {
      simulateImage('error');
      await expect(Image.fromUrl('data:image/png;base64,PRIVATE'))
        .rejects.toThrow(/^Could not read this image\. Check the file or try a different copy\.$/);
    });
  });

  describe('dispose', () => {
    it.each(['https://example.com/image.jpg', 'blob:borrowed'])('leaves unowned URL %s alone', url => {
      new Image('test-id', new Dimensions(100, 100), { url }).dispose();
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });
  });
});
