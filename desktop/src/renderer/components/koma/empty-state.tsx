import React from "react";

import { MimicChest } from "./mimic-chest";

/** What an empty page says, with something to do under it. */
export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-8">
      <p className="max-w-xl text-muted-foreground">{children}</p>
      <MimicChest />
    </div>
  );
}
