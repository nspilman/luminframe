import { Braces, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { EffectParamDef } from '@/effects-contract'
import { freshControlLabel, OVERALL_STRENGTH_LABEL } from '@/effects-contract/controlLabels'

type ParamBuilderProps = {
  json: { text: string; errors: string[] } | null
  onJson: (text: string | null) => void
  params: readonly EffectParamDef[]
  onChange: (params: EffectParamDef[]) => void
}

/** A fresh param of the given kind, named uniquely against the existing set. */
export function newParam(type: EffectParamDef['type'], existing: readonly EffectParamDef[]): EffectParamDef {
  let name = 'amount'
  let n = 2
  while (existing.some((p) => p.name === name)) name = `amount${n++}`
  const param = initialParam(type, name)
  return { ...param, label: freshControlLabel(param, existing) }
}

function initialParam(type: EffectParamDef['type'], name: string): EffectParamDef {
  const base = { name, label: 'Amount' }
  switch (type) {
    case 'range':
      return { type, ...base, default: 0.5, min: 0, max: 1, step: 0.01 }
    case 'color':
      return { type, ...base, label: 'Color', default: [1, 1, 1] }
    case 'boolean':
      return { type, ...base, label: 'Toggle', default: false }
    case 'vec2':
      return { type, ...base, label: 'Point', default: [0.5, 0.5] }
    case 'image':
      return { type, ...base, label: 'Image' }
    case 'text':
      return { type, ...base, label: 'Text', default: '' }
  }
}

/**
 * Authoring the effect's editable parameters — the meta-form where each row
 * defines a knob the editor will later render. Numeric fields commit on blur
 * (half-typed numbers never reach the draft); the authoritative judgment of
 * names and bounds stays with parseEffectRecord in the validation loop, whose
 * errors name the offending param.
 */
export function ParamBuilder({ params, onChange, json, onJson }: ParamBuilderProps) {
  const jsonMode = json !== null
  const toggleJson = () => onJson(jsonMode ? null : JSON.stringify(params, null, 2))

  const patch = (index: number, changes: Partial<EffectParamDef>) => {
    onChange(params.map((p, i) => (i === index ? ({ ...p, ...changes } as EffectParamDef) : p)))
  }
  const remove = (index: number) => onChange(params.filter((_, i) => i !== index))

  // Committing a numeric field on blur; a non-finite entry leaves the value as it was.
  const numberField = (
    value: number,
    commit: (v: number) => void,
    label: string
  ) => (
    <Input
      type="number"
      defaultValue={value}
      key={value}
      step="any"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      onBlur={(e) => {
        const v = e.target.valueAsNumber
        if (!Number.isFinite(v)) e.currentTarget.value = String(value)
        else if (v !== value) commit(v)
      }}
      className="h-8 px-2 text-xs"
    />
  )

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-zinc-400">Params</h3>
        <div className="flex items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={toggleJson}
            aria-pressed={jsonMode}
            className={`gap-1 ${jsonMode ? 'text-violet-400' : 'text-zinc-300'}`}
          >
            <Braces className="h-3.5 w-3.5" />
            JSON
          </Button>
          {!jsonMode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange([...params, newParam('range', params)])}
              className="gap-1 text-zinc-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          )}
        </div>
      </div>
      {jsonMode && (
        <div className="space-y-2">
          <Textarea
            aria-invalid={json.errors.length > 0}
            value={json.text}
            onChange={(e) => onJson(e.target.value)}
            spellCheck={false}
            rows={Math.min(24, Math.max(8, json.text.split('\n').length + 1))}
            className="font-mono text-xs"
            aria-label="Params as JSON"
          />
          {json.errors.length > 0 && (
            <ul className="space-y-0.5 px-1 text-xs text-red-400">
              {json.errors.map((err, i) => (
                <li key={i}>✗ {err}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="px-1 text-xs text-zinc-400">
        Give each control a unique label. Every effect includes an {OVERALL_STRENGTH_LABEL} slider.
      </p>
      {!jsonMode && params.map((param, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-zinc-800/60 p-2">
          <div className="flex items-center gap-2">
            <Select
              value={param.type}
              onValueChange={(type) =>
                onChange(params.map((p, j) => (j === i ? { ...newParam(type as EffectParamDef['type'], params.filter((_, k) => k !== i)), name: p.name, label: p.label } : p)))
              }
            >
              <SelectTrigger aria-label={`Parameter ${i + 1} type`} className="h-8 w-24 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="range">range</SelectItem>
                <SelectItem value="color">color</SelectItem>
                <SelectItem value="boolean">boolean</SelectItem>
                <SelectItem value="vec2">vec2</SelectItem>
                <SelectItem value="image">image</SelectItem>
                <SelectItem value="text">text</SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              onClick={() => remove(i)}
              aria-label={`Remove ${param.name}`}
              className="ml-auto rounded p-1 text-zinc-600 hover:text-red-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">name (GLSL)</span>
              <Input
                aria-label={`Parameter ${i + 1} GLSL name`}
                value={param.name}
                onChange={(e) => patch(i, { name: e.target.value })}
                autoCapitalize="none"
                spellCheck={false}
                className="h-8 px-2 font-mono text-xs"
              />
            </div>
            <div>
              <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">label</span>
              <Input
                aria-label={`Parameter ${i + 1} label`}
                value={param.label}
                onChange={(e) => patch(i, { label: e.target.value })}
                className="h-8 px-2 text-xs"
              />
            </div>
          </div>
          {param.type === 'range' && (
            <div className="grid grid-cols-4 gap-2">
              {(['default', 'min', 'max', 'step'] as const).map((field) => (
                <div key={field}>
                  <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">{field}</span>
                  {numberField(param[field], (v) => patch(i, { [field]: v }), `${param.name} ${field}`)}
                </div>
              ))}
            </div>
          )}
          {param.type === 'color' && (
            <div className="grid grid-cols-3 gap-2">
              {(['r', 'g', 'b'] as const).map((channel, c) => (
                <div key={channel}>
                  <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">{channel} (0–1)</span>
                  {numberField(param.default[c], (v) => {
                    const next = [...param.default] as [number, number, number]
                    next[c] = v
                    patch(i, { default: next })
                  }, `${param.name} ${channel}`)}
                </div>
              ))}
            </div>
          )}
          {param.type === 'boolean' && (
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              <Switch checked={param.default} onCheckedChange={(v) => patch(i, { default: v })} />
              default on
            </label>
          )}
          {param.type === 'vec2' && (
            <div className="grid grid-cols-2 gap-2">
              {(['x', 'y'] as const).map((axis, c) => (
                <div key={axis}>
                  <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">{axis}</span>
                  {numberField(param.default[c], (v) => {
                    const next = [...param.default] as [number, number]
                    next[c] = v
                    patch(i, { default: next })
                  }, `${param.name} ${axis}`)}
                </div>
              ))}
            </div>
          )}
          {/* image needs no fields beyond name/label — an unfilled slot is a
              black texture by contract, so there is no default to author.
              vec2 track bounds are authored in JSON mode. */}
          {param.type === 'text' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">default</span>
                <Input
                  aria-label={`Parameter ${i + 1} default`}
                  value={param.default}
                  onChange={(e) => patch(i, { default: e.target.value })}
                  className="h-8 px-2 text-xs"
                />
              </div>
              <div>
                <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-zinc-500">placeholder</span>
                <Input
                  aria-label={`Parameter ${i + 1} placeholder`}
                  value={param.placeholder ?? ''}
                  onChange={(e) => patch(i, { placeholder: e.target.value || undefined })}
                  className="h-8 px-2 text-xs"
                />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
