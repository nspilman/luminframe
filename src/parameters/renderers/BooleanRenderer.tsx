import { ParameterRenderer } from '../types';
import { ShaderInputDefinition } from '@/types/shader';
import { Switch } from '@/components/ui/switch';

/**
 * Renderer for boolean parameters
 */
export class BooleanRenderer implements ParameterRenderer<boolean> {
  canRender(param: ShaderInputDefinition): boolean {
    return param.type === 'boolean';
  }

  render(
    param: ShaderInputDefinition,
    value: boolean,
    onChange: (value: boolean) => void
  ) {
    return (
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="text-sm font-medium text-zinc-400">
          {param.label}
        </span>
        <Switch
          checked={value}
          onCheckedChange={onChange}
          className="data-[state=checked]:bg-violet-600"
        />
      </label>
    );
  }
}
