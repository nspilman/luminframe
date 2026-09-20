import { RenderLayout, IMAGE_LAYOUT, workspaceLayout, drawingBufferSize } from '@/domain/rendering/RenderLayout';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { Dimensions } from '@/domain/value-objects/Dimensions';
import { containFit } from '@/lib/containFit';

interface RenderCanvasProps {
  dimensions: [number, number];
  className?: string;
  expanded?: boolean;
  onCanvasResize?: (dimensions: Dimensions, layout?: RenderLayout) => void;
  // When set, an image drawn over the canvas at the same box — used by
  // hold-to-compare to show the untouched source in place of the render.
  overlayUrl?: string | null;
  transparent?: boolean;
}

/**
 * Displays the rendered shader output, fitting the image inside the available
 * area with "contain" letterboxing — the whole image is always visible, centered
 * on a neutral matte, never stretched or clipped at any aspect ratio. The actual
 * pixels are drawn by the ThreeJSRenderingAdapter (via useRenderingEngine); this
 * component owns the fit, the drawing-buffer sizing (CSS size × devicePixelRatio,
 * for crisp output), and the hold-to-compare overlay.
 */
export const RenderCanvas = forwardRef<HTMLCanvasElement, RenderCanvasProps>(
  ({ dimensions, className = '', onCanvasResize, overlayUrl = null, expanded = false, transparent = false }, ref) => {
    const [imageWidth, imageHeight] = dimensions;
    const containerRef = useRef<HTMLDivElement>(null);
    const lastBufferRef = useRef<{ width: number; height: number; expanded: boolean; imageWidth: number; imageHeight: number } | null>(null);
    const onCanvasResizeRef = useRef(onCanvasResize);

    // The photo keeps this CSS fit even when the surface fills the container.
    const [displaySize, setDisplaySize] = useState<{ width: number; height: number } | null>(null);

    useEffect(() => {
      onCanvasResizeRef.current = onCanvasResize;
    }, [onCanvasResize]);

    // Fit the image to the container and size the drawing buffer, re-running
    // whenever the image ratio changes or the container is resized (panel
    // collapse, window resize, sidebar toggle) via a ResizeObserver.
    useEffect(() => {
      const container = containerRef.current;
      if (!container || !ref || typeof ref === 'function') return;

      const measure = () => {
        const canvas = ref.current;
        if (!canvas) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          console.warn('[canvas] measurement skipped: zero-sized container', { width: rect.width, height: rect.height, imageWidth, imageHeight, expanded });
          return;
        }

        const fit = containFit(rect.width, rect.height, imageWidth, imageHeight);
        if (fit.width <= 0 || fit.height <= 0) return;
        setDisplaySize({ width: fit.width, height: fit.height });
        const surface = expanded ? rect : fit;

        // Expanded preview uses the whole workspace. The renderer maps photo UVs
        // independently, keeping the original contain fit unchanged.
        const dpr = window.devicePixelRatio || 1;
        const {width:bufferWidth,height:bufferHeight} = drawingBufferSize(surface.width, surface.height, dpr);
        if (lastBufferRef.current?.width === bufferWidth && lastBufferRef.current?.height === bufferHeight && lastBufferRef.current?.expanded === expanded && lastBufferRef.current?.imageWidth === imageWidth && lastBufferRef.current?.imageHeight === imageHeight) {
          return;
        }
        lastBufferRef.current = { width: bufferWidth, height: bufferHeight, expanded, imageWidth, imageHeight };
        console.log(`[canvas] buffer ${bufferWidth}x${bufferHeight} (css ${fit.width}x${fit.height} @${dpr}x, image ${imageWidth}x${imageHeight})`);
        onCanvasResizeRef.current?.(new Dimensions(bufferWidth, bufferHeight), expanded
          ? workspaceLayout(bufferWidth, bufferHeight, imageWidth, imageHeight) : IMAGE_LAYOUT);
      };

      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(container);
      return () => observer.disconnect();
    }, [ref, imageWidth, imageHeight, expanded]);

    return (
      <div
        ref={containerRef}
        className={`flex h-full w-full items-center justify-center overflow-hidden ${transparent ? 'bg-transparent' : 'bg-black'}`}
      >
        <div
          className="relative"
          style={{ width: expanded ? '100%' : displaySize?.width ?? 0, height: expanded ? '100%' : displaySize?.height ?? 0 }}
        >
          <canvas ref={ref} className={`block h-full w-full ${className}`} style={{ display: 'block' }} />
          {overlayUrl && (
            <div className="absolute inset-0 flex items-center justify-center bg-black">
            <img
              src={overlayUrl}
              alt="Original source"
              className="block"
              style={{ width: displaySize?.width ?? 0, height: displaySize?.height ?? 0 }}
            />
            </div>
          )}
        </div>
      </div>
    );
  }
);

RenderCanvas.displayName = 'RenderCanvas';
