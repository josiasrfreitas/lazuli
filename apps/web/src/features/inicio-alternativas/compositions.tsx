"use client";

import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import type { StaffRole } from "@lazuli/auth/roles";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement, ReactNode } from "react";

import motion from "../catalog-blocks/motion.module.css";
import { KeyNumbers, SectionHeading, Shortcuts } from "../inicio/home/home-parts";
import type { PinContext } from "../inicio/home/pinned-card";
import type { PinnableView } from "../inicio/home/pinnable";
import { PinnedGrid } from "../inicio/home/pinned-grid";
import type { PreferencesHandle } from "../inicio/home/preferences-store";
import { GroupList, PendingSummary, type GroupEditing } from "../inicio/pending-groups";
import { PendingWarning, PendingContent, type PendingState } from "../inicio/pending-panel";
import styles from "./alternativas.module.css";

/*
 * The three compositions of the Início for a person without chat, or without financial data
 * (issue #365, the owner's open question). They share every building block (pinned charts,
 * Pendências, shortcuts, the personalization model) and differ in what the page is for:
 *
 * - **Painel** (analytics first, the workshop's composition A without chat, done properly): the
 *   person's pinned charts fill the page; Pendências stays one click away in the side panel.
 * - **Mesa do dia** (work first): Pendências is the page, the most urgent groups already open on
 *   their cases; shortcuts and a narrow rail of pinned charts sit beside it.
 * - **Visão geral** (mixed): the day in four numbers, then pinned charts beside a short digest of
 *   Pendências and the shortcuts.
 *
 * With chat, the conversation keeps composition A (decided); each composition only chooses what
 * accompanies the empty conversation under its suggestions.
 */

export const ALTERNATIVES = ["painel", "mesa", "visao"] as const;
export type Alternative = (typeof ALTERNATIVES)[number];

export const ALTERNATIVE_LABEL: Record<Alternative, string> = {
  painel: copyPt.inicioAltPanel,
  mesa: copyPt.inicioAltDesk,
  visao: copyPt.overview,
};

export type HomeKit = {
  role: StaffRole;
  handle: PreferencesHandle;
  offered: readonly PinnableView[];
  pinContext: PinContext;
  pending: PendingState;
  editing: boolean;
  groupEditing: GroupEditing | null;
  /** The personalization bar while editing; null otherwise. */
  bar: ReactNode;
};

/** Whether the frame keeps the Pendências button and panel (the desk shows Pendências itself). */
export function framesPending(alternative: Alternative): boolean {
  return alternative !== "mesa";
}

function Page({ children, className }: { children: ReactNode; className?: string }): ReactElement {
  return (
    <div className={styles.scroll}>
      <div className={cn(styles.page, className)}>{children}</div>
    </div>
  );
}

function Painel({ kit }: { kit: HomeKit }): ReactElement {
  return (
    <Page>
      {kit.bar}
      <PinnedGrid
        context={kit.pinContext}
        editing={kit.editing}
        handle={kit.handle}
        offered={kit.offered}
      />
    </Page>
  );
}

function DeskPending({ kit }: { kit: HomeKit }): ReactElement {
  const ready = kit.pending.status === "ready" ? kit.pending : null;
  return (
    <section aria-labelledby="mesa-pendencias" className={cn(styles.panel, styles.deskMain)}>
      <div className={styles.panelHead}>
        <SectionHeading id="mesa-pendencias" title={copyPt.inicioDeskTitle} />
        {ready && !ready.warning && ready.total > 0 ? (
          <p className={styles.panelSummary}>
            <PendingSummary groups={ready.groups} total={ready.total} />
          </p>
        ) : null}
      </div>
      <div className={styles.deskGroups}>
        {ready && ready.groups.length > 0 ? <PendingWarning state={ready} /> : null}
        {ready ? (
          ready.groups.length === 0 ? (
            <PendingContent state={kit.pending} />
          ) : (
            <GroupList
              editing={kit.groupEditing}
              groups={ready.groups}
              openFirst={2}
              preferences={kit.handle.preferences}
            />
          )
        ) : (
          <PendingContent state={kit.pending} />
        )}
      </div>
    </section>
  );
}

function Mesa({ kit }: { kit: HomeKit }): ReactElement {
  return (
    <Page>
      {kit.bar}
      <div className={styles.desk}>
        <DeskPending kit={kit} />
        <aside aria-label={copyPt.inicioDeskRail} className={styles.rail}>
          <section aria-labelledby="mesa-atalhos" className={styles.panel}>
            <SectionHeading id="mesa-atalhos" title={copyPt.inicioShortcuts} />
            <Shortcuts role={kit.role} />
          </section>
          <PinnedGrid
            columns="rail"
            context={kit.pinContext}
            editing={kit.editing}
            emptyHint={copyPt.inicioPinsEmptyRail}
            handle={kit.handle}
            offered={kit.offered}
          />
        </aside>
      </div>
    </Page>
  );
}

const DIGEST_GROUPS = 5;

export function PendingDigest({
  kit,
  onOpenAll,
}: {
  kit: HomeKit;
  onOpenAll?: (() => void) | undefined;
}): ReactElement {
  const ready = kit.pending.status === "ready" ? kit.pending : null;
  const rest = ready ? Math.max(0, ready.groups.length - DIGEST_GROUPS) : 0;
  return (
    <section aria-labelledby="visao-pendencias" className={styles.panel}>
      <div className={styles.panelHead}>
        <SectionHeading id="visao-pendencias" title={copyPt.pendingItems} />
        {ready && !ready.warning && ready.total > 0 ? (
          <p className={styles.panelSummary}>
            <PendingSummary groups={ready.groups} total={ready.total} />
          </p>
        ) : null}
      </div>
      {ready && ready.groups.length > 0 ? (
        <>
          <PendingWarning state={ready} />
          <GroupList
            editing={kit.groupEditing}
            groups={ready.groups}
            limit={kit.groupEditing ? undefined : DIGEST_GROUPS}
            preferences={kit.handle.preferences}
          />
        </>
      ) : (
        <PendingContent state={kit.pending} />
      )}
      {kit.groupEditing ? null : <DigestMore onOpenAll={onOpenAll} rest={rest} />}
    </section>
  );
}

function DigestMore({
  rest,
  onOpenAll,
}: {
  rest: number;
  onOpenAll: (() => void) | undefined;
}): ReactElement | null {
  if (rest <= 0 || !onOpenAll) return null;
  return (
    <button className={styles.moreLink} onClick={onOpenAll} type="button">
      {formatMessage(copyPt.inicioDigestMore, rest)}
    </button>
  );
}

function Visao({ kit, onOpenPending }: { kit: HomeKit; onOpenPending: () => void }): ReactElement {
  return (
    <Page>
      {kit.bar}
      <KeyNumbers context={kit.pinContext} pending={kit.pending} />
      <div className={styles.overview}>
        <div className={styles.overviewMain}>
          <PinnedGrid
            context={kit.pinContext}
            editing={kit.editing}
            handle={kit.handle}
            offered={kit.offered}
          />
        </div>
        <aside aria-label={copyPt.inicioDeskRail} className={styles.rail}>
          <PendingDigest kit={kit} onOpenAll={onOpenPending} />
          <section aria-labelledby="visao-atalhos" className={styles.panel}>
            <SectionHeading id="visao-atalhos" title={copyPt.inicioShortcuts} />
            <Shortcuts role={kit.role} />
          </section>
        </aside>
      </div>
    </Page>
  );
}

/** The body of the Início without chat, for one composition. */
export function HomeBody({
  alternative,
  kit,
  onOpenPending,
}: {
  alternative: Alternative;
  kit: HomeKit;
  onOpenPending: () => void;
}): ReactElement {
  if (alternative === "mesa") return <Mesa kit={kit} />;
  if (alternative === "visao") return <Visao kit={kit} onOpenPending={onOpenPending} />;
  return <Painel kit={kit} />;
}

/**
 * What accompanies the empty conversation (composition A, decided) for each composition: the
 * person's pinned charts (Painel), the day's most urgent groups (Mesa), or the day's numbers and
 * shortcuts (Visão geral). Once a question is asked the conversation takes the page, as decided.
 */
export function ChatCompanion({
  alternative,
  kit,
}: {
  alternative: Alternative;
  kit: HomeKit;
}): ReactElement {
  if (alternative === "mesa")
    return (
      <div className={cn(styles.companion, motion.enter)}>
        <Shortcuts role={kit.role} variant="chips" />
      </div>
    );
  if (alternative === "visao")
    return (
      <div className={cn(styles.companion, motion.enter)}>
        <KeyNumbers context={kit.pinContext} pending={kit.pending} />
        <Shortcuts role={kit.role} variant="chips" />
      </div>
    );
  return (
    <div className={cn(styles.companion, motion.enter)}>
      <SectionHeading detail={copyPt.inicioYourChartsDetail} title={copyPt.inicioYourCharts} />
      <PinnedGrid
        context={kit.pinContext}
        editing={kit.editing}
        handle={kit.handle}
        offered={kit.offered}
      />
    </div>
  );
}
