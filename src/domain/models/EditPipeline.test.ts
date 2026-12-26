import { EditPipeline } from './EditPipeline';
import { Image } from './Image';
import { Dimensions } from '../value-objects/Dimensions';
import { ShaderType } from '@/types/shader';

const makeImage = (id = 'img-1') =>
  new Image(id, new Dimensions(4, 2), { url: `blob:${id}` });

const threeEffects = () =>
  EditPipeline.empty()
    .append('colorTint', { amount: 0.2 })
    .append('vignette', { amount: 0.5 })
    .append('wave', {});

describe('EditPipeline', () => {
  it.each<[string, (p: EditPipeline) => EditPipeline]>([
    ['withSource', p => p.withSource(makeImage())],
    ['append', p => p.append('wave', {})],
    ['replaceAt', p => p.replaceAt(0, { amount: 0.9 })],
    ['toggleHiddenAt', p => p.toggleHiddenAt(0)],
    ['removeAt', p => p.removeAt(0)],
    ['move', p => p.move(0, 2)],
  ])('%s leaves the original intact', (_, apply) => {
    const original = threeEffects();
    expect(apply(original)).not.toBe(original);
    expect(original).toEqual(threeEffects());
  });

  it.each([-1, 3, 1.5, NaN])('ignores invalid layer index %p', index => {
    const pipeline = threeEffects();
    expect(pipeline.replaceAt(index, {})).toBe(pipeline);
    expect(pipeline.toggleHiddenAt(index)).toBe(pipeline);
    expect(pipeline.removeAt(index)).toBe(pipeline);
    expect(pipeline.move(index, 1)).toBe(pipeline);
    expect(pipeline.move(1, index)).toBe(pipeline);
    expect(pipeline).toEqual(threeEffects());
  });

  describe('empty', () => {
    it('has no source', () => {
      expect(EditPipeline.empty().source).toBeNull();
    });

    it('has no effects', () => {
      expect(EditPipeline.empty().effects).toHaveLength(0);
    });
  });

  describe('withSource', () => {
    it('anchors the edit to the given image', () => {
      const source = makeImage();
      expect(EditPipeline.empty().withSource(source).source).toBe(source);
    });

    it('keeps the committed effects', () => {
      const pipeline = EditPipeline.empty().append('colorTint' as ShaderType, {});
      expect(pipeline.withSource(makeImage()).effects).toHaveLength(1);
    });
  });

  describe('append', () => {
    it('adds the effect at the end', () => {
      const pipeline = EditPipeline.empty()
        .append('colorTint' as ShaderType, { a: 1 })
        .append('vignette' as ShaderType, { b: 2 });

      expect(pipeline.effects.map((e) => e.type)).toEqual(['colorTint', 'vignette']);
    });

    it('carries the params it was committed with', () => {
      const pipeline = EditPipeline.empty().append('colorTint' as ShaderType, { a: 1 });
      expect(pipeline.effects[0].params).toEqual({ a: 1 });
    });
  });

  describe('replaceAt', () => {
    const twoEffects = () =>
      EditPipeline.empty()
        .append('colorTint' as ShaderType, { amount: 0.2 })
        .append('vignette' as ShaderType, { amount: 0.5 });

    it('swaps in the new params at the given index', () => {
      const result = twoEffects().replaceAt(0, { amount: 0.9 });
      expect(result.effects[0].params).toEqual({ amount: 0.9 });
    });

    it('keeps the effect in its place in the order', () => {
      const result = twoEffects().replaceAt(0, { amount: 0.9 });
      expect(result.effects.map((e) => e.type)).toEqual(['colorTint', 'vignette']);
    });

    it('leaves the other effects alone', () => {
      const result = twoEffects().replaceAt(0, { amount: 0.9 });
      expect(result.effects[1].params).toEqual({ amount: 0.5 });
    });
  });

  describe('toggleHiddenAt', () => {
    const one = () => EditPipeline.empty().append('colorTint' as ShaderType, { a: 1 });

    it('hides a shown effect', () => {
      expect(one().toggleHiddenAt(0).effects[0].hidden).toBe(true);
    });

    it('shows a hidden effect again', () => {
      expect(one().toggleHiddenAt(0).toggleHiddenAt(0).effects[0].hidden).toBe(false);
    });

    it('keeps the effect\'s params and place', () => {
      const toggled = one().append('vignette' as ShaderType, {}).toggleHiddenAt(0);
      expect(toggled.effects.map((e) => e.type)).toEqual(['colorTint', 'vignette']);
      expect(toggled.effects[0].params).toEqual({ a: 1 });
    });
  });

  describe('replaceAt on a hidden effect', () => {
    it('clears hidden — retuning a step is the gesture that reveals it', () => {
      const revised = EditPipeline.empty()
        .append('colorTint' as ShaderType, { a: 1 })
        .toggleHiddenAt(0)
        .replaceAt(0, { a: 2 });
      expect(revised.effects[0].hidden).toBeUndefined();
    });
  });

  describe('removeAt', () => {
    it('drops the effect at the given index', () => {
      const result = threeEffects().removeAt(1);
      expect(result.effects.map((e) => e.type)).toEqual(['colorTint', 'wave']);
    });
  });

  describe('move', () => {
    it('moves an effect later in the order', () => {
      const result = threeEffects().move(0, 2);
      expect(result.effects.map((e) => e.type)).toEqual(['vignette', 'wave', 'colorTint']);
    });

    it('moves an effect earlier in the order', () => {
      const result = threeEffects().move(2, 0);
      expect(result.effects.map((e) => e.type)).toEqual(['wave', 'colorTint', 'vignette']);
    });
  });
});

describe('sound belongs to an effect instance', () => {
  const bass = { feature: 'bass' as const, depth: 0.2, enabled: true };
  const highs = { feature: 'highs' as const, depth: -0.1, enabled: true };
  it('moves and hides duplicate effect types without mixing their connections', () => {
    const original = EditPipeline.empty().append('wave', { strength: 0.3 }, undefined, bass)
      .append('wave', { strength: 0.8 }, undefined, highs);
    const result = original.move(0, 1).toggleHiddenAt(1);
    expect(result.effects.map(e => e.sound)).toEqual([highs, bass]);
    expect(result.effects[1].params.strength).toBe(0.3);
    expect(original.effects[0].hidden).toBeUndefined();
  });
  it('preserves a connection when only parameters change, and can commit bypass', () => {
    const original = EditPipeline.empty().append('wave', {}, undefined, bass);
    expect(original.replaceAt(0, { strength: 0.5 }).effects[0].sound).toEqual(bass);
    const bypass = { ...bass, enabled: false };
    expect(original.replaceAt(0, {}, bypass).effects[0].sound).toEqual(bypass);
    expect(original.effects[0].sound).toEqual(bass);
  });
});
