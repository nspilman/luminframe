import { CompositionControls } from '@/components/composition/CompositionControls'
'use client'

import { useCallback, useMemo, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { HeaderBar } from '@/components/header-bar'
import { CanvasWorkspace } from '@/components/CanvasWorkspace'
import { GalleryPage } from '@/components/GalleryPage'
import { ImagePage } from '@/components/ImagePage'
import { EditorSidebar } from './EditorSidebar'
import { useShaderEditor } from './useShaderEditor'
import { useAtprotoSession } from '@/hooks/useAtprotoSession'
import { usePublish } from '@/hooks/usePublish'
import { useRemix } from '@/hooks/useRemix'
import { useApplyRecipe } from '@/hooks/useApplyRecipe'
import { useLuminframeDelete } from '@/hooks/useLuminframeDelete'
import { serializeRecipe } from '@/lib/shaders/serializeRecipe'
import { useEffectRegistry } from '@/hooks/useEffectRegistry'
import { isCreatePath, isGalleryPath, isImagePath } from '@/lib/galleryRoute'
import { CreatorPage } from '@/components/CreatorPage'
import { CopyDebugLog } from '@/components/CopyDebugLog'
import { useDocumentMeta } from '@/hooks/useDocumentMeta'
import { useEditorSound } from '@/hooks/useEditorSound'
import { SoundPlayer, SoundConnection } from '@/components/sound/SoundControls'
import { staticPageMeta } from '@/lib/pageMeta'
import { useMusicPublish } from '@/hooks/useMusicPublish'
import { usePagePublish } from '@/hooks/usePagePublish'
import { VisualizerViewer } from '@/components/VisualizerViewer'

export function ClientApp(): JSX.Element {
  const session = useAtprotoSession()
  const musicPublish = useMusicPublish(session)
  const pagePublish = usePagePublish(session)
  const pathname = useLocation().pathname
  const search = useLocation().search
  const onGallery = isGalleryPath(pathname)
  const onImage = isImagePath(pathname)
  const onCreate = isCreatePath(pathname)
  // The editor is the fallback room for any unclaimed path, so every other
  // room must subtract itself here or the editor renders beneath it.
  const onMusic = pathname === '/music'
  const onViewer = pathname === '/page'
  const pageUri = new URLSearchParams(search).get('uri')
  const onEditor = !onGallery && !onImage && !onCreate && !onViewer
  const { audio: sound, enabled: soundEnabled, setEnabled: setSoundEnabled, reducedMotion, setReducedMotion } = useEditorSound(onMusic)
  useEffect(() => { setSoundEnabled(onMusic) }, [onMusic])

  // Keep share metadata in step with the URL. The shell owns every route except
  // the image page, which refines its own once its record loads — so this defers
  // there (null) rather than overwriting it with a neutral fallback.
  useDocumentMeta(onImage ? null : staticPageMeta(pathname, window.location.origin + pathname))

  // The effect registry: everything resolvable right now — builtins plus the
  // signed-in user's custom effects, loaded from their PDS. Signed out, it's
  // the builtins alone, immediately ready.
  const { registry, custom: customEffects, network: networkEffects, officialStatus, ready: registryReady, publishedSkipped, refreshPublished } = useEffectRegistry(session.did)

  const {
    canvasRef,
    draftSound,
    setDraftSound,
    selectedShader,
    selectShader,
    recentShaders,
    effect,
    varValues,
    resolution,
    updateVarValue,
    aspectRatioArray,
    hasImage,
    source,
    sourceUrl,
    isLoadingImage,
    imageLoadError,
    appliedEffects,
    editingIndex,
    editAppliedEffect,
    cancelEdit,
    handleApply,
    handleRemoveEffect,
    handleMoveEffect,
    handleToggleEffectVisibility,
    handleUndo,
    handleRedo,
    canUndo,
    canRedo,
    handleUseRenderAsImageParam,
    handleDownload,
    handleImageDrop,
    handleRemixLoad,
    applyRecipe,
    remixParent,
    handleCanvasResize,
    captureSession,
    captureComposition,
    restoreComposition,
    encodeAnimatedEdit,
    exportAtSourceSize,
  } = useShaderEditor(registry, registryReady)

  // What's recorded on a saved Luminframe record beyond the pixels: the committed
  // effect stack. `effects` is the lightweight name list (display/back-compat);
  // `recipe` is the executable stack with params, serialized to plain JSON (source
  // images dropped). The live draft is excluded — it's what the user applied, not
  // what they're mid-tuning.
  const publishEdit = useMemo(() => {
    // The record describes the pixels: hidden effects contributed nothing to
    // the render, so they appear in neither the name list nor the recipe.
    const visible = appliedEffects.filter((e) => !e.hidden)
    return {
      effects: visible.map((e) => e.type),
      recipe: serializeRecipe(visible),
      remixOf: remixParent ?? undefined,
    }
  }, [appliedEffects, remixParent])
  const publish = usePublish(session, exportAtSourceSize, publishEdit, encodeAnimatedEdit)

  // "Open in editor" from the gallery is the address /?remix=<at-uri>: this loads
  // that image into the editor as a fresh source (carrying its {uri, cid} so a
  // save records the lineage), wherever it's clicked from.
  useRemix(handleRemixLoad)

  // "Apply this recipe" from the gallery is /?recipe=<at-uri>: bring the saved
  // look (its effect stack) onto the current image, wherever it's clicked from.
  useApplyRecipe(applyRecipe, registry, registryReady)

  const deleteImage = useLuminframeDelete(session.agent)

  // Persist the in-progress edit before sign-in navigates away to Bluesky, so it
  // restores when the user lands back here. Other session methods pass through.
  const signIn = useCallback(
    async (handle: string) => {
      await captureSession()
      return session.signIn(handle)
    },
    [captureSession, session.signIn]
  )
  const headerSession = useMemo(() => ({ ...session, signIn }), [session, signIn])

  return (
    // On desktop the editor is a workbench: it owns exactly one viewport
    // (h-screen) and its regions scroll internally, so the header, canvas, and
    // Apply never leave view. On a phone — and on the document routes (gallery,
    // image page) — the page scrolls normally; the phone editor keeps its
    // subject present by sticking the canvas to the top instead.
    <div className={`flex min-h-screen flex-col bg-[#030305] ${onEditor || onCreate ? 'md:h-screen md:overflow-hidden' : ''}`}>
      <HeaderBar session={headerSession} />
      <CopyDebugLog />
      {/* The editor stays mounted (so the WebGL canvas isn't torn down and re-init
          on every visit) — it's just hidden while another view is shown. Which
          view is visible is read from the URL, not local state, so every place is
          a real, bookmarkable address. */}
      <div className={onEditor ? 'flex min-h-0 flex-1 flex-col md:flex-row' : 'hidden'}>
        <EditorSidebar
          soundControl={onMusic && soundEnabled && effect?.inputs.opacity?.type === 'range' ? <SoundConnection binding={draftSound} onChange={setDraftSound} effect={effect} values={varValues} signals={sound.snapshot.signals} reducedMotion={reducedMotion} hitSensitivity={sound.snapshot.hitSensitivity} onHitSensitivity={sound.session.setHitSensitivity}/> : undefined}
          source={source}
          registry={registry}
          customEffects={customEffects}
          networkEffects={networkEffects}
          officialStatus={officialStatus}
          selectedShader={selectedShader}
          onShaderSelect={selectShader}
          recentShaders={recentShaders}
          effect={effect}
          values={{ ...varValues, resolution }}
          onChange={updateVarValue}
          appliedEffects={appliedEffects}
          editingIndex={editingIndex}
          onEditEffect={editAppliedEffect}
          onCancelEdit={cancelEdit}
          onApply={handleApply}
          onUseRenderAsImageParam={handleUseRenderAsImageParam}
          onRemoveEffect={handleRemoveEffect}
          onMoveEffect={handleMoveEffect}
          onToggleEffectVisibility={handleToggleEffectVisibility}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndo}
          canRedo={canRedo}
        />

        {/* Main content. On desktop the workbench shell fixes the canvas region
            in the viewport beside the tools. On a phone the canvas comes first
            (order-1) and stays stuck to the top while the tools scroll beneath
            it — the subject is the constant, the controls pass by. */}
        <div className="sticky top-0 z-10 order-1 min-h-0 md:static md:order-none md:flex-1 flex flex-col">
          <div className={onMusic ? '' : 'hidden'}><CompositionControls capture={captureComposition} restore={restoreComposition} snapshot={sound.snapshot} restoreMusic={sound.restoreSelection} reducedMotion={reducedMotion} setReducedMotion={setReducedMotion} ready={registryReady && officialStatus !== 'idle'} musicPublish={musicPublish} pagePublish={pagePublish}/></div>
          {onMusic && <SoundPlayer audio={sound} enabled={soundEnabled} onEnabled={setSoundEnabled} reducedMotion={reducedMotion} onReducedMotion={setReducedMotion}/>}
          <div className="h-[45vh] md:h-auto md:min-h-0 md:flex-1">
            <CanvasWorkspace
              mode={onMusic ? 'music' : 'image'}
              ref={canvasRef}
              dimensions={aspectRatioArray}
              expanded={onMusic}
              hasImage={hasImage}
              sourceUrl={sourceUrl}
              isLoadingImage={isLoadingImage}
              loadError={imageLoadError}
              isSignedIn={session.status === 'signed-in'}
              publish={publish}
              onDownload={handleDownload}
              onImageDrop={handleImageDrop}
              onCanvasResize={handleCanvasResize}
            />
          </div>
        </div>
      </div>

      {onGallery && <GalleryPage did={session.did} onDeleteImage={deleteImage} />}
      {onImage && <ImagePage viewerDid={session.did} onDeleteImage={deleteImage} />}
      {/* The creator mounts and unmounts (unlike the always-mounted editor):
          it owns its own WebGL surface, and leaving the room disposes it. */}
      {onCreate && (
        <CreatorPage
          session={headerSession}
          published={customEffects.filter((e) => e.key.startsWith('at://'))}
          publishedSkipped={publishedSkipped}
          refreshPublished={refreshPublished}
        />
      )}
      {onViewer && <VisualizerViewer uri={pageUri} registry={registry} ready={registryReady && officialStatus !== 'idle'} />}
    </div>
  )
}
