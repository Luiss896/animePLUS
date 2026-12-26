import {
  Bookmark,
  CalendarClock,
  History,
  Home,
  type LucideIcon,
  Users,
  Search,
  Settings,
} from "lucide-react";
import React from "react";
import { Link, useLocation } from "react-router-dom";

import { cn } from "@/renderer/lib/utils";

type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
};

const navbarItems: NavItem[] = [
  { title: "Home", href: "/", icon: Home },
  { title: "Search", href: "/search", icon: Search },
  { title: "Bookmarks", href: "/bookmarks", icon: Bookmark },
  { title: "History", href: "/history", icon: History },
  { title: "Following", href: "/following", icon: CalendarClock },
  { title: "Watch party", href: "/party", icon: Users },
  { title: "Settings", href: "/settings", icon: Settings },
];

/**
 * Section menu: icons only, opening over the page with the names on hover or
 * keyboard focus. It overlays instead of pushing, so the page never reflows.
 */
export function NavMain() {
  const { pathname } = useLocation();

  return (
    <nav
      aria-label="Sections"
      className="oa-rail absolute bottom-0 left-0 top-0 z-20 flex flex-col gap-1.5 overflow-hidden bg-background pb-6 pt-5"
    >
      {navbarItems.map((item, index) => {
        const isActive = pathname === item.href;
        return (
          <Link
            key={item.href}
            to={item.href}
            style={{ "--oa-i": index } as React.CSSProperties}
            aria-label={item.title}
            aria-current={isActive ? "page" : undefined}
            draggable={false}
            className={cn(
              "relative flex h-11 shrink-0 items-center oa-rail-item gap-[30px] whitespace-nowrap pl-7 outline-none transition-colors focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4",
              isActive
                ? "font-bold text-foreground"
                : "text-muted-foreground hover:text-foreground",
              item.href === "/settings" && "mt-auto"
            )}
          >
            {isActive ? (
              <span aria-hidden="true" className="oa-mark oa-nav-mark absolute left-2.5 top-3" />
            ) : (
              <span aria-hidden="true" className="oa-mark oa-rail-hint absolute left-2.5 top-3" />
            )}
            <item.icon className="oa-rail-icon h-5 w-5 shrink-0" strokeWidth={1.7} />
            <span className="oa-rail-label">{item.title}</span>
          </Link>
        );
      })}
    </nav>
  );
}
