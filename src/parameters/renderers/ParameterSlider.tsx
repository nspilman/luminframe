import { Slider } from '@/components/ui/slider'
import type { RangeInputDefinition } from '@/types/shader'

type Props = Pick<RangeInputDefinition, 'label' | 'min' | 'max' | 'step'> & {
  formatValue?: (value: number) => string
  axis?: string
  value: number
  onChange: (value: number) => void
}

// Include the starting offset so a range of 0.05…0.95 with step 0.1
// doesn't display its first position as 0.1.
function decimals(value: number) {
  const [mantissa, exponent = '0'] = String(value).split('e')
  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent))
}

export function ParameterSlider({ label, axis, min, max, step, value, formatValue, onChange }: Props) {
  const places = Math.max(decimals(min), decimals(max), decimals(step))
  const format = formatValue ?? ((n: number) => places <= 10 ? n.toFixed(places) : String(n))
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className={axis ? 'text-xs text-zinc-300' : 'text-sm font-medium'}>{axis ?? label}</span>
        <span className="text-sm text-zinc-300 tabular-nums">{format(value)}</span>
      </div>
      <Slider
        aria-label={axis ? `${label} ${axis}` : label}
        aria-valuetext={formatValue?.(value)}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
      />
      {!axis && (
        <div className="flex justify-between text-xs text-zinc-400 tabular-nums">
          <span>{format(min)}</span>
          <span>{format(max)}</span>
        </div>
      )}
    </div>
  )
}
