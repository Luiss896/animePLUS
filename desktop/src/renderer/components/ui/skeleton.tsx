import React from "react";

import { cn } from "@/renderer/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("oa-skeleton bg-muted", className)} {...props} />;
}

export { Skeleton };
