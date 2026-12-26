import React, { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";

import { DisabledStreamProviderDialog } from "@/renderer/components/disabled-stream-provider-dialog";
import { isCompleted } from "@/renderer/hooks/use-watched-episodes";
import { type StreamProviderName, isHistoryProviderDisabled } from "@/shared/stream-providers";
import type { HistoryEntry } from "@/shared/types";

export function useResumeHistoryEntry() {
  const navigate = useNavigate();
  const [disabledProvider, setDisabledProvider] = useState<StreamProviderName | null>(null);

  const resumeHistoryEntry = useCallback(
    (entry: HistoryEntry) => {
      if (isHistoryProviderDisabled(entry.provider)) {
        setDisabledProvider(entry.provider);
        return;
      }

      navigate("/watch", {
        state: {
          episode: entry.episode,
          providerOverride: entry.provider,
          // A finished episode starts over instead of opening on its last second.
          ...(entry.currentDurationMs > 0 && !isCompleted(entry)
            ? { resumeFromMs: entry.currentDurationMs }
            : {}),
        },
      });
    },
    [navigate]
  );

  const disabledProviderDialog = (
    <DisabledStreamProviderDialog
      provider={disabledProvider}
      open={disabledProvider !== null}
      onOpenChange={(open) => {
        if (!open) {
          setDisabledProvider(null);
        }
      }}
    />
  );

  return { resumeHistoryEntry, disabledProviderDialog };
}
