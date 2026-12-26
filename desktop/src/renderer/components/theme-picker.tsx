import React, { useEffect, useState } from "react";

import { getCurrentTheme, setTheme } from "@/renderer/helpers/theme/theme-helper";
import { AVAILABLE_THEMES } from "@/renderer/helpers/theme/themes";
import type { Theme } from "@/shared/types/theme";

import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

/** Night, day, or whatever the system uses. */
export function ThemePicker() {
  const [currentTheme, setCurrentTheme] = useState<Theme>("dark");

  useEffect(() => {
    void getCurrentTheme().then(({ local }) => {
      if (local) setCurrentTheme(local);
    });
  }, []);

  return (
    <Tabs
      value={currentTheme}
      onValueChange={(value) => {
        const theme = AVAILABLE_THEMES.find((item) => item.value === value)?.value;
        if (!theme) return;
        setCurrentTheme(theme);
        void setTheme(theme);
      }}
    >
      <TabsList aria-label="Theme">
        {AVAILABLE_THEMES.map((theme) => (
          <TabsTrigger key={theme.value} value={theme.value}>
            {theme.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
