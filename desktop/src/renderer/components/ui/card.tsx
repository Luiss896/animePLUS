import { type VariantProps, cva } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/renderer/lib/utils";

/**
 * Grouping primitive.
 *
 * Koma has no boxes: a card is only spacing, with no border, fill or shadow. The
 * `muted` variant is the exception, a filled block for a notice that must stand
 * apart from the page around it.
 */
const cardVariants = cva("text-card-foreground", {
  variants: {
    variant: {
      default: "",
      muted: "rounded bg-muted",
    },
    padding: {
      none: "",
      sm: "p-4",
      default: "p-5",
      lg: "p-6",
    },
  },
  defaultVariants: {
    variant: "default",
    padding: "none",
  },
});

export interface CardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {
  /**
   * Semantic element to render. Defaults to `div`; page blocks use `section` so
   * the document outline stays meaningful. Typed loosely on purpose — a fully
   * polymorphic ref type is not worth the complexity here, and `div` attributes
   * are valid on every element this accepts.
   */
  as?: "div" | "section" | "article" | "li";
}

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant, padding, as: As = "div", ...props }, ref) => {
    const Comp = As as React.ElementType;
    return (
      <Comp ref={ref} className={cn(cardVariants({ variant, padding }), className)} {...props} />
    );
  }
);
Card.displayName = "Card";

/**
 * Card heading block. Kept separate from `Card` so headers can sit outside the
 * padded body (e.g. full-bleed media cards).
 */
const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("flex flex-col gap-1", className)} {...props} />
  )
);
CardHeader.displayName = "CardHeader";

const CardTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h2 ref={ref} className={cn("font-display text-[22px] leading-tight", className)} {...props} />
  )
);
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p ref={ref} className={cn("text-muted-foreground", className)} {...props} />
));
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => <div ref={ref} className={cn("", className)} {...props} />
);
CardContent.displayName = "CardContent";

export { Card, CardContent, CardDescription, CardHeader, CardTitle, cardVariants };
