import { Loader2 } from "lucide-react";
import React from "react";

import { Button } from "@/renderer/components/ui/button";
import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import { cn } from "@/renderer/lib/utils";
import { SHADER_PRESETS, SHADER_PRESET_IDS, type ShaderPresetId } from "@/shared/shader-presets";

import { MemberList } from "./member-list";

interface PartyLobbyProps {
  /** This person has nothing left to load. */
  isPrepared: boolean;
  shaderPreset: ShaderPresetId;
  onShaderPresetChange: (preset: ShaderPresetId) => void;
}

function describeWait(options: {
  isPrepared: boolean;
  started: boolean;
  shaderName: string;
}): string {
  if (!options.isPrepared) return `Loading the episode and ${options.shaderName}…`;
  return options.started ? "Joining the others…" : "Waiting for everybody to be ready…";
}

/**
 * Shown over the player before an episode starts: each person picks a shader, then
 * waits until everybody has loaded. The choice is kept, so from the second episode on
 * only the waiting is left.
 */
export function PartyLobby({ isPrepared, shaderPreset, onShaderPresetChange }: PartyLobbyProps) {
  const { session, confirmShader, startNow } = useWatchParty();
  const hasConfirmed = session.shader !== null;
  const canStart = session.role === "host" && !session.started && isPrepared;
  const waitingFor = session.members.filter((member) => member.status !== "ready");

  return (
    <div
      role="dialog"
      aria-label="Watch party"
      data-party-lobby={hasConfirmed ? "waiting" : "choosing"}
      className="flex max-h-[calc(100%-120px)] w-[min(760px,92%)] flex-col gap-6 overflow-y-auto rounded bg-popover p-8 text-foreground"
    >
      <header className="flex flex-col gap-1.5">
        <h2 className="font-display text-2xl leading-tight">
          {hasConfirmed ? "Almost there" : "Choose your shader"}
        </h2>
        <p className="text-muted-foreground">
          {hasConfirmed
            ? describeWait({
                isPrepared,
                started: session.started,
                shaderName: SHADER_PRESETS[shaderPreset].label,
              })
            : "Each person can pick a different one. The episode starts when everybody has loaded."}
        </p>
      </header>

      <div className="grid min-h-0 gap-8 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {hasConfirmed ? (
          <div className="flex items-center gap-3 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.7} />
            {SHADER_PRESETS[shaderPreset].label}
          </div>
        ) : (
          <div
            role="radiogroup"
            aria-label="Shader"
            className="-ml-2 flex max-h-[300px] flex-col overflow-y-auto"
          >
            {SHADER_PRESET_IDS.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={shaderPreset === id}
                data-party-shader={id}
                onClick={() => onShaderPresetChange(id)}
                className={cn(
                  "flex items-stretch gap-3 rounded py-2 pl-2 pr-3 text-left outline-none hover:text-accent-glow focus-visible:underline",
                  shaderPreset === id && "text-accent-glow"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("oa-mark mt-0.5 shrink-0", shaderPreset !== id && "invisible")}
                />
                <span className="flex flex-col gap-0.5">
                  <strong className="font-bold">{SHADER_PRESETS[id].label}</strong>
                  <span className="text-[13px] leading-snug text-muted-foreground">
                    {SHADER_PRESETS[id].description}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        <section className="flex min-w-0 flex-col gap-3 text-sm">
          <h3 className="text-muted-foreground">In the room</h3>
          <MemberList members={session.members} />
        </section>
      </div>

      {hasConfirmed ? (
        canStart && waitingFor.length > 0 ? (
          <div className="flex items-center gap-4">
            <Button
              type="button"
              variant="outline"
              data-party-action="start-now"
              onClick={startNow}
            >
              Start without waiting
            </Button>
            <span className="text-sm text-muted-foreground">
              Whoever is still loading joins in as soon as they are ready.
            </span>
          </div>
        ) : null
      ) : (
        <Button
          type="button"
          className="ml-1 self-start"
          data-party-action="confirm-shader"
          onClick={() => confirmShader(shaderPreset)}
        >
          I&apos;m ready
        </Button>
      )}
    </div>
  );
}
