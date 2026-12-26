import React from "react";
import { Link } from "react-router-dom";

import { Logo } from "@/renderer/components/koma/logo";
import { WindowControls } from "@/renderer/components/koma/window-controls";
import { useOs } from "@/renderer/hooks/use-os";
import { cn } from "@/renderer/lib/utils";

import { TitlebarNavSearchHelper } from "./titlebar-nav-search-helper";

export function Titlebar() {
  const os = useOs();

  return (
    <header
      className={cn(
        "draglayer flex h-[60px] shrink-0 items-center pr-2.5",
        // Clears the traffic lights macOS draws in the corner.
        os === "darwin" ? "pl-[92px]" : "pl-7"
      )}
    >
      <Link to="/" className="oa-logo clickable rounded" aria-label="animePLUS, home">
        <Logo />
      </Link>
      <TitlebarNavSearchHelper />
      {os === "win32" ? <WindowControls className="ml-auto" /> : null}
    </header>
  );
}
