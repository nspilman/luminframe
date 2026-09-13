import * as sessionCodec from '@/lib/editorSession'
import { soundRoutes } from '@/domain/audio/SoundBinding'
import { reconcileShaderParams } from './useShaderEditor';
import { Image } from '@/domain/models/Image';
import { Dimensions } from '@/domain/value-objects/Dimensions';

// reconcileShaderParams decides which parameter values survive an effect
// switch. The rule: new defaults fill the base, previous values win on top.
describe('reconcileShaderParams', () => {
  it('keeps the previous value for a parameter shared by both effects', () => {
    const result = reconcileShaderParams({ intensity: 0.8 }, { intensity: 0.5 });
    expect(result.intensity).toBe(0.8);
  });

  it('adds the default for a parameter the new effect introduces', () => {
    const result = reconcileShaderParams({ intensity: 0.8 }, { intensity: 0.5, radius: 3 });
    expect(result.radius).toBe(3);
  });

  it('retains a loaded image even when the new defaults omit it', () => {
    // A second-image input (blend, displacement) costs the user a file pick, so
    // it survives a switch to an effect whose defaults don't mention it.
    const image = new Image('img-1', new Dimensions(4, 2), { url: 'blob:test' });
    const result = reconcileShaderParams({ imageTextureTwo: image }, { intensity: 0.5 });
    expect(result.imageTextureTwo).toBe(image);
  });

  it('drops a scalar setting that belongs only to the previous effect', () => {
    // Leaving an effect forgets its unique knobs, so the params mirror the new
    // effect's surface — no stale key reaches the renderer as a phantom uniform.
    const result = reconcileShaderParams({ intensity: 0.8, splitOffset: 0.005 }, { intensity: 0.5 });
    expect('splitOffset' in result).toBe(false);
  });

  it('clamps a carried number into the new effect range', () => {
    // 'amount' is 3.0 in the effect being left but ranges -1..1 in the new one;
    // the carried value is clamped so the slider stays honest.
    const result = reconcileShaderParams(
      { amount: 3.0 },
      { amount: 0.4 },
      { amount: { type: 'range', label: 'Amount', min: -1, max: 1, step: 0.01 } }
    );
    expect(result.amount).toBe(1);
  });
});

import { act, renderHook } from '@testing-library/react';
import { useShaderEditor } from './useShaderEditor';
import { EffectRegistry } from '@/types/shader';
jest.mock('@/hooks/useRenderingEngine', () => ({ useRenderingEngine: () => ({ isInitialized: false }) }));
jest.mock('@/hooks/useImageLoader', () => ({ useImageLoader: () => ({ loadFromFile: jest.fn() }) }));
const registry = { wave: { defaultValues: { strength: 0.3 }, inputs: {}, name: 'Wave' } } as unknown as EffectRegistry;
const low = { feature: 'bass' as const, depth: 0.2, enabled: true };
const high = { feature: 'highs' as const, depth: 0.1, enabled: true };

describe('sound draft lifecycle', () => {
  it('keeps duplicate connections distinct through revision, reorder, apply and undo', () => {
    const { result } = renderHook(() => useShaderEditor(registry, false));
    act(() => result.current.selectShader('wave'));
    act(() => result.current.setDraftSound(low));
    act(() => result.current.handleApply());
    act(() => result.current.selectShader('wave'));
    expect(result.current.draftSound).toBeUndefined();
    act(() => result.current.setDraftSound(high));
    act(() => result.current.handleApply());
    act(() => result.current.editAppliedEffect(0));
    expect(result.current.draftSound).toEqual(low);
    act(() => result.current.setDraftSound({ ...low, depth: -0.4 }));
    act(() => result.current.handleMoveEffect(0, 1));
    expect(result.current.editingIndex).toBe(1);
    act(() => result.current.handleApply());
    expect(result.current.appliedEffects.map(e => soundRoutes(e.sound)[0]?.depth)).toEqual([0.1, -0.4]);
    act(() => result.current.handleUndo());
    expect(result.current.appliedEffects.map(e => soundRoutes(e.sound)[0]?.depth)).toEqual([0.1, 0.2]);
    act(() => result.current.handleRedo());
    expect(soundRoutes(result.current.appliedEffects[1].sound)[0]?.depth).toBe(-0.4);
  });
  it('undo leaves an independent new draft intact', () => {
    const { result } = renderHook(() => useShaderEditor(registry, false));
    act(() => result.current.selectShader('wave'));
    act(() => result.current.handleApply());
    act(() => result.current.selectShader('wave'));
    act(() => result.current.setDraftSound(high));
    act(() => result.current.handleUndo());
    expect(result.current.appliedEffects).toHaveLength(0);
    expect(result.current.selectedShader).toBe('wave');
    expect(result.current.draftSound).toEqual(high);
  });
  it('cancel discards preview values and undo drops a revision that could target another instance', () => {
    const { result } = renderHook(() => useShaderEditor(registry, false));
    act(() => result.current.selectShader('wave'));
    act(() => result.current.setDraftSound(low));
    act(() => result.current.handleApply());
    act(() => result.current.editAppliedEffect(0));
    act(() => result.current.setDraftSound(high));
    act(() => result.current.cancelEdit());
    expect(result.current.appliedEffects[0].sound).toEqual(low);
    expect(result.current.draftSound).toBeUndefined();
    act(() => result.current.editAppliedEffect(0));
    act(() => result.current.handleUndo());
    expect(result.current.editingIndex).toBeNull();
    expect(result.current.selectedShader).toBeNull();
    expect(result.current.draftSound).toBeUndefined();
  });
});

test('a slow composition open cannot overwrite a newer parameter edit',async()=>{
 let finish!: (value:any)=>void;
 const decode=jest.spyOn(sessionCodec,'deserializeSession').mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
 const {result,unmount}=renderHook(()=>useShaderEditor(registry,false));
 let opening!:Promise<void>;
 act(()=>{opening=result.current.restoreComposition({effects:[],selectedShader:null} as any)});
 const rejected=expect(opening).rejects.toThrow('workspace changed');
 act(()=>result.current.updateVarValue('strength',.9));
 await act(async()=>{finish({source:new Image('old',new Dimensions(2,2),{url:'blob:old'}),effects:[],selectedShader:null,draftVars:{strength:.1}});await rejected});
 expect(result.current.varValues.strength).toBe(.9);expect(result.current.source).toBeNull();
 decode.mockRestore();unmount();
});
