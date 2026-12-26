import { ArrowRight, Play } from "lucide-react";
import React from "react";

import { cn } from "@/renderer/lib/utils";

interface HoverOverlayProps {
  /** What a click does: start an episode, or open a page. */
  action: "play" | "open";
  /** For small thumbnails. */
  compact?: boolean;
  /** Tile only, for halftone panels, which already answer by turning to colour. */
  plain?: boolean;
}

/**
 * Answer of a picture to the pointer: a violet screen of dots rises from the
 * bottom and a leaning tile says what a click does. Shown by the enclosing
 * `group`. Fills its positioned, clipped parent.
 */
export function HoverOverlay({ action, compact, plain }: HoverOverlayProps) {
  const Icon = action === "play" ? Play : ArrowRight;
  return (
    <span aria-hidden="true" className={cn("oa-overlay", plain && "oa-overlay-plain")}>
      <span className={cn("oa-overlay-tile", compact ? "h-7 w-9" : "h-11 w-14")}>
        <Icon
          className={cn(compact ? "h-3.5 w-3.5" : "h-5 w-5", action === "play" && "fill-current")}
        />
      </span>
    </span>
  );
}
