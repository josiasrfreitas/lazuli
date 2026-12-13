"use client";

import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { Gauge, Trash2 } from "lucide-react";
import type { ReactElement } from "react";

import { answerFor, refusalProfile, suggestionsFor, type ChatScript } from "../fixtures/chat";
import { seesUsageCost, type ChatScenario, type Profile } from "../model";
import motion from "../motion.module.css";
import type { ComposerProps } from "./composer";
import { useChatPlayer, type LiveTurn } from "./use-chat-player";

/*
 * What every alternative's chat needs, wired once: the played turns, the composer's props, the
 * suggestions and the limit state. The alternatives only decide the layout.
 */

const WEEKLY_USD = 7;

function costLine(input: { profile: Profile; usage: number }): string | null {
  if (!seesUsageCost(input.profile)) return null;
  const used = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" }).format(
    input.usage * WEEKLY_USD,
  );
  const tokens = new Intl.NumberFormat("pt-BR", { notation: "compact" }).format(
    Math.round(input.usage * 1_310_000),
  );
  return `${used} de US$ 7,00 · ${tokens} tokens nesta semana`;
}

export type ChatSurface = {
  turns: LiveTurn[];
  empty: boolean;
  busy: boolean;
  script: ChatScript;
  limitReached: boolean;
  suggestions: { module: string; question: string }[];
  composer: ComposerProps;
  ask: (question: string) => void;
  clear: () => void;
  /** The profile the scenario is shown as (the refusal is shown as Coordenação to Administração). */
  shownAs: Profile;
};

export function useChatSurface(input: { scenario: ChatScenario; profile: Profile }): ChatSurface {
  const shownAs = input.scenario === "recusa" ? refusalProfile(input.profile) : input.profile;
  const player = useChatPlayer({ scenario: input.scenario, profile: shownAs });
  const limitReached = player.script.limitReached;
  const ask = (question: string): void => {
    if (!limitReached) player.ask(answerFor({ question, profile: shownAs }));
  };
  return {
    turns: player.turns,
    empty: player.turns.length === 0,
    busy: player.busy,
    script: player.script,
    limitReached,
    suggestions: suggestionsFor(shownAs),
    ask,
    clear: player.clear,
    shownAs,
    composer: {
      busy: player.busy,
      blocked: limitReached,
      usage: player.script.usage,
      cost: costLine({ profile: input.profile, usage: player.script.usage }),
      onAsk: ask,
      onStop: player.stop,
    },
  };
}

/** The weekly limit, above the composer: what happened, when it renews, what still works. */
export function LimitNotice({ className }: { className?: string }): ReactElement {
  return (
    <Alert className={cn(motion.enter, className)} role="status" variant="warning">
      <AlertIcon>
        <Gauge aria-hidden="true" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>Você usou toda a cota de perguntas desta semana</AlertTitle>
        <AlertDescription>
          Ela renova na segunda-feira, 14/12, à 0h. As vistas fixas e as Pendências continuam
          disponíveis.
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}

export function ClearConversation({
  chat,
  compact = false,
}: {
  chat: ChatSurface;
  compact?: boolean;
}): ReactElement {
  return (
    <Button
      aria-label={compact ? "Limpar conversa" : undefined}
      disabled={chat.empty}
      onClick={chat.clear}
      size={compact ? "icon-sm" : "sm"}
      variant="ghost"
    >
      <Trash2 aria-hidden="true" />
      {compact ? null : "Limpar conversa"}
    </Button>
  );
}
