import { ChevronDown } from "lucide-react";
import React from "react";

import { Button } from "@/renderer/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/renderer/components/ui/popover";
import { Switch } from "@/renderer/components/ui/switch";
import { cn, rangeFill } from "@/renderer/lib/utils";
import {
  DEFAULT_SUBTITLE_PREFERENCES,
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  SUBTITLE_FONT_SIZE_STEP,
  SUBTITLE_OPACITY_MAX,
  SUBTITLE_OPACITY_MIN,
  SUBTITLE_OPACITY_STEP,
  type SubtitlePreferences,
} from "@/renderer/helpers/player/subtitle-preferences";

export interface SubtitlePanelTrack {
  label: string;
  language?: string;
}

interface SubtitlePanelProps {
  tracks: SubtitlePanelTrack[];
  /** Label of the active track, or null when subtitles are off. */
  activeLabel: string | null;
  onSelectTrack: (label: string | null) => void;
  preferences: SubtitlePreferences;
  onPreferencesChange: (next: SubtitlePreferences) => void;
  /**
   * True when the current source carries no selectable subtitle track at all.
   * Some hosts (AnimeUnity) burn Italian subtitles into the video, so there is
   * nothing to switch on — the panel says so instead of showing dead controls.
   */
  hardcodedOnly?: boolean;
  disabled?: boolean;
  /** Notifies the shell so the control bar does not hide while the panel is open. */
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

const triggerClass =
  "h-11 max-w-[170px] shrink-0 px-0 text-sm text-white hover:bg-transparent hover:text-white [&_svg]:size-3.5";

const rowLabelClass = "text-sm text-muted-foreground";

function TrackOption({
  label,
  selected,
  onSelect,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "relative flex h-[38px] w-full shrink-0 items-center pl-4 text-left outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline",
        selected ? "font-bold text-foreground" : "text-muted-foreground"
      )}
    >
      {selected ? (
        <span aria-hidden="true" className="oa-mark absolute left-0.5 top-2.5 !h-[18px]" />
      ) : null}
      <span className="truncate">{label}</span>
    </button>
  );
}

export function SubtitlePanel({
  tracks,
  activeLabel,
  onSelectTrack,
  preferences,
  onPreferencesChange,
  hardcodedOnly,
  disabled,
  onOpenChange,
  className,
}: SubtitlePanelProps) {
  const subtitlesOn = activeLabel != null && tracks.length > 0;
  const hasTracks = tracks.length > 0;

  const setPreference = <K extends keyof SubtitlePreferences>(
    key: K,
    value: SubtitlePreferences[K]
  ) => {
    onPreferencesChange({ ...preferences, [key]: value });
  };

  /*
   * Appearance controls are only meaningful while cues are actually rendered.
   * Disabling them (rather than hiding) keeps the panel a stable size and makes
   * it obvious that turning subtitles on is what enables them.
   */
  const appearanceDisabled = !subtitlesOn;

  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          disabled={disabled}
          title={
            hardcodedOnly
              ? "Subtitles are burned into this source"
              : hasTracks
                ? "Subtitle options"
                : "No subtitle track for this source"
          }
          className={cn(triggerClass, className)}
        >
          <span>{hardcodedOnly ? "Hardcoded" : subtitlesOn ? "Subtitles" : "Subtitles off"}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" side="bottom" sideOffset={8} className="w-[280px] px-5 pb-5 pt-4">
        {hardcodedOnly ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            This source burns Italian subtitles directly into the video, so they cannot be turned
            off or restyled. Switch host to use selectable tracks.
          </p>
        ) : !hasTracks ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            The current source provides no subtitle track. Try another host from the Host menu.
          </p>
        ) : (
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-3">
              <strong className="font-display text-lg">Subtitles</strong>
              <Switch
                checked={subtitlesOn}
                onCheckedChange={(checked) => {
                  // Turning off clears the selection; turning on falls back to the
                  // first available track, since the panel only renders when at
                  // least one exists.
                  onSelectTrack(checked ? (tracks[0]?.label ?? null) : null);
                }}
                aria-label="Toggle subtitles"
              />
            </div>

            <div
              role="group"
              aria-label="Track"
              className="flex max-h-[230px] flex-col overflow-y-auto"
            >
              <TrackOption
                label="Off"
                selected={!subtitlesOn}
                onSelect={() => onSelectTrack(null)}
              />
              {tracks.map((track) => (
                <TrackOption
                  key={track.label}
                  label={track.language || track.label}
                  selected={subtitlesOn && track.label === activeLabel}
                  onSelect={() => onSelectTrack(track.label)}
                />
              ))}
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className={rowLabelClass}>Text size</span>
                <span className="text-sm tabular-nums">{preferences.fontSizePx}px</span>
              </div>
              <input
                type="range"
                min={SUBTITLE_FONT_SIZE_MIN}
                max={SUBTITLE_FONT_SIZE_MAX}
                step={SUBTITLE_FONT_SIZE_STEP}
                value={preferences.fontSizePx}
                disabled={appearanceDisabled}
                onChange={(e) => setPreference("fontSizePx", Number(e.target.value))}
                aria-label="Subtitle text size"
                className="oa-range"
                style={rangeFill(
                  preferences.fontSizePx,
                  SUBTITLE_FONT_SIZE_MIN,
                  SUBTITLE_FONT_SIZE_MAX
                )}
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className={rowLabelClass}>Background</span>
                <span className="text-sm tabular-nums">
                  {Math.round(preferences.backgroundOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={SUBTITLE_OPACITY_MIN}
                max={SUBTITLE_OPACITY_MAX}
                step={SUBTITLE_OPACITY_STEP}
                value={preferences.backgroundOpacity}
                disabled={appearanceDisabled}
                onChange={(e) => setPreference("backgroundOpacity", Number(e.target.value))}
                aria-label="Subtitle background opacity"
                className="oa-range"
                style={rangeFill(
                  preferences.backgroundOpacity,
                  SUBTITLE_OPACITY_MIN,
                  SUBTITLE_OPACITY_MAX
                )}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className={rowLabelClass}>Text colour</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={preferences.color}
                  disabled={appearanceDisabled}
                  onChange={(e) => setPreference("color", e.target.value)}
                  aria-label="Subtitle text colour"
                  className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent disabled:cursor-not-allowed disabled:opacity-40"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={appearanceDisabled}
                  onClick={() => onPreferencesChange({ ...DEFAULT_SUBTITLE_PREFERENCES })}
                  className="h-8 px-2 text-muted-foreground"
                >
                  Reset
                </Button>
              </div>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
