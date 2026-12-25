import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Color } from '@/domain/value-objects/Color'

interface ColorPickerProps {
  label: string
  color: Color
  setColor: (color: Color) => void
}

export function ColorPicker({ label, color, setColor }: ColorPickerProps) {
  const id = useId()
  const hex = color.toHex()
  const rgb = [color.r, color.g, color.b].map(channel => channel.toFixed(3)).join(', ')
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="font-mono text-xs text-zinc-300">{hex}</span>
      </div>
      <Input
        id={id}
        type="color"
        value={hex}
        onChange={event => setColor(Color.fromHex(event.target.value))}
        className="h-10 w-full cursor-pointer p-1"
      />
      <div className="text-xs text-zinc-400 tabular-nums">RGB [{rgb}]</div>
    </div>
  )
}
