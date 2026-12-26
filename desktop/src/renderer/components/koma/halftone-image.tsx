import React from "react";

import { cn } from "@/renderer/lib/utils";

/**
 * A picture printed in halftone that turns to colour when the enclosing
 * `group/koma` element is hovered or focused. Fills its positioned parent.
 */
export function HalftoneImage({ src, className }: { src: string; className?: string }) {
  const imageClass = cn("absolute inset-0 h-full w-full object-cover", className);
  return (
    <span aria-hidden="true" className="oa-halftone absolute inset-0 block overflow-hidden">
      <span className="oa-halftone-ink block">
        <img src={src} alt="" draggable={false} className={imageClass} />
      </span>
      <span className="oa-halftone-colour absolute inset-0 block overflow-hidden">
        <img src={src} alt="" draggable={false} className={imageClass} />
      </span>
    </span>
  );
}
