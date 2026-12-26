import { prefersReducedMotion } from "@/renderer/lib/motion";
import { Theme } from "@/shared/types/theme";

const THEME_KEY = "theme";

export interface ThemePreferences {
  system: Theme;
  local: Theme | null;
}

export async function getCurrentTheme(): Promise<ThemePreferences> {
  const currentTheme = await window.theme.current();
  const localTheme = localStorage.getItem(THEME_KEY) as Theme | null;

  return {
    system: currentTheme,
    local: localTheme,
  };
}

export async function setTheme(newTheme: Theme) {
  switch (newTheme) {
    case "dark":
      await window.theme.dark();
      updateDocumentTheme(true);
      break;
    case "light":
      await window.theme.light();
      updateDocumentTheme(false);
      break;
    case "system": {
      const isDarkMode = await window.theme.system();
      updateDocumentTheme(isDarkMode);
      break;
    }
  }

  localStorage.setItem(THEME_KEY, newTheme);
}

export async function toggleTheme() {
  const isDarkMode = await window.theme.toggle();
  const newTheme = isDarkMode ? "dark" : "light";

  updateDocumentTheme(isDarkMode);
  localStorage.setItem(THEME_KEY, newTheme);
}

/** Paint dark immediately, then honor a saved light or system choice. */
export function applyStoredThemeClass() {
  const stored = localStorage.getItem(THEME_KEY);
  const theme: Theme = stored === "light" || stored === "system" ? stored : "dark";
  const isDark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  updateDocumentTheme(isDark);
}

export async function syncThemeWithLocal() {
  const { local } = await getCurrentTheme();
  if (!local) {
    await setTheme("dark");
    return;
  }

  await setTheme(local);
}

type ViewTransitionDocument = Document & {
  startViewTransition: (update: () => void) => { finished: Promise<void> };
};

function updateDocumentTheme(isDarkMode: boolean) {
  const root = document.documentElement;
  if (root.classList.contains("dark") === isDarkMode) return;

  const update = () => root.classList.toggle("dark", isDarkMode);
  // Before the first render there is no page to turn.
  const hasPage = Boolean(document.getElementById("app")?.childElementCount);
  if (!hasPage || prefersReducedMotion()) {
    update();
    return;
  }

  // Night and day replace each other like the turn of a page; see `data-nav` in global.css.
  root.dataset.nav = "theme";
  void (document as ViewTransitionDocument)
    .startViewTransition(update)
    .finished.catch(() => undefined)
    .then(() => {
      if (root.dataset.nav === "theme") delete root.dataset.nav;
    });
}
