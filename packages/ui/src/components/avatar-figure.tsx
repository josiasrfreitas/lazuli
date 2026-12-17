import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { cva } from "class-variance-authority";
import { Check, GraduationCap, TriangleAlert } from "lucide-react";

import { cn } from "../lib/utils";
import { Avatar, type AvatarSize } from "./avatar";

/** What the corner of the picture says. Say the same in words next to it or in its label. */
export type AvatarMark = "check" | "warning" | "graduation" | "question";

const DISC =
  "grid size-full place-items-center rounded-full ring-2 ring-card [&_svg]:size-3/4 [&_svg]:shrink-0";

const marks: Record<AvatarMark, ReactNode> = {
  check: (
    <span className={cn(DISC, "bg-success text-card")}>
      <Check strokeWidth={4} />
    </span>
  ),
  graduation: (
    <span className={cn(DISC, "bg-success text-card")}>
      <GraduationCap strokeWidth={2.75} />
    </span>
  ),
  question: <span className={cn(DISC, "bg-card text-micro font-semibold text-foreground")}>?</span>,
  warning: (
    <TriangleAlert className="size-full scale-125 fill-warning stroke-card" strokeWidth={2.5} />
  ),
};

const markVariants = cva("lz-arrive absolute right-0 grid place-items-center", {
  variants: {
    size: {
      sm: "size-3 translate-x-0.5 translate-y-0.5",
      md: "size-3.5 translate-x-0.5 translate-y-0.5",
      lg: "size-4.5",
      xl: "size-5.5",
      "2xl": "size-5.5",
    },
    // A label takes the bottom of the picture.
    labelled: { true: "top-0", false: "bottom-0" },
  },
});

/** The picture over the initials, which stay when there is none or it does not load. */
export function AvatarPhoto({ src }: { src: string }): ReactElement | null {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  if (state === "failed") return null;
  return (
    <img
      alt=""
      className={cn(
        "absolute inset-0 size-full rounded-full object-cover transition-opacity duration-base ease-standard motion-reduce:transition-none",
        state === "loading" && "opacity-0",
      )}
      decoding="async"
      draggable={false}
      loading="lazy"
      onError={() => setState("failed")}
      onLoad={() => setState("ready")}
      // A picture from cache may finish before the handlers exist.
      ref={(image) => {
        if (image?.complete && image.naturalWidth > 0) setState("ready");
      }}
      src={src}
    />
  );
}

export type AvatarFigureProps = {
  name: string;
  size?: AvatarSize;
  photo?: string | undefined;
  mark?: AvatarMark | undefined;
  /** Who is new to the list. The outline alone is not enough: say it in `label` or beside it. */
  outlined?: boolean;
  /** One word over the picture. Only from `xl` up, where it fits. */
  label?: string | undefined;
  /** Who is on the way out stays visible, only quieter. */
  faded?: boolean;
  /** Replaces the picture, for an avatar that finds its own photo. It must have the same size. */
  children?: ReactNode;
};

/**
 * A person with a photo and one small state mark. The photo is never replaced by the state.
 * Decorative like `Avatar`: the trigger or the text beside it carries the name and the state.
 */
export function AvatarFigure({
  name,
  size = "md",
  photo,
  mark,
  outlined = false,
  label,
  faded = false,
  children,
}: AvatarFigureProps): ReactElement {
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0" data-slot="avatar-figure">
      <span
        className={cn(
          "relative inline-flex rounded-full transition-opacity duration-base ease-standard motion-reduce:transition-none",
          outlined && "outline-2 outline-info",
          faded && "opacity-60",
        )}
      >
        {children ?? (
          <>
            <Avatar name={name} size={size} tone="neutral" />
            {photo && <AvatarPhoto key={photo} src={photo} />}
          </>
        )}
      </span>
      {mark && (
        <span
          className={markVariants({ size, labelled: Boolean(label) })}
          data-mark={mark}
          key={mark}
        >
          {marks[mark]}
        </span>
      )}
      {label && (
        <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-info px-2 text-caption font-semibold text-card">
          {label}
        </span>
      )}
    </span>
  );
}

export type AvatarVacantProps = Omit<ComponentProps<"span">, "children"> & {
  size?: AvatarSize;
  /** How many more places there are, when only one circle stands for all of them. */
  count?: number | undefined;
  /**
   * Something dragged would land here. A pointer handler may set `data-target` on the element
   * instead, without a render.
   */
  target?: boolean;
};

/** An empty place, with the size of the person who would take it. Decorative. */
export function AvatarVacant({
  size = "md",
  count,
  target = false,
  className,
  ...props
}: AvatarVacantProps): ReactElement {
  return (
    <Avatar
      data-target={target || undefined}
      data-vacant=""
      {...props}
      className={cn(
        "border border-dashed border-input bg-transparent text-muted-foreground",
        "transition-[scale,background-color,border-color] duration-fast ease-standard motion-reduce:transition-none",
        "data-target:scale-115 data-target:border-solid data-target:border-interactive data-target:bg-accent",
        "motion-reduce:data-target:scale-100",
        className,
      )}
      name=""
      size={size}
      tone="neutral"
    >
      {count}
    </Avatar>
  );
}
