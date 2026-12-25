import { ShaderRepositoryPort } from '@/application/ports/ShaderRepositoryPort'
import { EffectKey, EffectRegistry, ShaderEffect } from '@/types/shader'

/**
 * A catalog can change while an edit is open. Keep the first definition used
 * by the edit until nothing, including undo, references it. Discovery always
 * reflects the current catalog.
 */
export class InMemoryShaderRepositoryAdapter implements ShaderRepositoryPort {
  private catalog: EffectRegistry = {}
  private retained: EffectRegistry = {}
  private references = new Set<EffectKey>()
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getRetained = () => this.retained

  /** A preview surface registers its own provisional definition. */
  register(key: EffectKey, effect: ShaderEffect): void {
    this.replace({ ...this.catalog, [key]: effect })
  }

  replace(catalog: EffectRegistry): void {
    this.catalog = catalog
    this.reconcile()
  }

  retain(keys: Iterable<EffectKey>): void {
    this.references = new Set(keys)
    this.reconcile()
  }

  private reconcile(): void {
    const next: EffectRegistry = {}
    for (const key of this.references) {
      if (Object.hasOwn(this.retained, key)) next[key] = this.retained[key]
      else if (Object.hasOwn(this.catalog, key)) next[key] = this.catalog[key]
    }
    if (Object.keys(next).length === Object.keys(this.retained).length &&
        Object.keys(next).every((key) => next[key] === this.retained[key])) return
    this.retained = next
    for (const listener of this.listeners) listener()
  }

  getShader(key: EffectKey): ShaderEffect {
    if (Object.hasOwn(this.retained, key)) return this.retained[key]
    if (Object.hasOwn(this.catalog, key)) return this.catalog[key]
    throw new Error(`Shader '${key}' not found. Available shaders: ${this.getAvailableTypes().join(', ')}`)
  }

  getAvailableTypes(): EffectKey[] {
    return Object.keys(this.catalog)
  }
}
