import { useEffect, useState } from "react";

/** Operating system name as reported by the main process, or null until known. */
export function useOs(): string | null {
  const [os, setOs] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.app
      .os()
      .then((value) => {
        if (!cancelled) setOs(value);
      })
      .catch(() => {
        /* stays null: the layout then leaves room for nothing */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return os;
}
