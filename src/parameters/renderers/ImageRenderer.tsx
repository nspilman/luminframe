import { ParameterRenderer } from '../types';
import { ShaderInputDefinition } from '@/types/shader';
import { Image } from '@/domain/models/Image';
import { ImageUpload } from '@/ClientApp/image-upload';

/**
 * Renderer for image parameters
 */
export class ImageRenderer implements ParameterRenderer<Image | null> {
  canRender(param: ShaderInputDefinition): boolean {
    return param.type === 'image';
  }

  render(
    param: ShaderInputDefinition,
    value: Image | null,
    onChange: (value: Image | null) => void
  ) {
    return <ImageUpload label={param.label} value={value} onChange={onChange} />;
  }
}
