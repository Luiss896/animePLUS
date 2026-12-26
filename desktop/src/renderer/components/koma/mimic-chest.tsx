import React, { useEffect, useState } from "react";

/** How long it takes to spit somebody out; must match `oa-mimic-out` in the stylesheet. */
const SPIT_MS = 620;

const PLANKS = [166, 189, 212];
const BANDS = [66, 160, 254];
const LOWER_TEETH =
  "M48 146 l11 -20 11 20 11 -15 11 15 11 -21 11 21 11 -15 11 15 11 -19 11 19 11 -15 11 15 11 -21 11 21 11 -15 11 15 11 -20 11 20 Z";
const UPPER_TEETH =
  "M46 138 l12 21 12 -21 11 15 11 -15 12 22 12 -22 11 15 11 -15 12 20 12 -20 11 15 11 -15 12 22 12 -22 11 15 11 -15 12 21 12 -21 Z";

/** One leg, bent at the knee so that it can kick in two places. */
function Leg({ side }: { side: "left" | "right" }) {
  return (
    <g className="oa-mimic-leg" data-side={side}>
      <path d="M160 132 L160 84" className="oa-mimic-tights" />
      <g className="oa-mimic-shin">
        <path d="M160 84 L160 46" className="oa-mimic-tights" />
        <path
          d="M149 56 H171 L172 30 C173 22 180 20 188 17 C195 14 194 6 186 6 H158 C150 6 148 12 148 20 Z"
          className="oa-mimic-boot"
        />
        <path d="M148 55 H172 V62 H148 Z" className="oa-mimic-cuff" />
      </g>
    </g>
  );
}

/**
 * A treasure chest for the pages with nothing in them. It fidgets while nobody looks,
 * opens a little under the pointer, and eats whoever trusts it. Frieren would open it
 * too, and she would be wrong as well.
 */
export function MimicChest() {
  const [phase, setPhase] = useState<"shut" | "eating" | "spitting">("shut");

  useEffect(() => {
    if (phase !== "spitting") return;
    const timer = setTimeout(() => setPhase("shut"), SPIT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const eating = phase === "eating";

  return (
    <button
      type="button"
      onClick={() => setPhase(eating ? "spitting" : "eating")}
      aria-label="Treasure chest"
      aria-pressed={eating}
      data-phase={phase}
      className="oa-mimic flex items-center gap-8 text-left outline-none"
    >
      <svg
        viewBox="0 -30 320 290"
        className="w-[330px] shrink-0 overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <pattern id="oa-mimic-dots" width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1.25" />
            <circle cx="4.5" cy="4.5" r="1.25" />
          </pattern>
          <clipPath id="oa-mimic-lid-shape">
            <path d="M34 142 V104 C34 66 72 52 160 52 C248 52 286 66 286 104 V142 Z" />
          </clipPath>
        </defs>

        <ellipse cx="160" cy="246" rx="132" ry="9" className="oa-mimic-shadow" />
        <g className="oa-mimic-impact">
          {Array.from({ length: 14 }, (_, i) => (
            <path
              key={i}
              d="M160 -52 l3.5 -34 -7 0 Z"
              transform={`rotate(${-104 + i * 16} 160 130)`}
            />
          ))}
        </g>

        <g className="oa-mimic-whole">
          <path d="M46 150 V96 C70 78 250 78 274 96 V150 Z" className="oa-mimic-throat" />
          <g className="oa-mimic-eyes">
            <path d="M112 128 q14 -13 28 0 q-14 8 -28 0 Z" />
            <path d="M180 128 q14 -13 28 0 q-14 8 -28 0 Z" />
          </g>
          <path d={LOWER_TEETH} className="oa-mimic-teeth" />

          <g className="oa-mimic-lid">
            <path d={UPPER_TEETH} className="oa-mimic-teeth" />
            <path
              d="M34 142 V104 C34 66 72 52 160 52 C248 52 286 66 286 104 V142 Z"
              className="oa-mimic-wood"
            />
            <g clipPath="url(#oa-mimic-lid-shape)">
              <path
                d="M34 98 C80 84 240 84 286 98 M34 74 C80 62 240 62 286 74"
                className="oa-mimic-grain"
              />
              <path d="M196 40 H290 V146 H222 C232 110 222 74 196 40 Z" className="oa-mimic-tone" />
              {BANDS.map((x) => (
                <g key={x}>
                  <path
                    d={`M${x - 10} 40 H${x + 10} V146 H${x - 10} Z`}
                    className="oa-mimic-metal"
                  />
                  <circle cx={x} cy={84} r="3.2" className="oa-mimic-rivet" />
                  <circle cx={x} cy={108} r="3.2" className="oa-mimic-rivet" />
                </g>
              ))}
              <path d="M30 128 H290 V146 H30 Z" className="oa-mimic-metal" />
            </g>
          </g>

          <g className="oa-mimic-victim">
            <Leg side="left" />
            <Leg side="right" />
            <path
              d="M118 152 C116 128 128 112 160 110 C192 112 204 128 202 152 Z"
              className="oa-mimic-skirt"
            />
            <path d="M126 125 C140 115 180 115 194 125" className="oa-mimic-hem" />
          </g>

          <path d="M38 144 H282 L272 240 H48 Z" className="oa-mimic-wood" />
          {PLANKS.map((y) => (
            <path
              key={y}
              d={`M${38 + (y - 144) * 0.1} ${y} H${282 - (y - 144) * 0.1}`}
              className="oa-mimic-grain"
            />
          ))}
          <path
            d="M214 144 H282 L272 240 H196 C214 212 220 176 214 144 Z"
            className="oa-mimic-tone"
          />
          {BANDS.map((x) => {
            const foot = x + (160 - x) * 0.08;
            return (
              <g key={x}>
                <path
                  d={`M${x - 10} 144 H${x + 10} L${foot + 9} 240 H${foot - 9} Z`}
                  className="oa-mimic-metal"
                />
                <circle cx={x + (foot - x) * 0.4} cy={184} r="3.2" className="oa-mimic-rivet" />
                <circle cx={x + (foot - x) * 0.8} cy={222} r="3.2" className="oa-mimic-rivet" />
              </g>
            );
          })}
          <path d="M34 142 H286 L285 158 H35 Z" className="oa-mimic-metal" />
          <path d="M44 232 H276 L275 244 H45 Z" className="oa-mimic-metal" />

          <g className="oa-mimic-tongue">
            <path d="M204 146 C202 170 234 176 228 204 C224 222 200 222 198 206" />
            <path d="M209 150 C210 170 236 180 228 204" className="oa-mimic-tongue-line" />
          </g>

          <g className="oa-mimic-lock">
            <path d="M142 138 H178 V166 C178 178 170 184 160 188 C150 184 142 178 142 166 Z" />
            <path
              d="M160 152 a5 5 0 0 1 3 9 l2 10 h-10 l2 -10 a5 5 0 0 1 3 -9 Z"
              className="oa-mimic-keyhole"
            />
          </g>
        </g>
      </svg>

      <span className="flex max-w-[260px] flex-col gap-1">
        <span key={phase} className="oa-mimic-says font-display text-2xl leading-tight">
          {eating
            ? "It's dark! It's scary!"
            : phase === "spitting"
              ? "Ptooey."
              : "A treasure chest"}
        </span>
        <span className="text-sm text-muted-foreground">
          {eating
            ? "Of course it was a mimic. Click to pull her out."
            : "99% chance it is a mimic. Open it?"}
        </span>
      </span>
    </button>
  );
}
