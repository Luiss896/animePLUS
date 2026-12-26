import React from "react";

import { cn } from "@/renderer/lib/utils";

interface SectionHeadingProps {
  title: string;
  /** Optional trailing hint, e.g. a count or a "see all" affordance. */
  meta?: React.ReactNode;
  className?: string;
}

/** Heading of a section inside a page. */
export function SectionHeading({ title, meta, className }: SectionHeadingProps) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", className)}>
      <h2 className="oa-heading font-display text-2xl leading-tight">{title}</h2>
      {meta ? <div className="text-sm text-muted-foreground">{meta}</div> : null}
    </div>
  );
}
