import copyPt from "../../i18n/pt";
import Image from "next/image";
import type { ReactNode } from "react";

import { cn } from "@lazuli/ui";

/** Light artwork hides in dark mode; dark artwork shows only there (or always on navy). */
const LIGHT_ONLY = "dark:hidden";
const DARK_ONLY = "hidden dark:block";

function LazuliWordmark({ onNavy }: { onNavy: boolean }): ReactNode {
  return (
    <svg aria-hidden="true" className="size-full text-brand" viewBox="0 0 330 100">
      <image
        className={onNavy ? "hidden" : LIGHT_ONLY}
        height="100"
        href="/brand/lazuli-wordmark-light.svg"
        width="320"
      />
      <image
        className={onNavy ? undefined : DARK_ONLY}
        height="100"
        href="/brand/lazuli-wordmark-dark.svg"
        width="320"
      />
      <circle data-brand-dot cx="317" cy="69" fill="currentColor" r="5" />
    </svg>
  );
}

/** Use the matching brand artwork without waiting for client theme hydration. */
function BrandArtwork({
  kind,
  onNavy,
  teacher = false,
}: {
  kind: "symbol" | "symbol-small" | "wordmark";
  onNavy: boolean;
  teacher?: boolean;
}): ReactNode {
  if (kind === "wordmark")
    return teacher ? <TeacherWordmark onNavy={onNavy} /> : <LazuliWordmark onNavy={onNavy} />;

  const artwork = teacher && kind === "symbol-small" ? "symbol-small-teacher" : kind;
  return (
    <>
      <Image
        alt=""
        className={cn("size-full object-contain", onNavy ? "hidden" : LIGHT_ONLY)}
        height={100}
        width={100}
        src={`/brand/lazuli-${artwork}-light.svg`}
        loading="eager"
      />
      <Image
        alt=""
        className={cn("size-full object-contain", !onNavy && DARK_ONLY)}
        height={100}
        width={100}
        src={`/brand/lazuli-${artwork}-dark.svg`}
        loading="eager"
      />
    </>
  );
}

const TEACHER_WORDMARK_CUT = "lz-teacher-wordmark-cut";
const TEACHER_GOLD = "#f2c14e";

/**
 * Teacher lockup: a hairline in the surface colour cuts the base of the letters and
 * "professor" sits in the gap, inside the wordmark's own height.
 */
function TeacherWordmark({ onNavy }: { onNavy: boolean }): ReactNode {
  return (
    <svg aria-hidden="true" className="size-full text-brand" viewBox="0 0 330 100">
      <defs>
        <mask
          id={TEACHER_WORDMARK_CUT}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="330"
          height="100"
        >
          <rect width="330" height="100" fill="white" />
          <rect x="0" y="75" width="330" height="4" fill="black" />
        </mask>
      </defs>
      <g mask={`url(#${TEACHER_WORDMARK_CUT})`}>
        <image
          className={onNavy ? "hidden" : LIGHT_ONLY}
          height="100"
          href="/brand/lazuli-wordmark-light.svg"
          width="320"
        />
        <image
          className={onNavy ? undefined : DARK_ONLY}
          height="100"
          href="/brand/lazuli-wordmark-dark.svg"
          width="320"
        />
      </g>
      <text
        fill={onNavy ? TEACHER_GOLD : "currentColor"}
        fontFamily="var(--lz-font-display)"
        fontSize="22"
        fontStyle="italic"
        letterSpacing="10"
        textAnchor="middle"
        x="165"
        y="97"
      >
        {copyPt.teacher3}
      </text>
    </svg>
  );
}

export function BrandSignature({
  entry = false,
  onNavy = false,
  expanded = false,
  teacher = false,
}: {
  entry?: boolean;
  onNavy?: boolean;
  expanded?: boolean;
  /** The teacher area wears the capped owl and the "professor" lockup. */
  teacher?: boolean;
}): ReactNode {
  return (
    <p
      aria-label={teacher ? "Lazuli Professor" : copyPt.lazuli}
      className="flex items-center"
      role="img"
    >
      <span
        aria-hidden="true"
        data-brand-symbol
        className={entry ? "size-16 shrink-0" : "size-8 shrink-0"}
      >
        <BrandArtwork onNavy={onNavy} teacher={teacher} kind={entry ? "symbol" : "symbol-small"} />
      </span>
      <WordmarkSlot entry={entry} expanded={expanded}>
        <BrandArtwork onNavy={onNavy} teacher={teacher} kind="wordmark" />
      </WordmarkSlot>
    </p>
  );
}

/** The collapsed sidebar reveals the wordmark only on hover, focus or an open menu. */
function WordmarkSlot({
  entry,
  expanded,
  children,
}: {
  entry: boolean;
  expanded: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <span
      aria-hidden="true"
      className={cn(
        entry ? "-ml-1.5 h-16 w-52" : "h-8 w-28",
        !entry &&
          !expanded &&
          "opacity-0 transition-opacity duration-200 group-hover/sidebar:opacity-100 group-has-[:focus-visible]/sidebar:opacity-100 group-has-[[data-popup-open]]/sidebar:opacity-100 motion-reduce:transition-none",
      )}
    >
      {children}
    </span>
  );
}
