import React, { useEffect, useRef, useState } from "react";

import { cn } from "@/renderer/lib/utils";

/**
 * A section that comes in when it is scrolled to: the title is uncovered by a
 * leaning edge and its cards are dealt one by one. It happens once per visit.
 */
export function Reveal({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const section = ref.current;
    if (!section) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setRevealed(true);
        observer.disconnect();
      },
      { rootMargin: "0px 0px -8% 0px" }
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={ref}
      data-revealed={revealed || undefined}
      className={cn("oa-reveal", className)}
      {...props}
    >
      {children}
    </section>
  );
}
