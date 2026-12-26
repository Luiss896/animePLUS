import React, { useCallback, useEffect, useState } from "react";

import { AniListConnectDialog } from "@/renderer/components/anilist-connect-dialog";
import { PAGE_CLASS, PageHeader } from "@/renderer/components/page-header";
import { MotionPicker } from "@/renderer/components/motion-picker";
import { SecretSounds } from "@/renderer/components/secret-sounds";
import { ThemePicker } from "@/renderer/components/theme-picker";
import { Button } from "@/renderer/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/renderer/components/ui/select";
import { Switch } from "@/renderer/components/ui/switch";
import { cn } from "@/renderer/lib/utils";
import type { AppUpdateCheckResult } from "@/shared/app-update-types";
import {
  DEFAULT_STREAM_PROVIDER,
  STREAM_PROVIDER_LABELS,
  getEnabledStreamProviders,
  isStreamProviderName,
} from "@/shared/stream-providers";
import type { AniListIntegrationStatus, StreamProvider } from "@/shared/types";

function openExternalUrl(url: string) {
  if (window.urlOpener) {
    void window.urlOpener.openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t border-border pt-[26px] lg:grid-cols-[230px_minmax(0,1fr)]">
      <h2 className="font-display text-2xl leading-tight">{title}</h2>
      <div className="flex flex-col gap-8">{children}</div>
    </section>
  );
}

function SettingsRow({
  title,
  description,
  error,
  children,
}: {
  title: string;
  description: React.ReactNode;
  error?: string | null;
  /** The control, on the right. */
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-10">
      <div className="min-w-0 max-w-[620px]">
        <h3 className="font-bold">{title}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-3">{children}</div>
    </div>
  );
}

/** What the version row says; `no-releases` is information, not a failure. */
function updateDescription(loading: boolean, check: AppUpdateCheckResult | null): string {
  if (loading) return "Checking for updates…";
  if (!check) return "Version unknown.";
  const current = `You have version ${check.currentVersion}`;
  if (check.error === "no-releases") return `${current}. No releases published yet.`;
  if (check.error) return `${current}.`;
  if (check.updateAvailable) return `${current}. Version ${check.latestVersion} is available.`;
  return `${current}, the latest.`;
}

export function SettingsPage() {
  const [updateCheck, setUpdateCheck] = useState<AppUpdateCheckResult | null>(null);
  const [updateLoading, setUpdateLoading] = useState(true);
  const [watchHistoryLoading, setWatchHistoryLoading] = useState(true);
  const [hasWatchHistory, setHasWatchHistory] = useState(false);
  const [clearHistoryBusy, setClearHistoryBusy] = useState(false);
  const [anilistStatus, setAnilistStatus] = useState<AniListIntegrationStatus | null>(null);
  const [anilistStatusLoading, setAnilistStatusLoading] = useState(true);
  const [anilistConnectOpen, setAnilistConnectOpen] = useState(false);
  const [anilistDisconnectBusy, setAnilistDisconnectBusy] = useState(false);
  const [anilistError, setAnilistError] = useState<string | null>(null);
  const [autoAddSequels, setAutoAddSequels] = useState(false);
  const [autoAddLoading, setAutoAddLoading] = useState(true);
  const [autoAddBusy, setAutoAddBusy] = useState(false);
  const enabledStreamProviders = getEnabledStreamProviders();
  // Mirrors resolveEnabledStreamProvider() in the main process, sharing the same
  // constant so the two can no longer drift apart.
  const [activeStreamProvider, setActiveStreamProvider] = useState<StreamProvider>(
    enabledStreamProviders.includes(DEFAULT_STREAM_PROVIDER)
      ? DEFAULT_STREAM_PROVIDER
      : (enabledStreamProviders[0] ?? DEFAULT_STREAM_PROVIDER)
  );
  const [streamProviderLoading, setStreamProviderLoading] = useState(true);
  const [streamProviderBusy, setStreamProviderBusy] = useState(false);
  const [openLogsBusy, setOpenLogsBusy] = useState(false);
  const [openLogsError, setOpenLogsError] = useState<string | null>(null);
  const [incognitoEnabled, setIncognitoEnabled] = useState(false);
  const [incognitoLoading, setIncognitoLoading] = useState(true);
  const [incognitoBusy, setIncognitoBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.streamProvider
      .getActiveProvider()
      .then((provider) => {
        if (!cancelled) {
          setActiveStreamProvider(provider);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setStreamProviderLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.privacy
      .getIncognito()
      .then((enabled) => {
        if (!cancelled) {
          setIncognitoEnabled(enabled);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIncognitoLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setUpdateLoading(true);
      try {
        const result = await window.app.checkForUpdate();
        if (!cancelled) {
          setUpdateCheck(result);
        }
      } finally {
        if (!cancelled) {
          setUpdateLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setWatchHistoryLoading(true);
    void window.recentlyWatched
      .read()
      .then((entries) => {
        if (!cancelled) {
          setHasWatchHistory(entries.length > 0);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setWatchHistoryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshAnilistStatus = useCallback(async () => {
    setAnilistStatusLoading(true);
    try {
      const s = await window.anilist.getStatus();
      setAnilistStatus(s);
      setAnilistError(null);
    } finally {
      setAnilistStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    // Always read the status. This used to be gated on `isDevelopment`, which
    // meant a packaged build never asked the main process whether a token was
    // stored: the UI showed "not connected" on every launch even though the
    // saved token was still valid and the app kept syncing with AniList.
    void refreshAnilistStatus();
  }, [refreshAnilistStatus]);

  useEffect(() => {
    let cancelled = false;
    void window.anilist
      .getAutoAddSequels()
      .then((enabled) => {
        if (!cancelled) setAutoAddSequels(enabled);
      })
      .catch(() => {
        /* keep the default (off) if the setting cannot be read */
      })
      .finally(() => {
        if (!cancelled) setAutoAddLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const onAutoAddChange = useCallback(async (enabled: boolean) => {
    setAutoAddBusy(true);
    try {
      const applied = await window.anilist.setAutoAddSequels(enabled);
      setAutoAddSequels(applied);
    } finally {
      setAutoAddBusy(false);
    }
  }, []);

  const onAnilistDisconnect = useCallback(async () => {
    setAnilistDisconnectBusy(true);
    setAnilistError(null);
    try {
      await window.anilist.disconnect();
      await refreshAnilistStatus();
    } finally {
      setAnilistDisconnectBusy(false);
    }
  }, [refreshAnilistStatus]);

  const onClearWatchHistory = useCallback(async () => {
    setClearHistoryBusy(true);
    try {
      await window.recentlyWatched.clear();
      setHasWatchHistory(false);
    } finally {
      setClearHistoryBusy(false);
    }
  }, []);

  const onUpdateClick = useCallback(() => {
    const url = updateCheck?.releaseUrl;
    if (url) {
      openExternalUrl(url);
    }
  }, [updateCheck?.releaseUrl]);

  const onStreamProviderChange = useCallback(async (provider: StreamProvider) => {
    setStreamProviderBusy(true);
    try {
      const next = await window.streamProvider.setActiveProvider(provider);
      setActiveStreamProvider(next);
    } finally {
      setStreamProviderBusy(false);
    }
  }, []);

  const onIncognitoChange = useCallback(async (enabled: boolean) => {
    setIncognitoBusy(true);
    try {
      const next = await window.privacy.setIncognito(enabled);
      setIncognitoEnabled(next);
    } finally {
      setIncognitoBusy(false);
    }
  }, []);

  const onOpenLogsDirectory = useCallback(async () => {
    setOpenLogsBusy(true);
    setOpenLogsError(null);
    try {
      await window.app.openLogsDirectory();
    } catch (error) {
      setOpenLogsError(error instanceof Error ? error.message : "Could not open log directory.");
    } finally {
      setOpenLogsBusy(false);
    }
  }, []);

  const anilistConnected = Boolean(anilistStatus?.connected);
  const updateError =
    !updateLoading && updateCheck?.error && updateCheck.error !== "no-releases"
      ? `Could not check for updates (${updateCheck.error}).`
      : null;

  return (
    <div className={cn(PAGE_CLASS, "gap-10")}>
      <PageHeader title="Settings" description="Account, playback and appearance." />

      <SettingsSection title="Appearance">
        <SettingsRow title="Theme" description="Night, day, or whatever your system uses.">
          <ThemePicker />
        </SettingsRow>
        <SettingsRow
          title="Animations"
          description="System follows the animation effects setting of your computer."
        >
          <MotionPicker />
        </SettingsRow>
        <SettingsRow
          title="Secrets"
          description="Volume of the scenes hidden in the app. Add your own songs and lines to the folder."
        >
          <SecretSounds />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="AniList">
        <SettingsRow
          title="Account"
          description={
            anilistStatusLoading
              ? "Checking…"
              : anilistStatus?.connected
                ? `Signed in as ${anilistStatus.username}.`
                : "Not connected. Connect it to sync your list, bookmarks and progress."
          }
          error={anilistError}
        >
          {anilistConnected ? (
            <Button
              type="button"
              variant="outline"
              disabled={anilistStatusLoading || anilistDisconnectBusy}
              onClick={() => {
                void onAnilistDisconnect();
              }}
            >
              {anilistDisconnectBusy ? "Disconnecting…" : "Disconnect"}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={anilistStatusLoading}
              onClick={() => {
                setAnilistConnectOpen(true);
              }}
            >
              Connect
            </Button>
          )}
        </SettingsRow>

        <SettingsRow
          title="Track new seasons automatically"
          description={
            <>
              Adds announced and currently-airing sequels of shows you have completed or are
              watching to your list as <em>Planning</em>. AniList does not link seasons together, so
              without this a sequel can be airing and never appear here.
            </>
          }
        >
          <Switch
            checked={autoAddSequels}
            disabled={autoAddLoading || autoAddBusy || !anilistConnected}
            onCheckedChange={(checked) => {
              void onAutoAddChange(checked);
            }}
            aria-label="Add new seasons to my AniList list automatically"
          />
        </SettingsRow>
      </SettingsSection>

      <AniListConnectDialog
        open={anilistConnectOpen}
        onOpenChange={setAnilistConnectOpen}
        onConnected={() => {
          void refreshAnilistStatus();
        }}
      />

      <SettingsSection title="Playback">
        <SettingsRow
          title="Streaming provider"
          description="The source used for search, episodes and playback."
        >
          <Select
            value={activeStreamProvider}
            onValueChange={(value) => {
              if (isStreamProviderName(value)) {
                void onStreamProviderChange(value);
              }
            }}
            disabled={
              streamProviderLoading || streamProviderBusy || enabledStreamProviders.length === 0
            }
          >
            <SelectTrigger data-provider-select="trigger" aria-label="Streaming provider">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {enabledStreamProviders.map((provider) => (
                <SelectItem key={provider} value={provider} data-provider-option={provider}>
                  {STREAM_PROVIDER_LABELS[provider]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>

        <SettingsRow
          title="Incognito mode"
          description="While it is on, watching does not update local history or AniList progress."
        >
          <Switch
            checked={incognitoEnabled}
            disabled={incognitoLoading || incognitoBusy}
            onCheckedChange={(checked) => {
              void onIncognitoChange(checked);
            }}
            aria-label="Incognito mode"
          />
        </SettingsRow>

        <SettingsRow
          title="Watch history"
          description="Clears the playback progress saved on this device."
        >
          <Button
            type="button"
            variant="outline"
            className="text-destructive hover:border-destructive"
            disabled={watchHistoryLoading || !hasWatchHistory || clearHistoryBusy}
            onClick={() => {
              void onClearWatchHistory();
            }}
          >
            Clear history
          </Button>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="App">
        <SettingsRow
          title="Version"
          description={updateDescription(updateLoading, updateCheck)}
          error={updateError}
        >
          {updateCheck?.updateAvailable && updateCheck.releaseUrl ? (
            <Button type="button" disabled={updateLoading} onClick={onUpdateClick}>
              Update
            </Button>
          ) : null}
        </SettingsRow>

        <SettingsRow
          title="Logs"
          description="The folder to share when reporting a problem. Logs older than 30 days are removed automatically."
          error={openLogsError}
        >
          <Button
            type="button"
            variant="outline"
            disabled={openLogsBusy}
            onClick={() => {
              void onOpenLogsDirectory();
            }}
          >
            {openLogsBusy ? "Opening…" : "Open folder"}
          </Button>
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}
