import React from "react";
import { Outlet, useLocation } from "react-router-dom";

import { AppFooter } from "@/renderer/components/app-footer";
import { InkField } from "@/renderer/components/koma/ink-field";
import { NavMain } from "@/renderer/components/sidebar/nav-main";
import { Titlebar } from "@/renderer/components/titlebar";

export default function SidebarLayout() {
  const { pathname } = useLocation();

  /*
   * The player takes the whole window. It draws its own back button, and its
   * episode panel carries the window controls and the area to drag it by.
   */
  if (pathname === "/watch") {
    return (
      <main className="oa-nav-player flex h-screen flex-col overflow-hidden">
        <Outlet />
      </main>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <Titlebar />
      <div className="relative min-h-0 flex-1">
        <NavMain />
        {/* Keyed so a new page starts from the top instead of the old scroll offset. */}
        <main
          key={pathname}
          className="oa-nav-page ml-[76px] flex h-full flex-col overflow-y-auto overflow-x-hidden"
        >
          <InkField />
          <Outlet />
          <AppFooter />
        </main>
      </div>
    </div>
  );
}
