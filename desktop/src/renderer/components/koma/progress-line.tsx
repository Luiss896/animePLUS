import React from "react";

import { cn } from "@/renderer/lib/utils";

/** Thin progress line. `value` goes from 0 to 1. */
export function ProgressLine({ value, className }: { value: number; className?: string }) {
  const percent = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100;
  return (
    <span aria-hidden="true" className={cn("block h-[3px] w-full bg-border", className)}>
      <span className="oa-fill block h-full bg-accent-glow" style={{ width: `${percent}%` }} />
    </span>
  );
}
