import React from "react";

/**
 * SVG filters behind the `.oa-halftone` classes in `styles/global.css`.
 *
 * Mounted once at the app root: CSS refers to them by id, so they must be in the
 * document wherever a panel is drawn. Hidden by size, not with `display: none`,
 * which would disable them.
 */
export function HalftoneFilters() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      {/*
        Prepares the picture: grey, lifted midtones (anime stills are dark and
        would print as a black block), then sharpened so drawn lines survive as
        lines instead of breaking up into dots.
      */}
      <filter
        id="oa-halftone-tone"
        x="0"
        y="0"
        width="100%"
        height="100%"
        colorInterpolationFilters="sRGB"
      >
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer result="grey">
          <feFuncR type="gamma" exponent="0.5" amplitude="1.12" offset="-0.06" />
          <feFuncG type="gamma" exponent="0.5" amplitude="1.12" offset="-0.06" />
          <feFuncB type="gamma" exponent="0.5" amplitude="1.12" offset="-0.06" />
        </feComponentTransfer>
        <feGaussianBlur stdDeviation="2.2" result="soft" />
        <feComposite in="grey" in2="soft" operator="arithmetic" k2="2.8" k3="-1.8" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="0" intercept="1" />
        </feComponentTransfer>
      </filter>
      {/*
        Threshold. Alpha falls from ink to nothing around 0.5; the slope sets how
        soft a dot's edge is. The colour is the app's black, in both themes.
      */}
      <filter
        id="oa-halftone"
        x="0"
        y="0"
        width="100%"
        height="100%"
        colorInterpolationFilters="sRGB"
      >
        <feColorMatrix
          type="matrix"
          values="0 0 0 0 0.078
                  0 0 0 0 0.09
                  0 0 0 0 0.106
                  -4.4 0 0 0 2.7"
        />
      </filter>
    </svg>
  );
}
