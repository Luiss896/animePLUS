import React from "react";

/** The wordmark: "anime" followed by a leaning plus in the accent colour. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-1 font-display text-[19px] leading-none">
      anime
      <svg role="img" aria-label="PLUS" viewBox="0 0 24 24" className="h-[15px] w-[15px]">
        <path
          d="M11 2 9.5 22M2.5 12h19"
          fill="none"
          strokeWidth="5"
          className="stroke-accent-glow"
        />
      </svg>
    </span>
  );
}
