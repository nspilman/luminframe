import { ParameterRenderer } from '../types';
import { ShaderInputDefinition } from '@/types/shader';
import { vectorControl } from '@/lib/shaders/controlPresentation';
import { ParameterSlider } from './ParameterSlider';

/**
 * Renderer for vec2 parameters
 */
export class Vec2Renderer implements ParameterRenderer<[number, number]> {
  canRender(param: ShaderInputDefinition): boolean {
    return param.type === 'vec2';
  }

  render(
    param: ShaderInputDefinition,
    value: [number, number],
    onChange: (value: [number, number]) => void
  ) {
    if (param.type !== 'vec2') return null;
    const { labels, min, max, step } = vectorControl(param);
    const [x, y] = value;
    return (
      <fieldset className="min-w-0 space-y-3">
        <legend className="text-sm font-medium">{param.label}</legend>
        {([0, 1] as const).map(i => (
          <ParameterSlider
            key={i}
            label={param.label}
            axis={labels[i]}
            min={min[i]}
            max={max[i]}
            step={step[i]}
            value={value[i]}
            onChange={next => onChange(i === 0 ? [next, y] : [x, next])}
          />
        ))}
      </fieldset>
    );
  }
}
