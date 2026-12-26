import React from "react";

interface SceneCaptionProps {
  title: string;
  note?: string;
  /** Seconds before it appears and how long it stays. */
  delay: number;
  duration: number;
}

/** The narrator's box of a manga page. */
export function SceneCaption({ title, note, delay, duration }: SceneCaptionProps) {
  return (
    <div
      className="oa-scene-caption"
      style={{ animationDelay: `${delay}s`, animationDuration: `${duration}s` }}
    >
      <span className="font-display text-[26px] leading-tight">{title}</span>
      {note ? <span className="text-sm text-muted-foreground">{note}</span> : null}
    </div>
  );
}
