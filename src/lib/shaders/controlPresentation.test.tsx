import { fireEvent, render, screen } from '@testing-library/react'
import { SoundConnection } from '@/components/sound/SoundControls'
import { zeroSignals } from '@/domain/audio/SoundAnalysis'
import type { ShaderEffect, ShaderType } from '@/types/shader'
import { angleUnits, degreeReadout } from './controlPresentation'
import { stillEffect } from './testEffects'

jest.mock('@/components/sound/sound.css', () => ({}))
jest.mock('@/components/sound/SoundDebugPanel', () => ({ SoundDebugPanel: () => null }))

function slider(officialKey: ShaderType | undefined, key: string, label = 'Rotation'): ShaderEffect {
  return {
    ...stillEffect, officialKey,
    inputs: { [key]: { type: 'range', label, min: 0, max: Math.PI * 2, step: 0.01 } },
  }
}

it.each<[ShaderType, string]>([
  ['kaleidoscope', 'rotation'], ['rgbSplit', 'angle'], ['lightLeak', 'angle'],
  ['halftone', 'angle'], ['echo', 'rotate'], ['hueRotate', 'rotation'], ['swirl', 'amount'],
])('reports how the editor displays %s.%s without changing native values', (type, key) => {
  const effect = slider(type, key)
  expect(angleUnits(effect, key)).toEqual({ unit: 'radians', displayUnit: 'degrees', displayScale: 180 / Math.PI })
  const readout = degreeReadout(effect, key)
  expect(readout?.(Math.PI / 2)).toBe('90°')
  expect(readout?.(0.01)).toBe('0.6°')
})

it('keeps declared degree ranges and legacy text angles in their original units', () => {
  for (const effect of [slider('textOverlay', 'textAngle'), slider(undefined, 'angleDeg', 'Direction (°)')]) {
    const key = Object.keys(effect.inputs)[0]
    expect(angleUnits(effect, key)).toEqual({ unit: 'degrees', displayUnit: 'degrees', displayScale: 1 })
    expect(degreeReadout(effect, key)?.(2.25)).toBe('2.25°')
  }
})

it('does not infer angles from a namesake key, an absent control or a non-range label', () => {
  expect(angleUnits(slider(undefined, 'rotation'), 'rotation')).toBeUndefined()
  expect(angleUnits(slider('kaleidoscope', 'segments'), 'rotation')).toBeUndefined()
  expect(angleUnits({ ...stillEffect, inputs: { title: { type: 'text', label: 'Direction (°)' } } }, 'title')).toBeUndefined()
})

it('shows resting, live and peak angles in degrees and sends edited peaks back in radians', () => {
  const change = jest.fn()
  render(<SoundConnection target="rotation" effect={slider('kaleidoscope', 'rotation')}
    values={{ rotation: Math.PI / 2 }} signals={{ ...zeroSignals(), level: 0.5 }} reducedMotion={false}
    binding={{ target: 'rotation', feature: 'level', enabled: true, depth: 0.25, peak: Math.PI }}
    onChange={change} />)
  expect(screen.getByLabelText('Resting Rotation 90°; live 135°')).toBeInTheDocument()
  const peak = screen.getByRole('slider', { name: 'Peak Rotation' })
  expect(peak).toHaveAttribute('aria-valuetext', '180°')
  fireEvent.change(peak, { target: { value: String(Math.PI * 1.5) } })
  expect(change).toHaveBeenCalledWith([expect.objectContaining({ peak: Math.PI * 1.5 })])
})
