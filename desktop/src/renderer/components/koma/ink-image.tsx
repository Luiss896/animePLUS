import React, { useCallback, useState } from "react";

import { cn } from "@/renderer/lib/utils";

/** A picture that arrives as grey ink and takes its colour, instead of popping in. */
export function InkImage({
  className,
  onLoad,
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement>) {
  const [loaded, setLoaded] = useState(false);

  /** A picture from the cache can be complete before React listens for its load. */
  const checkCached = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth > 0) setLoaded(true);
  }, []);

  return (
    <img
      ref={checkCached}
      alt=""
      draggable={false}
      loading="lazy"
      decoding="async"
      {...props}
      onLoad={(event) => {
        setLoaded(true);
        onLoad?.(event);
      }}
      className={cn("oa-ink-image", loaded && "oa-ink-image-loaded", className)}
    />
  );
}
