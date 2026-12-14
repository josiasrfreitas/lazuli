"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { ChartColumn, Hash, PanelRight, Table2 } from "lucide-react";
import { useState, type ReactElement } from "react";

import { RenderBlocks } from "../blocks/render-blocks";
import { InvalidRequest, NoMetric, PermissionRefusal } from "../blocks/result-states";
import type { Block } from "../blocks/spec";
import { SpreadsheetAction } from "../blocks/spreadsheet-action";
import { Composer } from "../chat/composer";
import { SuggestionCard } from "../chat/suggestion";
import { inlineBlocks, TraceLine, TurnView, type BlocksRenderer } from "../chat/transcript";
import { partProgress, type LiveTurn } from "../chat/use-chat-player";
import {
  ClearConversation,
  LimitNotice,
  useChatSurface,
  type ChatSurface,
} from "../chat/use-chat-surface";
import motion from "../motion.module.css";
import { PERSON, TODAY_LABEL, type AltProps } from "../shell-parts";
import styles from "./alt-c.module.css";
import { FrameC, PendingAccordion } from "./frame-c";
import { AnalyticsC, FixedC } from "./views-c";

/*
 * Alternative C · "Mesa dividida": the conversation is a narrow column, with Pendências as an
 * accordion on top; each answer lists its blocks as chips, and the selected answer is laid out at
 * full size on the desk beside it. On a narrow screen the blocks come back inline.
 */

const KIND: Record<Block["type"], { label: string; icon: typeof Hash }> = {
  stat: { label: "Número", icon: Hash },
  chart: { label: "Gráfico", icon: ChartColumn },
  table: { label: "Tabela", icon: Table2 },
  text: { label: "Texto", icon: Hash },
};

function blockName(block: Block): string {
  if (block.type === "stat") return block.label;
  if (block.type === "text") return block.text;
  return block.title ?? "Valores";
}

const mobileBlocks = inlineBlocks({ chart: "md", stat: "md" });

/** In the column a card is only pointed at; it is shown on the desk (inline on a narrow screen). */
function deskCard(card: ReactElement): ReactElement {
  return (
    <>
      <p className={cn(styles.hint, styles.desktopOnly, "flex items-center gap-1.5")}>
        <PanelRight aria-hidden="true" className="size-3.5" />
        Resposta na mesa, ao lado.
      </p>
      <div className={styles.mobileOnly}>{card}</div>
    </>
  );
}

function chipsRenderer(input: {
  selected: string | undefined;
  select: (id: string) => void;
}): BlocksRenderer {
  return function Chips(props) {
    const arrived = props.part.blocks.slice(0, Math.max(props.shown - 1, 0));
    return (
      <div className="grid grid-cols-1 gap-2">
        <div className={styles.desktopOnly}>
          <TraceLine arriving={props.shown > 1} running={props.running} text={props.part.trace} />
          <ul aria-label="Blocos da resposta" className={cn(styles.chips, "mt-2", motion.stagger)}>
            {arrived.map((block, index) => {
              const Icon = KIND[block.type].icon;
              return (
                <li key={`${props.turnId}-${index}`}>
                  <button
                    aria-pressed={input.selected === props.turnId}
                    className={styles.chip}
                    onClick={() => input.select(props.turnId)}
                    type="button"
                  >
                    <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className={styles.chipKind}>{KIND[block.type].label}</span>
                    <span className="truncate">{blockName(block)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className={styles.mobileOnly}>{mobileBlocks(props)}</div>
      </div>
    );
  };
}

function DeskAnswer({ live, chat }: { live: LiveTurn; chat: ChatSurface }): ReactElement {
  const progress = partProgress({ turn: live.turn, step: live.step });
  const blocks = live.turn.answer.flatMap((part, index) =>
    part.kind === "blocks" ? [{ part, progress: progress[index] }] : [],
  );
  const card = live.turn.answer.find((part) => part.kind !== "text" && part.kind !== "blocks");
  const ready = progress.every(
    (part, index) => (part.shown > 0 && !part.running) || live.turn.answer[index]?.kind === "text",
  );
  return (
    <div className={cn(styles.deskInner, motion.enter)} key={live.turn.id}>
      <div className={styles.deskHead}>
        <div className="grid min-w-0 flex-1 gap-1">
          <p className={styles.deskEyebrow}>Resposta na mesa</p>
          <h2 className={styles.deskTitle}>{live.turn.question}</h2>
        </div>
        {blocks.length > 0 && ready ? <SpreadsheetAction title={live.turn.question} /> : null}
      </div>
      {blocks.map(({ part, progress: shown }) => (
        <div className={styles.deskCard} key={part.trace}>
          {(shown?.shown ?? 0) > 1 ? (
            <RenderBlocks
              blocks={part.blocks.slice(0, (shown?.shown ?? 1) - 1)}
              layout={{ chart: "lg", stat: "lg" }}
              results={part.results}
            />
          ) : null}
          {shown?.running ? (
            <span className={cn("block h-72 rounded-lg bg-muted", motion.shimmer)} />
          ) : null}
        </div>
      ))}
      {card && progress.at(-1)?.shown === 2 ? (
        <div className="max-w-2xl">
          {card.kind === "refusal" ? <PermissionRefusal dataName={card.dataName} /> : null}
          {card.kind === "invalid" ? <InvalidRequest message={card.message} /> : null}
          {card.kind === "no-metric" ? <NoMetric nearby={card.nearby} onAsk={chat.ask} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function DeskEmpty({ chat }: { chat: ChatSurface }): ReactElement {
  return (
    <div className={styles.deskInner}>
      <div className="grid gap-1">
        <p className={styles.deskEyebrow}>Mesa</p>
        <h2 className={cn(styles.deskTitle, motion.enter)}>
          Olá, {PERSON}. As respostas aparecem aqui, em tamanho grande.
        </h2>
      </div>
      <ul aria-label="Sugestões de pergunta" className={cn(styles.suggestions, motion.stagger)}>
        {chat.suggestions.map((suggestion) => (
          <li key={suggestion.question}>
            <SuggestionCard
              module={suggestion.module}
              onAsk={chat.ask}
              question={suggestion.question}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChatC(props: AltProps): ReactElement {
  const chat = useChatSurface({ scenario: props.state.chat, profile: props.state.profile });
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = chat.turns.find((live) => live.turn.id === chosen) ?? chat.turns.at(-1);
  const renderer = chipsRenderer({ selected: selected?.turn.id, select: setChosen });
  const pane = (
    <>
      <div className={styles.paneHead}>
        <h2 className={styles.paneTitle}>Conversa</h2>
        <span className="ml-auto">
          <ClearConversation chat={chat} compact />
        </span>
      </div>
      <PendingAccordion {...props} />
      <div aria-busy={chat.busy} aria-label="Conversa" className={styles.paneScroll} role="log">
        {chat.empty ? (
          <p className={styles.hint}>Faça uma pergunta abaixo ou escolha uma sugestão na mesa.</p>
        ) : null}
        <div className={styles.transcript}>
          {chat.turns.map((live) => (
            <TurnView
              key={live.turn.id}
              live={live}
              onAsk={chat.ask}
              renderBlocks={renderer}
              wrapCard={deskCard}
            />
          ))}
        </div>
      </div>
      <div className={styles.paneFoot}>
        {chat.limitReached ? <LimitNotice /> : null}
        <Composer {...chat.composer} autoFocus placeholder="Pergunte sobre a escola…" />
      </div>
    </>
  );
  const desk = selected ? (
    <DeskAnswer chat={chat} key={selected.turn.id} live={selected} />
  ) : (
    <DeskEmpty chat={chat} />
  );
  return <FrameC context={TODAY_LABEL} desk={desk} pane={pane} title="Início" />;
}

export function AlternativeC(props: AltProps): ReactElement {
  if (props.state.surface === "chat") return <ChatC {...props} />;
  if (props.state.surface === "fixo") return <FixedC {...props} />;
  return <AnalyticsC {...props} />;
}
