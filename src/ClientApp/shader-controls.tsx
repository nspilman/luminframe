'use client'

import { controlInputs, degreeReadout } from '@/lib/shaders/controlPresentation'
import { soundRoutes, type SoundRouting } from '@/domain/audio/SoundBinding'
import { ReactNode } from 'react'
import { ShaderEffect, ShaderInputVars } from '@/types/shader'
import { useParameterRegistry } from '@/parameters'

type ShaderControlsProps = {
  sound?: SoundRouting
  soundControl?: (key: string) => ReactNode
  effect: ShaderEffect
  values: ShaderInputVars
  onChange: (key: keyof ShaderInputVars, value: ShaderInputVars[string]) => void
}

export function ShaderControls({ effect, values, onChange, soundControl, sound }: ShaderControlsProps) {
  const paramRegistry = useParameterRegistry()

  return (
    <div className="space-y-6">
      {[...controlInputs(effect)].map(([key, input]) => {
        if (effect.officialKey === 'lightThresholdSwap' && key === 'transitionAmount' &&
            (values.transitionSize ?? effect.defaultValues.transitionSize) === 0 &&
            !soundRoutes(sound).some(r => r.target === 'transitionSize' || r.target === 'transitionAmount')) {
          return <p key={key} className="text-xs text-zinc-400">Increase Feather Radius to adjust Feather Amount.</p>
        }

        // The input descriptor is what the renderer consumes directly — no
        // bridging type. Pick the control by its type, seed it with the live
        // value (falling back to the effect's default when the key is unset).
        const renderer = paramRegistry.getRenderer(input)

        if (!renderer) {
          console.warn(`No renderer found for parameter type: ${input.type}`)
          return null
        }

        const value = values[key] ?? effect.defaultValues[key]

        return (
          <div key={key}>
            {renderer.render(input, value, v => onChange(key, v), degreeReadout(effect, key))}
            {input.type === 'range' && soundControl?.(key)}
          </div>
        )
      })}
    </div>
  )
}
