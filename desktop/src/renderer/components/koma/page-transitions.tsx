import React, { useContext, useEffect, useMemo } from "react";
import { flushSync } from "react-dom";
import { UNSAFE_NavigationContext as NavigationContext } from "react-router-dom";

/** Not in TypeScript 5.3's DOM types; Electron 31 (Chromium 126) has it. */
type ViewTransitionDocument = Document & {
  startViewTransition: (update: () => void | Promise<void>) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

type Navigator = React.ContextType<typeof NavigationContext>["navigator"];

const PLAYER_PATH = "/watch";

/** Horizontal travel of a leaning edge per pixel of height: tan(9deg), as `--slant`. */
const LEAN = 0.158;

/** Longest wait for a back or forward step, which may not lead anywhere. */
const HISTORY_STEP_TIMEOUT_MS = 250;

/** Time for the browser to notice where the pointer is once the animation is over. */
const HOVER_RECOVERY_MS = 120;

/** The router keeps the route in the hash. */
function currentPath(): string {
  return window.location.hash.replace(/^#/, "").split("?")[0] || "/";
}

function targetPath(to: Parameters<Navigator["push"]>[0]): string {
  const path = typeof to === "string" ? to.split("?")[0] : to.pathname;
  return path || currentPath();
}

/** Outline of a box with leaning sides, as a CSS polygon in window pixels. */
function leaningOutline(left: number, top: number, width: number, height: number): string {
  const lean = height * LEAN;
  const right = left + width;
  const bottom = top + height;
  return `polygon(${left + lean}px ${top}px, ${right}px ${top}px, ${right - lean}px ${bottom}px, ${left}px ${bottom}px)`;
}

/**
 * Where the player grows from: the picture of the episode that was pressed, or
 * the pressed control when it has none.
 */
function originOutline(pressed: Element | null): string {
  const origin =
    pressed?.closest("[data-play-scope]")?.querySelector("[data-play-origin]") ??
    pressed?.closest("button, a");
  const box = origin?.getBoundingClientRect();
  if (!box || box.width === 0) {
    return leaningOutline(window.innerWidth * 0.4, window.innerHeight * 0.4, 280, 158);
  }
  return leaningOutline(box.left, box.top, box.width, box.height);
}

function transitionKind(from: string, to: string): "play" | "close" | "section" {
  if (to === PLAYER_PATH) return "play";
  return from === PLAYER_PATH ? "close" : "section";
}

/**
 * Animates every change of page.
 *
 * It wraps the router's navigator instead of being called by each link, so
 * links, `navigate()` and the back button are all covered and a new page cannot
 * forget it. The browser takes a picture of the old page, the route changes, and
 * the CSS in `styles/global.css` (`data-nav` on `<html>`) animates one into the
 * other. Changes within a page, such as the search text, are left alone.
 */
export function PageTransitions({ children }: { children: React.ReactNode }) {
  const context = useContext(NavigationContext);

  /** Last element pressed; a click handler has no other way to tell us. */
  const pressedRef = React.useRef<Element | null>(null);
  useEffect(() => {
    const remember = (event: Event) => {
      pressedRef.current = event.target instanceof Element ? event.target : null;
    };
    window.addEventListener("click", remember, true);
    return () => window.removeEventListener("click", remember, true);
  }, []);

  const value = useMemo(() => {
    const { navigator } = context;
    let pendingPath: string | null = null;

    const animate = (update: () => void | Promise<void>, path: string | null) => {
      const root = document.documentElement;
      const from = currentPath();
      root.style.setProperty("--oa-origin", originOutline(pressedRef.current));
      pendingPath = path;
      /*
       * Hover is lost while the browser animates pictures instead of the page. An
       * open section menu would close and open again under the pointer.
       */
      const keepsRailOpen = document.querySelector(".oa-rail:hover") !== null;
      if (keepsRailOpen) root.dataset.railOpen = "true";
      const transition = (document as ViewTransitionDocument).startViewTransition(async () => {
        pendingPath = null;
        await update();
        root.dataset.nav = transitionKind(from, currentPath());
      });
      // Both reject when a newer transition replaces this one, which is not an error.
      void transition.ready.catch(() => undefined);
      void transition.finished
        .catch(() => undefined)
        .then(() => {
          if (keepsRailOpen) setTimeout(() => delete root.dataset.railOpen, HOVER_RECOVERY_MS);
        });
    };

    const wrap =
      (method: "push" | "replace"): Navigator["push"] =>
      (to, state, options) => {
        const path = targetPath(to);
        // Second click of a double click: the page is already on its way.
        if (pendingPath === path) return;
        const run = () => navigator[method](to, state, options);
        const still =
          path === currentPath() || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (still || pendingPath !== null) run();
        else animate(() => flushSync(run), path);
      };

    const go: Navigator["go"] = (delta) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        navigator.go(delta);
        return;
      }
      animate(
        () =>
          new Promise<void>((resolve) => {
            // The router listens to the same event and re-renders right after it.
            window.addEventListener("popstate", () => setTimeout(resolve, 0), { once: true });
            setTimeout(resolve, HISTORY_STEP_TIMEOUT_MS);
            navigator.go(delta);
          }),
        null
      );
    };

    const animated: Navigator = {
      createHref: navigator.createHref,
      encodeLocation: navigator.encodeLocation,
      push: wrap("push"),
      replace: wrap("replace"),
      go,
    };
    return { ...context, navigator: animated };
  }, [context]);

  return (
    <NavigationContext.Provider value={value}>
      {/* Gives the stylesheet a violet sheet to put behind the player's edge. */}
      <div aria-hidden="true" className="oa-nav-sheet" />
      {children}
    </NavigationContext.Provider>
  );
}
