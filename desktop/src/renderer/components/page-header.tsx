import React from "react";

import { cn } from "@/renderer/lib/utils";

/** Frame shared by every page: same margins, same gap between sections. */
export const PAGE_CLASS =
  "oa-page-enter mx-auto flex w-full max-w-[1680px] flex-col pb-16 pl-7 pr-12 pt-5";

/**
 * Page header used across the app, so the title and the space around it are the
 * same on every screen.
 */
interface PageHeaderProps {
  title: string;
  description?: string;
  /** Optional control rendered on the right, e.g. a refresh button. */
  action?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, action, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-10 gap-y-4", className)}>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="oa-heading font-display text-[42px] leading-[1.15]">{title}</h1>
        {description ? <p className="max-w-2xl text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
