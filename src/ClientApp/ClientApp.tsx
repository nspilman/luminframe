import { lazy, Suspense, useCallback, useMemo, useRef, useState, type ComponentType } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CompositionControls } from '@/components/composition/CompositionControls'
import { HeaderBar } from '@/components/header-bar'
import { CanvasWorkspace } from '@/components/CanvasWorkspace'
import { EditorSidebar } from './EditorSidebar'
import { useShaderEditor } from './useShaderEditor'
import { useAtprotoSession } from '@/hooks/useAtprotoSession'
import { usePublish } from '@/hooks/usePublish'
import { useGalleryLinks } from '@/hooks/useGalleryLinks'
import { LUMINFRAME_COLLECTION } from '@/infrastructure/atproto/luminframeFeed'
import { useLuminframeDelete } from '@/hooks/useLuminframeDelete'
import { serializeRecipe } from '@/lib/shaders/serializeRecipe'
import { useEffectRegistry } from '@/hooks/useEffectRegistry'
import { pageFromPath, type EditorPath } from '@/lib/galleryRoute'
import { CopyDebugLog } from '@/components/CopyDebugLog'
import { useDocumentMeta } from '@/hooks/useDocumentMeta'
import { useEditorSound } from '@/hooks/useEditorSound'
import { SoundPlayer, SoundConnection } from '@/components/sound/SoundControls'
import { staticPageMeta } from '@/lib/pageMeta'
import { useProjects } from '@/hooks/useProjects'
import './workspace.css'

// Keep the editor mounted and usable if a secondary screen cannot be fetched.
// A retry creates a fresh lazy component because React caches failed imports.
function deferredPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return function Page(props: Props) {
    const [attempt, retry] = useState(0)
    const Screen = useMemo(() => lazy(async () => {
      try {
        const View = await load()
        return { default: ({ data }: { data: Props }) => <View {...data} /> }
      } catch {
        return { default: () => (
          <main role="alert" className="m-auto p-6 text-white">
            This screen couldn't load. Your edit is still open.
            <button className="ml-3 underline" onClick={() => retry(n => n + 1)}>Try again</button>
          </main>
        ) }
      }
    }), [attempt])
    return (
      <Suspense fallback={<main role="status" className="m-auto p-6 text-white">Loading…</main>}>
        <Screen data={props} />
      </Suspense>
    )
  }
}

const GalleryPage = deferredPage(() => import('@/components/GalleryPage').then(m => m.GalleryPage))
const ImagePage = deferredPage(() => import('@/components/ImagePage').then(m => m.ImagePage))
const CreatorPage = deferredPage(() => import('@/components/CreatorPage').then(m => m.CreatorPage))
const VisualizerViewer = deferredPage(() => import('@/components/VisualizerViewer').then(m => m.VisualizerViewer))

export function ClientApp(): JSX.Element {
  const session = useAtprotoSession()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const page = pageFromPath(pathname)
  const onMusic = page === 'music'
  const onEditor = onMusic || page === 'editor'
  const params = new URLSearchParams(search)
  const pageUri = params.get('uri')
  const lastEditor = useRef<EditorPath>('/')
  if (onEditor) lastEditor.current = onMusic ? '/music' : '/'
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
  useDocumentMeta(page === 'image' ? null : staticPageMeta(pathname, window.location.origin + pathname))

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
  const editor = useShaderEditor(registry, { active: onEditor, catalog })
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
  const publish = usePublish(session, exportAtSourceSize, publishEdit, encodeAnimatedEdit, onEditor)

  const cancelLink = useGalleryLinks(editor, registry, { active: onEditor, ready })
  const deleteImage = useLuminframeDelete(session.agent, LUMINFRAME_COLLECTION)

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
      className={`flex flex-col bg-[#09090d] ${onEditor ? 'lf-editor' : page === 'create' ? 'min-h-screen md:h-screen md:overflow-hidden' : 'min-h-screen'}`}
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
          draftId={editor.draftId}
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
            active={onEditor}
            work={work}
            session={{ ...headerSession, signIn: (handle) => signIn(handle, 'share') }}
            hasPhoto={hasImage}
            music={onMusic}
            hasSong={!!sound.snapshot.trackUrl}
            sourceUrl={sourceUrl}
          />
          {cancelLink ? (
            <div className="lf-notice" role="status">
              Opening from Gallery…
              <button onClick={cancelLink}>Cancel</button>
            </div>
          ) : editor.notice && (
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
              active={onEditor}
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
              currentRevision={editor.currentRevision}
              onImageDrop={handleImageDrop}
              onCanvasResize={handleCanvasResize}
            />
          </div>
        </div>
      </div>

      {page === 'gallery' && <GalleryPage editorMode={lastEditor.current} did={session.did} onDeleteImage={deleteImage} />}
      {page === 'image' && <ImagePage editorMode={lastEditor.current} viewerDid={session.did} onDeleteImage={deleteImage} />}
      {/* The creator mounts and unmounts (unlike the always-mounted editor):
          it owns its own WebGL surface, and leaving the room disposes it. */}
      {page === 'create' && (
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
      {page === 'viewer' && (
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
