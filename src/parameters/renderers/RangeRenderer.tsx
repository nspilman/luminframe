import { ParameterRenderer } from '../types';
import { ShaderInputDefinition } from '@/types/shader';
import { ParameterSlider } from './ParameterSlider';

export class RangeRenderer implements ParameterRenderer<number> {
  canRender(param: ShaderInputDefinition): boolean {
    return param.type === 'range';
  }

  render(
    param: ShaderInputDefinition,
    value: number,
    onChange: (value: number) => void,
    formatValue?: (value: number) => string
  ) {
    if (param.type !== 'range') return null;
    return <ParameterSlider {...param} value={value} formatValue={formatValue} onChange={onChange} />;
  }
}
