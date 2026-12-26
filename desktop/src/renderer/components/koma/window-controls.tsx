import { Minus, Square, X } from "lucide-react";
import React, { useEffect, useState } from "react";

import { cn } from "@/renderer/lib/utils";

const controlClass =
  "clickable grid h-10 w-11 place-items-center rounded transition-colors hover:bg-accent hover:text-foreground";

/** Minimise, maximise and close. Windows only: macOS draws its own. */
export function WindowControls({ className }: { className?: string }) {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    window.windowControls
      .isMaximized()
      .then(setIsMaximized)
      .catch(() => setIsMaximized(false));
  }, []);

  return (
    <div className={cn("flex items-center text-muted-foreground", className)}>
      <button
        type="button"
        className={controlClass}
        onClick={() => void window.windowControls.minimize()}
        aria-label="Minimize window"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        className={controlClass}
        onClick={() => void window.windowControls.toggleMaximize().then(setIsMaximized)}
        aria-label={isMaximized ? "Restore window" : "Maximize window"}
      >
        <Square className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={cn(controlClass, "hover:bg-red-600 hover:text-white")}
        onClick={() => void window.windowControls.close()}
        aria-label="Close window"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
