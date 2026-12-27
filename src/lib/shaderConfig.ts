import { Color } from '@/domain/value-objects/Color';
import {
  ShaderInputDefinition,
  RangeInputDefinition,
  ImageInputDefinition,
} from '@/types/shader';

interface ShaderVariable {
  name: string;
  type: string;
  defaultValue: any;
  input: ShaderInputDefinition;
}

interface ShaderConfig {
  name: string;
  variables: ShaderVariable[];
  body: string;
  /** See ShaderEffect.animatedBy: the param that gates motion, 0 ⇒ still. */
  animatedBy?: string;
}

// Convert vec3 values to Color objects
const ensureColor = (value: number[] | Float32Array | Color | null | undefined): Color => {
  if (value === null || value === undefined) {
    return Color.fromRGB(0, 0, 0); // Safe default
  }
  if (value instanceof Color) {
    return value;
  }
  if (value instanceof Float32Array) {
    return Color.fromFloat32Array(value);
  }
  // Handle array
  const arr = Array.from(value);
  if (arr.length < 3) {
    // Pad with zeros
    while (arr.length < 3) arr.push(0);
  }
  return Color.fromRGB(arr[0], arr[1], arr[2]);
};

export const redirectEffectBody = (body: string): string => body
  .replace(/gl_FragColor/g, 'lfFragColor')
  .replace(/\bvoid\s+main\s*\(/, 'void lfEffectMain(');

/**
 * Wrap an effect body so its result is blended with the effect's input by an
 * `opacity` uniform (0 = input untouched, 1 = full effect). Applied to every
 * shader so each one gets an Opacity control for free.
 *
 * The effect writes to a temp `lfFragColor` rather than `gl_FragColor` —
 * reading `gl_FragColor` back is undefined in GLSL ES 1.00 — and the generated
 * main mixes the untouched pass input (`texture2D(imageTexture, vUv)`) with the
 * effect's output. Multi-pass: the "input" is the prior pass's result, so each
 * effect's opacity is its layer strength over the accumulated edit.
 */
export const wrapBodyWithOpacity = (body: string): string => {
  return `
vec4 lfFragColor;
${redirectEffectBody(body)}
void main() {
  lfEffectMain();
  vec4 lfSrcColor = texture2D(imageTexture, vUv);
  gl_FragColor = mix(lfSrcColor, lfFragColor, opacity);
}
`.trim();
};

const OPACITY_INPUT: RangeInputDefinition = {
  type: 'range',
  label: 'Opacity',
  min: 0,
  max: 1,
  step: 0.01,
};

export const createShaderRecord = (config: ShaderConfig) => {
  const declarationVars = Object.fromEntries(
    config.variables.map(v => [v.name, v.type])
  );
  declarationVars.resolution = "vec2"
  // Every effect blends against its input by `opacity` (see wrapBodyWithOpacity).
  declarationVars.opacity = "float"

  const defaultValues = Object.fromEntries(
    config.variables.map(v => [
      v.name,
      v.type === 'vec3'
        ? ensureColor(v.defaultValue)
        : v.defaultValue
    ])
  );
  defaultValues.opacity = 1.0

  const inputs = Object.fromEntries(
    config.variables.map(v => [v.name, v.input])
  );
  inputs.opacity = OPACITY_INPUT

  return {
    name: config.name,
    declarationVars,
    defaultValues,
    inputs,
    getBody: () => wrapBodyWithOpacity(config.body),
    // The body as the author wrote it, before opacity wrapping — what a
    // com.luminframe.effect record carries (the host re-wraps on hydration).
    // getBody hides this, and the publish direction needs it back.
    rawBody: config.body,
    ...(config.animatedBy ? { animatedBy: config.animatedBy } : {}),
  };
};

// Helper functions to make creating variables more declarative
const createVariable = (
  name: string,
  type: string,
  defaultValue: any,
  input: ShaderInputDefinition
): ShaderVariable => ({
  name,
  type,
  defaultValue,
  input
});

const createRangeInput = (
  label: string,
  min: number,
  max: number,
  step: number
): RangeInputDefinition => ({
  type: 'range',
  label,
  min,
  max,
  step
});

const createImageInput = (label: string): ImageInputDefinition => ({
  type: 'image',
  label
});

// You could also create more specific helpers for your common use cases:
export const createShaderVariable = (name: string) => ({
  asImage: (label: string) => 
    createVariable(name, 'sampler2D', null, createImageInput(label)),
  asRange: (label: string, defaultValue: number, min: number, max: number, step: number) =>
    createVariable(name, 'float', defaultValue, createRangeInput(label, min, max, step)),
  // Bounds are optional because a vec2 means two unrelated things in practice:
  // a pixel count (Pixelate's resolution) and a normalized point on the picture
  // (a position). The renderer's fallback suits the first, so the second has to
  // be able to say so — without bounds a 0–1 position gets a 0–100 track and
  // the effect lands off-screen at the first nudge.
  asVec2: (
    label: string,
    defaultX = 0,
    defaultY = 0,
    bounds?: { min: [number, number]; max: [number, number]; step: [number, number]; labels?: [string, string] }
  ) =>
    createVariable(name, 'vec2', [defaultX, defaultY], { type: 'vec2', label, ...bounds }),
  // A vec3 uniform is edited in the UI as a color, so the input type is 'color'
  // while the GLSL declaration type stays 'vec3'.
  asVec3: (label: string, defaultX = 0, defaultY = 0, defaultZ = 0) =>
    createVariable(
      name,
      'vec3',
      Color.fromRGB(defaultX, defaultY, defaultZ),
      { type: 'color', label }
    ),
  asBoolean: (label: string, defaultValue = false) =>
    createVariable(name, 'bool', defaultValue, { type: 'boolean', label }),
  // Declared sampler2D though the value the user edits is a string: the
  // adapter rasterizes the text to a texture on its way to the GPU, since a
  // shader has no way to read a string. Same split as asVec3, where the UI
  // type (color) and the GLSL type (vec3) differ — the declaration describes
  // what the shader receives, not what the control edits.
  asText: (label: string, defaultValue = '', placeholder?: string) =>
    createVariable(name, 'sampler2D', defaultValue, {
      type: 'text',
      label,
      ...(placeholder ? { placeholder } : {}),
    }),
});

