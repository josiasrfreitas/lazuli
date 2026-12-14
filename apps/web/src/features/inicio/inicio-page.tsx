"use client";

import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import type { ChatViewAsProfile } from "@lazuli/api";
import type { StaffRole } from "@lazuli/auth/roles";
import { Alert, AlertContent, AlertDescription } from "@lazuli/ui/components/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { Switch } from "@lazuli/ui/components/switch";
import { cn } from "@lazuli/ui/lib/utils";
import {
  lazy,
  Suspense,
  useId,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";

import { trpc } from "~/lib/trpc";

import motion from "../catalog-blocks/motion.module.css";
import { ViewLoading } from "../catalog-blocks/result-states";
import { isViewAsProfile, readSession, writeSession } from "../chat-elements/session-store";

import { InicioFrame } from "./inicio-frame";
import { PreviewNotNarrowed } from "./pending-panel";
import { hasChat, PREVIEW_LABEL, PREVIEW_PROFILES, readsMatchShownRole } from "./profile";
import styles from "./inicio.module.css";

const ChatHome = lazy(() =>
  import("./chat-home").then(({ ChatHome: Component }) => ({ default: Component })),
);
const AnalyticsWorkspace = lazy(() =>
  import("../analytics/analytics-page").then(({ AnalyticsWorkspace: Component }) => ({
    default: Component,
  })),
);

/*
 * The real Início (issue #365, composition A), behind `/laboratorio/inicio-real` until the owner
 * flips `/`. With chat (A1) the conversation is the centre; without chat (A2) the page is Analytics
 * for the profile. Both keep Pendências one click away. A SYSTEM_ADMIN gets a profile preview that
 * only narrows: the chat applies it on the server; reads the server cannot narrow are not loaded.
 */

function subscribeToNothing(): () => void {
  return () => {};
}

/** True in the browser after hydration: the stored conversation exists only there. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

type Person = {
  personId: string;
  name: string;
  role: StaffRole;
  today: string;
  todayLabel: string;
};

type Preview = { viewAs: ChatViewAsProfile; withChat: boolean };

function PreviewControls({
  preview,
  onViewAs,
  onWithChat,
}: {
  preview: Preview;
  onViewAs: (viewAs: ChatViewAsProfile) => void;
  onWithChat: (withChat: boolean) => void;
}): ReactElement {
  const labelId = useId();
  const chatId = useId();
  const items = PREVIEW_PROFILES.map((value) => ({ value, label: PREVIEW_LABEL[value] }));
  return (
    <div aria-label={copyPt.inicioPreviewControls} className={styles.preview} role="group">
      <span className={styles.previewLabel} id={labelId}>
        {copyPt.inicioPreviewViewAs}
      </span>
      <div className="w-40">
        <Select<string>
          items={items}
          onValueChange={(next) => {
            if (next !== null && isViewAsProfile(next)) onViewAs(next);
          }}
          value={preview.viewAs}
        >
          <SelectTrigger aria-labelledby={labelId} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <label className={styles.previewLabel} htmlFor={chatId}>
        <Switch checked={preview.withChat} id={chatId} onCheckedChange={onWithChat} />
        {copyPt.inicioPreviewWithChat}
      </label>
    </div>
  );
}

function Loading({ person }: { person: Person }): ReactElement {
  return (
    <div className={styles.root} data-page-scroll="internal">
      <InicioFrame context={person.todayLabel} pendingEnabled={false} today={person.today}>
        <div aria-busy="true" aria-label={copyPt.loading} className={styles.loading} role="status">
          <span className={cn(styles.loadingLine, motion.shimmer)} />
          <span className={cn(styles.loadingBlock, motion.shimmer)} />
        </div>
      </InicioFrame>
    </div>
  );
}

/** A2 · Início without chat: Analytics for the profile, inside the Início's frame. */
function AnalyticsHome({
  person,
  exact,
  actions,
  notice,
}: {
  person: Person;
  exact: boolean;
  actions?: ReactNode;
  notice?: ReactNode;
}): ReactElement {
  const first = person.name.trim().split(/\s+/u)[0];
  const context = first
    ? `${formatMessage(copyPt.inicioGreetingName, first).replace(/\.$/u, "")} · ${person.todayLabel}`
    : person.todayLabel;
  return (
    <InicioFrame actions={actions} context={context} pendingEnabled={exact} today={person.today}>
      <div className={styles.analytics}>
        {notice}
        {exact ? (
          <Suspense fallback={<ViewLoading />}>
            <AnalyticsWorkspace personId={person.personId} today={person.today} />
          </Suspense>
        ) : (
          <div className={styles.analyticsNotice}>
            <PreviewNotNarrowed detail="analytics" />
          </div>
        )}
      </div>
    </InicioFrame>
  );
}

export function InicioPage(person: Person): ReactElement {
  const hydrated = useHydrated();
  if (!hydrated) return <Loading person={person} />;
  return <InicioContent person={person} />;
}

function initialPreview(person: Person): Preview {
  const stored = person.role === "SYSTEM_ADMIN" ? readSession(person.personId) : undefined;
  return { viewAs: stored?.viewAs ?? "dev", withChat: true };
}

function InicioContent({ person }: { person: Person }): ReactElement {
  const status = trpc.chat.status.useQuery();
  const models = trpc.chat.models.useQuery();
  const systemAdmin = person.role === "SYSTEM_ADMIN";
  const [preview, setPreview] = useState(() => initialPreview(person));
  const exact = readsMatchShownRole(person.role, preview.viewAs);

  if (status.isPending || (status.data?.configured && models.isPending))
    return <Loading person={person} />;

  const controls = (restart?: (viewAs: ChatViewAsProfile) => void): ReactNode =>
    systemAdmin ? (
      <PreviewControls
        onViewAs={(viewAs) => {
          if (restart) restart(viewAs);
          else writeSession(person.personId, { viewAs, messages: [] });
          setPreview((current) => ({ ...current, viewAs }));
        }}
        onWithChat={(withChat) => setPreview((current) => ({ ...current, withChat }))}
        preview={preview}
      />
    ) : null;

  const admitted = status.data?.systemAdmin === true;
  if (!status.data || !hasChat({ admitted, previewWithChat: preview.withChat }))
    return (
      <div className={styles.root} data-page-scroll="internal">
        <AnalyticsHome
          actions={controls()}
          exact={exact}
          notice={
            status.isError ? (
              <div className={styles.analyticsNotice}>
                <Alert variant="neutral">
                  <AlertContent>
                    <AlertDescription>{copyPt.inicioChatStatusFailed}</AlertDescription>
                  </AlertContent>
                </Alert>
              </div>
            ) : null
          }
          person={person}
        />
      </div>
    );

  return (
    <Suspense fallback={<Loading person={person} />}>
      <div className={styles.root} data-page-scroll="internal">
        <ChatHome
          configured={status.data.configured}
          defaultModelId={status.data.defaultModelId}
          frame={({ restart, newConversation, body }) => (
            <InicioFrame
              actions={
                <>
                  {controls(restart)}
                  {newConversation}
                </>
              }
              context={person.todayLabel}
              pendingEnabled={exact}
              today={person.today}
            >
              {body}
            </InicioFrame>
          )}
          models={models.data ?? []}
          name={person.name}
          personId={person.personId}
          role={person.role}
          viewAs={preview.viewAs}
        />
      </div>
    </Suspense>
  );
}
