import React, { useEffect, useState } from "react";

export function AppFooter() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const w = window as Window & { app?: { version?: () => Promise<string> } };
    if (typeof w.app?.version === "function") {
      void w.app
        .version()
        .then((v) => {
          if (!cancelled) setVersion(v);
        })
        .catch(() => {
          /* ignore */
        });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <footer className="mt-auto w-full pb-5 pl-7 pr-12">
      <p className="text-[13px] text-muted-foreground">
        made by Luiss896
        {version && <>, v{version}</>}
      </p>
    </footer>
  );
}
