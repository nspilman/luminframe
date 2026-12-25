import { CompositionControls } from '@/components/composition/CompositionControls'
;('use client')

import { useCallback, useMemo, useRef } from 'react'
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

import { useProjects } from '@/hooks/useProjects'
import { useNavigate } from 'react-router-dom'
import './workspace.css'
import { VisualizerViewer } from '@/components/VisualizerViewer'

export function ClientApp(): JSX.Element {
  const session = useAtprotoSession()
  const navigate = useNavigate()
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
  const lastEditor = useRef('/')
  if (onEditor) lastEditor.current = pathname
  const listening = useEditorSound(onMusic)
  const {
    audio: sound,
    enabled: soundEnabled,
    setEnabled: setSoundEnabled,
    reducedMotion,
    setReducedMotion,
  } = listening

  // Keep share metadata in step with the URL. The shell owns every route except
  // the image page, which refines its own once its record loads — so this defers
  // there (null) rather than overwriting it with a neutral fallback.
  useDocumentMeta(onImage ? null : staticPageMeta(pathname, window.location.origin + pathname))

  // The effect registry: everything resolvable right now — builtins plus the
  // signed-in user's custom effects, loaded from their PDS. Signed out, it's
  // the builtins alone, immediately ready.
  const {
    registry,
    catalog,
    custom: customEffects,
    network: networkEffects,
    officialStatus,
    ready: registryReady,
    publishedSkipped,
    refreshPublished,
  } = useEffectRegistry(session.did)

  const ready = registryReady && officialStatus !== 'idle' && session.status !== 'initializing'
  const editor = useShaderEditor(registry, ready, { active: onEditor, catalog })
  const work = useProjects(editor, listening, registry, ready, onMusic)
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
    visibleEffects,
    publicationError,
    encodeAnimatedEdit,
    exportAtSourceSize,
  } = editor

  // The same visible stack drives both pixels and the public recipe.
  const publishEdit = useMemo(() => {
    // The record describes the pixels: hidden effects contributed nothing to
    // the render, so they appear in neither the name list nor the recipe.
    const visible = visibleEffects
    return {
      effects: visible.map((e) => e.type),
      recipe: serializeRecipe(visible),
      publicationError,
      remixOf: remixParent ?? undefined,
    }
  }, [visibleEffects, remixParent, publicationError])
  const publish = usePublish(session, exportAtSourceSize, publishEdit, encodeAnimatedEdit)

  // "Open in editor" from the gallery is the address /?remix=<at-uri>: this loads
  // that image into the editor as a fresh source (carrying its {uri, cid} so a
  // save records the lineage), wherever it's clicked from.
  useRemix(handleRemixLoad, editor.setNotice)

  // "Apply this recipe" from the gallery is /?recipe=<at-uri>: bring the saved
  // look (its effect stack) onto the current image, wherever it's clicked from.
  useApplyRecipe(applyRecipe, registry, ready, editor.setNotice, !!selectedShader)

  const deleteImage = useLuminframeDelete(session.agent)

  // Persist the in-progress edit before sign-in navigates away to Bluesky, so it
  // restores when the user lands back here. Other session methods pass through.
  const signIn = useCallback(
    async (handle: string, action?: 'image' | 'share') => {
      if (!(await work.checkpoint(action))) return
      try {
        await session.signIn(handle)
      } finally {
        await work.cancelCheckpoint()
      }
    },
    [work, session.signIn]
  )
  const headerSession = useMemo(
    () => ({ ...session, signIn, error: work.error || session.error }),
    [session, signIn, work.error]
  )

  return (
    <div
      className={`flex flex-col bg-[#09090d] ${onEditor ? 'lf-editor' : onCreate ? 'min-h-screen md:h-screen md:overflow-hidden' : 'min-h-screen'}`}
    >
      <HeaderBar session={headerSession} />
      <CopyDebugLog />
      {/* The editor stays mounted (so the WebGL canvas isn't torn down and re-init
          on every visit) — it's just hidden while another view is shown. Which
          view is visible is read from the URL, not local state, so every place is
          a real, bookmarkable address. */}
      <div className={onEditor ? 'lf-body flex min-h-0 flex-1 flex-col md:flex-row' : 'hidden'}>
        <EditorSidebar
          soundControl={
            onMusic && effect
              ? (target: string) => (
                  <SoundConnection
                    target={target}
                    binding={draftSound}
                    onChange={setDraftSound}
                    effect={effect}
                    values={varValues}
                    signals={sound.snapshot.signals}
                    reducedMotion={reducedMotion}
                  />
                )
              : undefined
          }
          source={source}
          registry={registry}
          catalog={catalog}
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
          draftSound={draftSound}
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

        <div className={`lf-stage ${hasImage ? 'has-photo' : ''}`}>
          <CompositionControls
            work={work}
            session={{ ...headerSession, signIn: (handle) => signIn(handle, 'share') }}
            hasPhoto={hasImage}
            music={onMusic}
            hasSong={!!sound.snapshot.trackUrl}
            sourceUrl={sourceUrl}
          />
          {editor.notice && (
            <div className="lf-notice" role="status">
              {editor.notice}
              <button onClick={() => editor.setNotice('')}>Dismiss</button>
            </div>
          )}
          {onMusic && (
            <SoundPlayer
              audio={sound}
              enabled={soundEnabled}
              onEnabled={setSoundEnabled}
              reducedMotion={reducedMotion}
              onReducedMotion={setReducedMotion}
            />
          )}
          <div className="min-h-0 flex-1">
            <CanvasWorkspace
              mode={onMusic ? 'music' : 'image'}
              session={{ ...headerSession, signIn: (handle) => signIn(handle, 'image') }}
              resumePublish={work.returnAction === 'image' && session.status === 'signed-in'}
              onResumed={() => work.setReturnAction(undefined)}
              imageSlots={visibleEffects.some(
                (step) =>
                  !step.hidden &&
                  Object.entries(registry[step.type]?.inputs ?? {}).some(
                    ([key, v]) => key !== 'imageTexture' && v.type === 'image'
                  )
              )}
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

      {onGallery && <GalleryPage editorMode={lastEditor.current === '/music' ? '/music' : '/'} did={session.did} onDeleteImage={deleteImage} />}
      {onImage && <ImagePage editorMode={lastEditor.current === '/music' ? '/music' : '/'} viewerDid={session.did} onDeleteImage={deleteImage} />}
      {/* The creator mounts and unmounts (unlike the always-mounted editor):
          it owns its own WebGL surface, and leaving the room disposes it. */}
      {onCreate && (
        <CreatorPage
          session={headerSession}
          sourceUrl={sourceUrl}
          tryDraft={(key) => {
            if (selectedShader && !window.confirm('Replace the current preview with this draft?')) return
            selectShader(key, true)
            navigate(lastEditor.current)
          }}
          published={customEffects.filter((e) => e.key.startsWith('at://'))}
          publishedSkipped={publishedSkipped}
          refreshPublished={refreshPublished}
        />
      )}
      {onViewer && (
        <VisualizerViewer
          key={pageUri}
          uri={pageUri}
          registry={catalog}
          ready={registryReady && officialStatus !== 'idle'}
        />
      )}
    </div>
  )
}
