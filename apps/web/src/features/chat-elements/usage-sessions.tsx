"use client";

import { Button } from "@lazuli/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@lazuli/ui/components/collapsible";
import { ChevronRight } from "lucide-react";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import motion from "./motion.module.css";
import { modelLabel } from "./model-select";
import { sheetCopy } from "./sheet-copy";

const PAGE_SIZE = 5;
const startedFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

/** Everyone with recorded usage; each person opens to their recent sessions and questions. */
export function UsageSessions(): ReactElement {
  const people = trpc.chat.usageByPerson.useQuery();
  if (!people.data) return <p className="text-caption text-muted-foreground">…</p>;
  if (people.data.length === 0)
    return <p className="text-caption text-muted-foreground">{sheetCopy.sessionsEmpty}</p>;
  return (
    <ul className={`grid gap-1 ${motion.enter}`}>
      {people.data.map((person) => (
        <li key={person.staffUserId}>
          <Collapsible>
            <CollapsibleTrigger
              render={<Button className="group w-full justify-start" size="sm" variant="ghost" />}
            >
              <ChevronRight
                aria-hidden="true"
                className="transition-transform duration-base group-data-panel-open:rotate-90 motion-reduce:transition-none"
              />
              {person.staffName}
              <span className="text-muted-foreground tabular-nums">
                · {person.questions}{" "}
                {person.questions === 1 ? sheetCopy.questionCount : sheetCopy.questionsCount}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent motion="fade">
              <PersonSessions staffUserId={person.staffUserId} />
            </CollapsibleContent>
          </Collapsible>
        </li>
      ))}
    </ul>
  );
}

/** One person's sessions, newest first, loaded a page at a time when the person is opened. */
function PersonSessions({ staffUserId }: { staffUserId: string }): ReactElement {
  const sessions = trpc.chat.sessions.useInfiniteQuery(
    { staffUserId, limit: PAGE_SIZE },
    { getNextPageParam: (page) => page.nextCursor ?? undefined },
  );
  if (sessions.isError)
    return <p className="px-3 text-caption text-destructive">{sheetCopy.sessionsFailed}</p>;
  const items = sessions.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="grid gap-3 py-2 pl-9">
      {items.map((session) => (
        <section className="grid gap-1" key={session.id}>
          <h4 className="text-caption font-semibold text-foreground">
            {startedFormatter.format(session.createdAt)}
            {session.simulatedProfile ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {sheetCopy.viewAsPrefix} {session.simulatedProfile}
              </span>
            ) : null}
          </h4>
          <ol className="grid gap-1">
            {session.messages.map((message) => (
              <li className="text-caption text-muted-foreground" key={message.position}>
                {message.role === "USER" ? (
                  <span className="text-foreground">{message.text}</span>
                ) : (
                  [
                    ...message.toolCalls.map(
                      (call) => `${call.toolName} · ${sheetCopy.toolOutcomes[call.outcome]}`,
                    ),
                    ...(message.modelId === null ? [] : [modelLabel(message.modelId)]),
                  ].join(" · ")
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
      {sessions.hasNextPage ? (
        <Button
          className="justify-self-start"
          disabled={sessions.isFetchingNextPage}
          onClick={() => void sessions.fetchNextPage()}
          size="sm"
          variant="secondary"
        >
          {sheetCopy.moreSessions}
        </Button>
      ) : null}
    </div>
  );
}
