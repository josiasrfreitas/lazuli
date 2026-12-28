"use client";

import copyPt from "../../i18n/pt";
import { cn } from "@lazuli/ui/lib/utils";
import { Info } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import motion from "../catalog-blocks/motion.module.css";
import { ReadError } from "../catalog-blocks/result-states";
import { useTweenedNumber } from "../catalog-blocks/use-motion";
import type { AnalyticsCardMeta } from "./card-catalog";
import styles from "./cards.module.css";

/*
 * The frame every card shares: title, what is counted and the period it covers, the actions at
 * the end of the header, a body and an optional footer. The states (loading, failed, empty, a
 * partial note) live here so every card speaks the same way.
 */

export function CardFrame({
  card,
  period,
  busy = false,
  actions,
  footer,
  children,
}: {
  card: Pick<AnalyticsCardMeta, "id" | "title" | "description">;
  /** The period the numbers cover, in words ("2026.2", "Hoje"). */
  period: string | null;
  busy?: boolean;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const headingId = `cartao-${card.id.replace(".", "-")}`;
  return (
    <section aria-busy={busy} aria-labelledby={headingId} className={styles.card} data-busy={busy}>
      <header className={styles.cardHeader}>
        <div className={styles.cardHeading}>
          <h2 className={styles.cardTitle} id={headingId}>
            {card.title}
          </h2>
          <p className={styles.cardCaption}>
            {period ? (
              <>
                <span className={motion.fade} key={period}>
                  {period}
                </span>
                {" · "}
              </>
            ) : null}
            {card.description}
          </p>
        </div>
        {actions ? <div className={styles.cardActions}>{actions}</div> : null}
      </header>
      <div className={styles.cardBody}>{children}</div>
      {footer ? <footer className={styles.cardFooter}>{footer}</footer> : null}
    </section>
  );
}

export function CardLoading(): ReactElement {
  return (
    <div aria-busy="true" aria-label={copyPt.loading} className={styles.skeleton} role="status">
      <span className={motion.shimmer} />
      <span className={motion.shimmer} />
      <span className={motion.shimmer} />
    </div>
  );
}

export function CardFailed({ retry }: { retry: () => void }): ReactElement {
  return (
    <div className={styles.empty}>
      <ReadError onRetry={retry} />
    </div>
  );
}

export function CardEmpty({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
}): ReactElement {
  return (
    <div className={cn(styles.empty, motion.enter)}>
      {icon}
      <strong>{title}</strong>
      {description ? <p>{description}</p> : null}
    </div>
  );
}

/** A partial state said in words: what is there, what is still missing and why. */
export function CardNote({ children }: { children: ReactNode }): ReactElement {
  return (
    <p className={cn(styles.note, motion.enter)}>
      <Info aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** A number counted up when it appears and gliding to each new value, formatted at every step. */
export function TweenedValue({
  value,
  format,
}: {
  value: number;
  format: (value: number) => string;
}): ReactElement {
  const gliding = useTweenedNumber(value);
  // Money is never shown mid-glide: every step would read as a real amount.
  const shown = format(value).includes("R$") ? value : gliding;
  // Screen readers get the final value at once; the glide is only visual.
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className={styles.srOnly}>{format(value)}</span>
    </>
  );
}

/** One highlight number with its label and an optional detail line. */
/**
 * A card's body while its read settles: the result once there is one (`children`), else the
 * failure with a retry, else the skeleton.
 */
export function CardResult({
  failed,
  retry,
  children,
}: {
  failed: boolean;
  retry: () => void;
  children?: ReactNode;
}): ReactNode {
  if (children !== undefined && children !== null && children !== false) return children;
  return failed ? <CardFailed retry={retry} /> : <CardLoading />;
}

/** A count as people read it, with thousands grouped (6.062). */
export const integer = (value: number): string => Math.round(value).toLocaleString("pt-BR");

export function Stat({
  label,
  value,
  format,
  detail,
  lead = false,
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  detail?: ReactNode;
  lead?: boolean;
}): ReactElement {
  return (
    <div className={cn(styles.stat, lead && styles.lead)}>
      <dt>{label}</dt>
      <dd>
        <TweenedValue format={format} value={value} />
      </dd>
      {detail ? <dd>{detail}</dd> : null}
    </div>
  );
}
