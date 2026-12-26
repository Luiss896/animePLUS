import React, { useEffect, useRef } from "react";

import { type ShaderView, normalizeShaderView, zoomShaderViewAt } from "@/renderer/lib/shader-view";

interface ShaderCompareLayerProps {
  view: ShaderView;
  onViewChange: (view: ShaderView) => void;
}

/** How close to the divider, in CSS pixels, a press has to be to grab it. */
const DIVIDER_GRAB_DISTANCE = 24;

const labelClass =
  "absolute top-1/2 -translate-y-1/2 whitespace-nowrap bg-black/75 px-2.5 py-1 text-[13px] font-bold text-white";

/**
 * Pointer surface for the before/after view: drag the divider, wheel to zoom,
 * drag anywhere else to move around while zoomed in.
 *
 * It sits inside the player container, whose own listeners treat a quick press
 * as play/pause. Those are native listeners on an ancestor, so React's
 * synthetic `stopPropagation` would come too late: the handlers below are
 * attached natively too. `pointermove` is left alone, because that is
 * what makes the player show its controls.
 */
export function ShaderCompareLayer({ view, onViewChange }: ShaderCompareLayerProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    let drag: "divider" | "picture" | null = null;
    let lastX = 0;
    let lastY = 0;

    const update = (next: ShaderView) => {
      viewRef.current = next;
      onViewChangeRef.current(next);
    };

    const onPointerDown = (event: PointerEvent) => {
      event.stopPropagation();
      if (event.button !== 0) return;
      const rect = layer.getBoundingClientRect();
      const dividerX = rect.left + viewRef.current.split * rect.width;
      const nearDivider = Math.abs(event.clientX - dividerX) <= DIVIDER_GRAB_DISTANCE;
      drag = nearDivider || viewRef.current.zoom === 1 ? "divider" : "picture";
      lastX = event.clientX;
      lastY = event.clientY;
      layer.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!drag) return;
      const rect = layer.getBoundingClientRect();
      const current = viewRef.current;
      if (drag === "divider") {
        const split = (event.clientX - rect.left) / rect.width;
        update(normalizeShaderView({ ...current, split }));
      } else {
        const centerX = current.centerX - (event.clientX - lastX) / rect.width / current.zoom;
        const centerY = current.centerY - (event.clientY - lastY) / rect.height / current.zoom;
        update(normalizeShaderView({ ...current, centerX, centerY }));
      }
      lastX = event.clientX;
      lastY = event.clientY;
    };

    const onPointerEnd = (event: PointerEvent) => {
      event.stopPropagation();
      drag = null;
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.deltaY === 0) return;
      const rect = layer.getBoundingClientRect();
      const cursorX = (event.clientX - rect.left) / rect.width;
      const cursorY = (event.clientY - rect.top) / rect.height;
      update(zoomShaderViewAt(viewRef.current, event.deltaY < 0 ? 1 : -1, cursorX, cursorY));
    };

    layer.addEventListener("pointerdown", onPointerDown);
    layer.addEventListener("pointermove", onPointerMove);
    layer.addEventListener("pointerup", onPointerEnd);
    layer.addEventListener("pointercancel", onPointerEnd);
    layer.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      layer.removeEventListener("pointerdown", onPointerDown);
      layer.removeEventListener("pointermove", onPointerMove);
      layer.removeEventListener("pointerup", onPointerEnd);
      layer.removeEventListener("pointercancel", onPointerEnd);
      layer.removeEventListener("wheel", onWheel);
    };
  }, []);

  return (
    <div
      ref={layerRef}
      data-shader-compare="layer"
      className="absolute inset-0 touch-none select-none overflow-hidden"
      style={{ cursor: view.zoom > 1 ? "grab" : "ew-resize" }}
    >
      <div
        className="absolute inset-y-0 w-px cursor-ew-resize bg-white shadow-[0_0_6px_rgba(0,0,0,0.9)]"
        style={{ left: `${view.split * 100}%` }}
      >
        <span className={`${labelClass} right-3`}>Before</span>
        <span className={`${labelClass} left-3`}>{view.difference ? "Changes x4" : "After"}</span>
      </div>
    </div>
  );
}
