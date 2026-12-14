import type { ChatRefusal } from "@lazuli/api";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Ban, Clock, UserX } from "lucide-react";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { chatUsageCopy } from "./copy";
import { resetMoment } from "./reset-label";

/** A limit the person reached, with when the chat answers again. */
export type ReachedLimit = { limit: "month" | "week"; resetsAt: string };

/**
 * The person's own limit reached, if any: then no question is sent and the notice says when the
 * chat answers again. The school limit also applies to SYSTEM_ADMIN.
 */
export function useReachedLimit(): ReachedLimit | null {
  const usage = trpc.chat.myUsage.useQuery();
  const blockedBy = usage.data?.blockedBy;
  if (!usage.data || !blockedBy) return null;
  const resetsAt = blockedBy === "week" ? usage.data.week.resetsAt : usage.data.monthResetsAt;
  if (!resetsAt) return null;
  return { limit: blockedBy, resetsAt };
}

/**
 * The fixed notice for a limit reached. Shown before any question is sent when the person's own
 * usage says so, and when the server refuses one; its wording never comes from the model.
 */
export function ChatLimitNotice({
  reached,
  now,
}: {
  reached: ReachedLimit;
  now: Date;
}): ReactElement {
  return (
    <Alert role="status" variant="warning">
      <AlertIcon>
        <Clock aria-hidden="true" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>
          {reached.limit === "week"
            ? chatUsageCopy.weekReachedTitle
            : chatUsageCopy.monthReachedTitle}
        </AlertTitle>
        <AlertDescription>
          {chatUsageCopy.renewsAt}{" "}
          {resetMoment(reached.resetsAt, reached.limit === "month" ? "month" : now)}.{" "}
          {chatUsageCopy.reachedDescription}
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}

/** The fixed notice for each typed refusal of `/api/chat`. */
export function ChatRefusalNotice({
  refusal,
  now,
}: {
  refusal: ChatRefusal;
  now: Date;
}): ReactElement {
  if (refusal.code === "CHAT_LIMIT_REACHED") return <ChatLimitNotice now={now} reached={refusal} />;
  const notEnabled = refusal.code === "CHAT_NOT_ENABLED";
  return (
    <Alert role="status" variant="neutral">
      <AlertIcon>
        {notEnabled ? <Ban aria-hidden="true" /> : <UserX aria-hidden="true" />}
      </AlertIcon>
      <AlertContent>
        <AlertTitle>
          {notEnabled ? chatUsageCopy.notEnabledTitle : chatUsageCopy.sessionForbiddenTitle}
        </AlertTitle>
        <AlertDescription>
          {notEnabled
            ? chatUsageCopy.notEnabledDescription
            : chatUsageCopy.sessionForbiddenDescription}
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}
