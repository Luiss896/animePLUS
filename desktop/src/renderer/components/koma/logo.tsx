import React from "react";

/** The wordmark: "anime" followed by a leaning plus in the accent colour. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-1 font-display text-[19px] leading-none">
      <span className="relative">
        anime
        {/* Zero Two's horns, only while her colours are on. */}
        <svg aria-hidden="true" viewBox="0 0 24 10" className="oa-horns">
          <path d="M2 10 C2 6 4 2 7 0 C7 4 8 7 9 10 Z M15 10 C16 7 17 4 17 0 C20 2 22 6 22 10 Z" />
        </svg>
      </span>
      <svg
        role="img"
        aria-label="PLUS"
        viewBox="0 0 24 24"
        className="oa-logo-plus h-[15px] w-[15px]"
      >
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
