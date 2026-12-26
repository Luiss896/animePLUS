import { exposeAniListContext } from "./anilist/anilist-context";
import { exposeAppContext } from "./app/app-context";
import { exposeEasterEggsContext } from "./easter-eggs/easter-eggs-context";
import { exposeExternalContext } from "./external/external-context";
import { exposePrivacyContext } from "./privacy/privacy-context";
import { exposeRecentlyWatchedContext } from "./recently-watched/recently-watched-context";
import { exposeStreamProviderContext } from "./stream-provider/stream-provider-context";
import { exposeThemeContext } from "./theme/theme-context";
import { exposeWatchPartyContext } from "./watch-party/watch-party-context";
import { exposeWindowControls } from "./window/window-context";

export default function exposeContexts() {
  exposeThemeContext();
  exposePrivacyContext();
  exposeStreamProviderContext();
  exposeAniListContext();
  exposeRecentlyWatchedContext();
  exposeExternalContext();
  exposeAppContext();
  exposeEasterEggsContext();
  exposeWatchPartyContext();
  exposeWindowControls();
}
