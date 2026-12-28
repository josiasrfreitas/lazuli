import assert from "node:assert/strict";
import { after, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import type { AnswerEvent, ResultRequest } from "@lazuli/api";
import { ASSISTANT_EVERY_ROW, ASSISTANT_PAGE_SIZE } from "@lazuli/validators";
import { JSDOM } from "jsdom";
import { act } from "react";

import {
  ExpiredConversation,
  type AssistantEngine,
  type Choice,
} from "../../src/features/assistant/engine.js";

// Install the document before Base UI and React DOM choose their browser effects.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true });
const { window } = dom;
class Observer {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
/** Whether the person asked for less motion; only then is a change of the page immediate. */
let reducedMotion = true;
Object.assign(window, {
  matchMedia: () => ({
    matches: reducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
});
window.HTMLElement.prototype.scrollTo = () => {};
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  ResizeObserver: Observer,
  IntersectionObserver: Observer,
  matchMedia: window.matchMedia,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { AssistantHome } = await import("../../src/features/assistant/assistant-home.js");
const { default: LapisHome } = await import("../../src/features/assistant/lapis-home.js");
const { recordedEngine, recordedSubjects } =
  await import("../support/recorded-assistant/engine.js");
const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");
const { Landing } = await import("../../src/features/inicio/home/landing.js");

type Screen = { host: HTMLElement; close: () => void };

function open(engine: AssistantEngine, subjects = recordedSubjects): Screen {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <AssistantHome
        engine={engine}
        frame={({ newConversation, body }) => (
          <>
            {newConversation}
            {body}
          </>
        )}
        name="Pessoa Exemplo"
        subjects={subjects}
      />,
    ),
  );
  return {
    host,
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function button({ host }: Screen, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === name || one.textContent.trim() === name,
  );
  assert.ok(found, `button "${name}"`);
  return found;
}

async function press(screen: Screen, name: string): Promise<void> {
  await act(async () => {
    button(screen, name).click();
    await Promise.resolve();
  });
}

async function until(holds: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !holds(); turn += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  assert.ok(holds(), "the screen never reached the expected state");
}

/** A page of a table, and its rows without the room a last page keeps. */
const PAGE = ASSISTANT_PAGE_SIZE;
const ROWS = "tbody tr:not([aria-hidden])";

const OVERDUE = "Quem está com mensalidade atrasada?";

/** The recorded engine at full speed, keeping what the screen asked for. */
function spied(answer?: AssistantEngine["answer"]): {
  engine: AssistantEngine;
  reads: ResultRequest[];
} {
  const recorded = recordedEngine(0);
  const reads: ResultRequest[] = [];
  return {
    reads,
    engine: {
      answer: answer ?? recorded.answer,
      read: (request, signal) => {
        reads.push(request);
        return recorded.read(request, signal);
      },
    },
  };
}

void it("opens with four questions and an invitation to ask", () => {
  const screen = open(spied().engine);
  assert.match(screen.host.textContent, /Lápis/u);
  assert.match(screen.host.textContent, /O que você quer descobrir hoje/u);
  assert.equal(
    [...screen.host.querySelectorAll("button")].filter((one) => one.textContent.endsWith("?"))
      .length,
    4,
  );
  screen.close();
});

function offered(subjects: string[]): string[] {
  const screen = open(spied().engine, subjects);
  const found = [...screen.host.querySelectorAll("li button")].map((one) => one.textContent);
  screen.close();
  return found;
}

void it("offers only questions about what the server says this person can ask", () => {
  const current = ["lista_turmas", "lista_alunos", "lista_parcelas"];
  assert.deepEqual(offered(current), [
    SEATS,
    OVERDUE,
    "Quantos alunos ativos temos por estágio?",
    "Quanto temos em parcelas a vencer este mês?",
  ]);
  const withReceipts = offered([...current, "lista_recebimentos"]);
  assert.equal(withReceipts.length, 4);
  assert.ok(withReceipts.includes("Quanto recebemos por mês neste ano?"));
  assert.deepEqual(offered(["lista_turmas"]), [SEATS]);
  assert.deepEqual(offered(["lista_horarios"]), ["Quais horários têm vaga à tarde?"]);
  assert.deepEqual(offered([]), []);
});

void it("asks the server for each page and for the order, and never sorts the page it has", async () => {
  const { engine, reads } = spied();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll(ROWS).length === PAGE);
  assert.match(screen.host.textContent, /63 registros/u);
  assert.match(screen.host.querySelector("tfoot")?.textContent ?? "", /Total/u);
  await press(screen, "Próxima página");
  await until(() => reads.at(-1)?.offset === PAGE);
  const header = [...screen.host.querySelectorAll("th button")].find((one) =>
    one.textContent.includes("Falta pagar"),
  );
  assert.ok(header instanceof window.HTMLButtonElement);
  await act(async () => {
    header.click();
    await Promise.resolve();
  });
  await until(() => reads.at(-1)?.sort?.column === "saldo_reais");
  assert.equal(reads.at(-1)?.offset, 0);
  assert.ok(reads.every((read) => read.limit === PAGE));
  screen.close();
});

void it("draws a grouped table from one read of every row, in a size the server accepts", async () => {
  const grouped: AnswerEvent = {
    type: "part",
    position: 0,
    part: {
      type: "table",
      width: "full",
      style: {
        sort: null,
        rows: null,
        totals: [],
        bars: [],
        emphasis: null,
        groupBy: "situacao",
        density: "normal",
      },
      result: "overdue",
      columns: ["aluno", "situacao"],
      title: "Por situação",
    },
  };
  const { engine, reads } = spied(async function* () {
    yield grouped;
    yield { type: "done" };
    await Promise.resolve();
  });
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll(ROWS).length > 1);
  await press(screen, "Próxima página");
  assert.deepEqual(
    reads.map(({ offset, limit }) => ({ offset, limit })),
    [{ offset: 0, limit: ASSISTANT_EVERY_ROW }],
  );
  screen.close();
});

void it("shows the rest of the answer when one part fails", async () => {
  const broken: AnswerEvent[] = [
    { type: "text", position: 0, delta: "São quatro turmas." },
    {
      type: "part",
      position: 1,
      part: {
        type: "table",
        width: "full",
        style: null,
        result: "missing",
        columns: ["turma"],
        title: "Some",
      },
    },
    {
      type: "part",
      position: 2,
      part: {
        type: "table",
        width: "full",
        style: null,
        result: "seats",
        columns: ["inexistente"],
        title: "Outra",
      },
    },
    {
      type: "part",
      position: 3,
      part: {
        type: "table",
        width: "full",
        style: null,
        result: "seats",
        columns: ["turma"],
        title: "Turmas",
      },
    },
    { type: "done" },
  ];
  const { engine } = spied(async function* () {
    yield* broken;
    await Promise.resolve();
  });
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll("tbody tr").length === 4);
  await until(() => screen.host.querySelectorAll("[role=note]").length === 2);
  assert.match(screen.host.textContent, /São quatro turmas\./u);
  screen.close();
});

void it("stops the engine, keeps what arrived and answers again on request", async () => {
  const signals: AbortSignal[] = [];
  const { engine } = spied(async function* (_input, signal) {
    signals.push(signal);
    yield { type: "text", position: 0, delta: signals.length === 1 ? "Pela metade" : "Inteira" };
    if (signals.length === 1)
      await new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("stopped"))),
      );
    yield { type: "done" };
  });
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.textContent.includes("Pela metade"));
  await press(screen, "Parar resposta");
  assert.equal(signals[0]?.aborted, true);
  assert.match(screen.host.textContent, /Pela metade/u);
  await press(screen, "Tentar de novo");
  await until(() => screen.host.textContent.includes("Inteira"));
  assert.doesNotMatch(screen.host.textContent, /Pela metade/u);
  screen.close();
});

/**
 * Turns the view transitions on and holds each change until `land`, as a browser does: the change
 * runs a moment after the click, and everything that happens in between must survive it.
 */
function transitions(): { pending: () => number; land: () => Promise<void>; off: () => void } {
  const changes: (() => void)[] = [];
  reducedMotion = false;
  Object.assign(document, {
    startViewTransition: (change: () => void) => {
      changes.push(change);
      const settled = Promise.resolve();
      return { ready: settled, finished: settled, updateCallbackDone: settled };
    },
  });
  return {
    pending: () => changes.length,
    land: () =>
      act(async () => {
        for (const change of changes.splice(0)) change();
        await Promise.resolve();
      }),
    off: () => {
      reducedMotion = true;
      Reflect.deleteProperty(document, "startViewTransition");
    },
  };
}

type Asked = { conversation: string; turn: string; question: string; signal: AbortSignal };

/** An engine the test speaks through. It ignores the stop on purpose: the screen must not rely on it. */
function spoken(): {
  engine: AssistantEngine;
  asked: Asked[];
  say: (index: number, ...events: AnswerEvent[]) => Promise<void>;
  /** The connection goes: the answer ends without saying how. */
  drop: (index: number) => Promise<void>;
} {
  const asked: Asked[] = [];
  const queues: (AnswerEvent | "drop")[][] = [];
  const wakes: (() => void)[] = [];
  const { engine } = spied(async function* (input, signal) {
    const index = asked.push({ ...input, signal }) - 1;
    const queue = (queues[index] ??= []);
    for (;;) {
      const event = queue.shift();
      if (event === "drop") throw new Error("connection lost");
      if (event) yield event;
      else
        await new Promise<void>((resolve) => {
          wakes[index] = resolve;
        });
      if (event?.type === "done") return;
    }
  });
  const tell = (index: number, ...events: (AnswerEvent | "drop")[]): Promise<void> =>
    act(async () => {
      (queues[index] ??= []).push(...events);
      wakes[index]?.();
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  return { engine, asked, say: tell, drop: (index) => tell(index, "drop") };
}

const says = (delta: string): AnswerEvent => ({ type: "text", position: 0, delta });
const SEATS = "Quais turmas ainda têm vaga?";
const NEW_CONVERSATION = "Começar outra conversa";
const questions = ({ host }: Screen, text: string): number =>
  host.textContent.split(text).length - 1;

void it("answers once when two examples are pressed before the transition lands", async () => {
  const motion = transitions();
  const { engine, asked, say } = spoken();
  // Said as soon as the engine is called: the question must already be there to receive it.
  await say(0, says("Primeira palavra"));
  const screen = open(engine);
  await press(screen, OVERDUE);
  await press(screen, SEATS);
  assert.equal(motion.pending(), 1);
  await motion.land();
  await until(() => screen.host.textContent.includes("Primeira palavra"));
  assert.deepEqual(
    asked.map((one) => one.question),
    [OVERDUE],
  );
  assert.equal(questions(screen, OVERDUE), 1);
  assert.equal(questions(screen, SEATS), 0);
  await press(screen, "Parar resposta");
  assert.equal(asked[0]?.signal.aborted, true);
  await say(0, says(" e mais"), { type: "done" });
  assert.doesNotMatch(screen.host.textContent, /e mais/u);
  screen.close();
  motion.off();
});

void it("retries once when the button is pressed twice", async () => {
  const { engine, asked, say } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await say(0, { type: "failed", reason: "failed" });
  const again = button(screen, "Tentar de novo");
  await act(async () => {
    again.click();
    again.click();
    await Promise.resolve();
  });
  assert.equal(asked.length, 2);
  // The server said it failed, so this is another asking.
  assert.notEqual(asked[0]?.turn, asked[1]?.turn);
  assert.equal(asked[0]?.conversation, asked[1]?.conversation);
  assert.equal(questions(screen, OVERDUE), 1);
  await say(1, says("Agora sim"), { type: "done" });
  assert.match(screen.host.textContent, /Agora sim/u);
  screen.close();
});

void it("repeats the same asking while nothing says it failed, and asks a new one only then", async () => {
  const { engine, asked, say, drop } = spoken();
  const screen = open(engine);
  const turns = (): number[] => {
    const ids = [...new Set(asked.map((one) => one.turn))];
    return asked.map((one) => ids.indexOf(one.turn));
  };
  await press(screen, OVERDUE);
  await say(0, says("Pela metade"));
  await drop(0);
  assert.match(screen.host.textContent, /A conexão caiu/u);
  // Nothing is asked by itself: the person decides.
  assert.deepEqual(turns(), [0]);
  await press(screen, "Tentar de novo");
  await say(1, { type: "failed", reason: "running" });
  await press(screen, "Tentar de novo");
  await press(screen, "Parar resposta");
  await press(screen, "Tentar de novo");
  assert.deepEqual(turns(), [0, 0, 0, 0]);
  // The answer was ready on the server: it comes back, once.
  await say(3, says("Guardada"), { type: "done" });
  assert.match(screen.host.textContent, /Guardada/u);
  assert.doesNotMatch(screen.host.textContent, /Pela metade/u);
  assert.equal(questions(screen, OVERDUE), 1);
  await write(screen, OVERDUE);
  await press(screen, "Enviar pergunta");
  assert.deepEqual(turns(), [0, 0, 0, 0, 1]);
  screen.close();
});

void it("keeps the repeated turn id when the server reports a connection failure", async () => {
  const { engine, asked, say, drop } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await drop(0);
  await press(screen, "Tentar de novo");
  await say(1, { type: "failed", reason: "connection" });
  assert.equal(asked.length, 2);
  await press(screen, "Tentar de novo");
  assert.equal(asked[2]?.turn, asked[0]?.turn);
  screen.close();
});

void it("asks anew in the same press when the server has no answer to give back", async () => {
  const { engine, asked, say, drop } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await drop(0);
  await press(screen, "Tentar de novo");
  await say(1, { type: "failed", reason: "gone" });
  assert.equal(asked.length, 3);
  assert.equal(asked[1]?.turn, asked[0]?.turn);
  assert.notEqual(asked[2]?.turn, asked[0]?.turn);
  assert.doesNotMatch(screen.host.textContent, /A conexão caiu/u);
  // The new one is also lost: it is now the one to repeat, and nothing goes on by itself.
  await drop(2);
  assert.equal(asked.length, 3);
  await press(screen, "Tentar de novo");
  assert.equal(asked[3]?.turn, asked[2]?.turn);
  // Once the server is answering it, a failure there is not a reason to ask by itself.
  await say(
    3,
    { type: "reading", source: "lista_parcelas" },
    { type: "failed", reason: "connection" },
  );
  assert.equal(asked.length, 4);
  await press(screen, "Tentar de novo");
  await say(4, { type: "failed", reason: "gone" });
  await say(5, says("Agora sim"), { type: "done" });
  assert.match(screen.host.textContent, /Agora sim/u);
  screen.close();
});

void it("keeps a late event of the old conversation out of the new one", async () => {
  const motion = transitions();
  const { engine, asked, say } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await motion.land();
  await say(0, says("Resposta antiga"));
  await press(screen, NEW_CONVERSATION);
  assert.equal(asked[0]?.signal.aborted, true);
  // Before and after the new conversation is on screen, the old engine is still talking.
  await say(0, says(" atrasada"));
  await motion.land();
  await press(screen, SEATS);
  await motion.land();
  await say(0, says(" fantasma"), { type: "done" });
  await say(1, says("Resposta nova"), { type: "done" });
  assert.match(screen.host.textContent, /Resposta nova/u);
  assert.doesNotMatch(screen.host.textContent, /antiga|atrasada\b(?!\?)|fantasma/u);
  assert.equal(questions(screen, OVERDUE), 0);
  assert.notEqual(asked[0]?.conversation, asked[1]?.conversation);
  screen.close();
  motion.off();
});

function field({ host }: Screen): HTMLTextAreaElement {
  const found = host.querySelector("textarea");
  assert.ok(found);
  return found;
}

async function write(screen: Screen, text: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(
      field(screen),
      text,
    );
    field(screen).dispatchEvent(new window.Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

/** Sends the form itself, as Enter does, whatever the button says. */
function submit(screen: Screen): void {
  const form = screen.host.querySelector("form");
  assert.ok(form);
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
}

void it("never takes the old question to the new conversation", async () => {
  const motion = transitions();
  const { engine, asked, say } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await motion.land();
  await say(0, { type: "failed", reason: "failed" });
  const again = button(screen, "Tentar de novo");
  // In the same instant as the click, and again once the page has answered it.
  await act(async () => {
    button(screen, NEW_CONVERSATION).click();
    again.click();
    await Promise.resolve();
  });
  assert.equal(button(screen, "Tentar de novo").disabled, true);
  await press(screen, "Tentar de novo");
  await motion.land();
  assert.equal(asked.length, 1);
  assert.equal(screen.host.querySelectorAll("[role=alert]").length, 0);
  // Only the example is left with those words: the opening is back.
  assert.match(screen.host.textContent, /O que você quer descobrir hoje/u);
  assert.equal(button(screen, OVERDUE).disabled, false);
  screen.close();
  motion.off();
});

void it("never takes the old question along without a transition either", async () => {
  const { engine, asked, say } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await say(0, { type: "failed", reason: "failed" });
  const again = button(screen, "Tentar de novo");
  await act(async () => {
    button(screen, NEW_CONVERSATION).click();
    again.click();
    await Promise.resolve();
  });
  assert.equal(asked.length, 1);
  assert.match(screen.host.textContent, /O que você quer descobrir hoje/u);
  screen.close();
});

void it("keeps what was typed when an example was asked first", async () => {
  const motion = transitions();
  const { engine, asked, say } = spoken();
  const screen = open(engine);
  const draft = "E quantos alunos novos?";
  await write(screen, draft);
  // The example and the text in the same instant: the page had no time to say it is taken.
  await act(async () => {
    button(screen, OVERDUE).click();
    submit(screen);
    await Promise.resolve();
  });
  assert.equal(field(screen).value, draft);
  // And once it had: nothing that asks is available.
  assert.equal(button(screen, "Enviar pergunta").disabled, true);
  assert.equal(button(screen, SEATS).disabled, true);
  await act(async () => {
    submit(screen);
    await Promise.resolve();
  });
  assert.equal(field(screen).value, draft);
  await motion.land();
  assert.equal(field(screen).value, draft);
  await say(0, says("Resposta"), { type: "done" });
  await press(screen, "Enviar pergunta");
  assert.deepEqual(
    asked.map((one) => one.question),
    [OVERDUE, draft],
  );
  assert.equal(field(screen).value, "");
  screen.close();
  motion.off();
});

void it("keeps a question typed while the new conversation is on its way, and then sends it", async () => {
  const motion = transitions();
  const { engine, asked, say } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await motion.land();
  await say(0, says("Resposta antiga"), { type: "done" });
  await press(screen, NEW_CONVERSATION);
  await write(screen, SEATS);
  await act(async () => {
    submit(screen);
    await Promise.resolve();
  });
  assert.equal(field(screen).value, SEATS);
  await motion.land();
  assert.equal(asked.length, 1);
  await press(screen, "Enviar pergunta");
  await motion.land();
  await say(1, says("Resposta nova"), { type: "done" });
  assert.match(screen.host.textContent, /Resposta nova/u);
  assert.doesNotMatch(screen.host.textContent, /Resposta antiga/u);
  assert.notEqual(asked[0]?.conversation, asked[1]?.conversation);
  screen.close();
  motion.off();
});

void it("changes page, order and rows together, when the answer arrives", async () => {
  const recorded = recordedEngine(0);
  const gates: (() => void)[] = [];
  let held = false;
  const screen = open({
    answer: recorded.answer,
    read: async (request, signal) => {
      if (held) await new Promise<void>((resolve) => gates.push(resolve));
      return recorded.read(request, signal);
    },
  });
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll(ROWS).length === PAGE);
  held = true;
  const { host } = screen;
  const state = (): {
    range: string;
    order: string | null;
    first: string;
    busy: string | null;
  } => ({
    range: /(?:1|16)–\d+ de 63/u.exec(host.textContent)?.[0] ?? "",
    order:
      [...host.querySelectorAll("th")]
        .find((one) => one.textContent.includes("Falta pagar"))
        ?.getAttribute("aria-sort") ?? null,
    first: host.querySelector("tbody tr")?.textContent ?? "",
    busy: host.querySelector("table")?.closest("[aria-busy]")?.getAttribute("aria-busy") ?? null,
  });
  const arrive = async (): Promise<void> => {
    gates.shift()?.();
    await until(() => state().busy === "false");
  };
  const before = state();
  assert.equal(before.range, "1–15 de 63");
  await press(screen, "Próxima página");
  assert.deepEqual(state(), { ...before, busy: "true" });
  await arrive();
  const second = state();
  assert.equal(second.range, "16–30 de 63");
  assert.notEqual(second.first, before.first);
  const header = [...host.querySelectorAll("th button")].find((one) =>
    one.textContent.includes("Falta pagar"),
  );
  assert.ok(header instanceof window.HTMLButtonElement);
  await act(async () => {
    header.click();
    await Promise.resolve();
  });
  assert.deepEqual(state(), { ...second, busy: "true" });
  await arrive();
  assert.equal(state().range, "1–15 de 63");
  assert.equal(state().order, "ascending");
  assert.notEqual(state().first, second.first);
  screen.close();
});

void it("orders the whole result by the words on screen, across its pages", async () => {
  const screen = open(spied().engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll(ROWS).length === PAGE);
  const situations = (): string[] =>
    [...screen.host.querySelectorAll(ROWS)].map(
      (row) => row.querySelectorAll("td, th")[3]?.textContent ?? "",
    );
  const header = [...screen.host.querySelectorAll("th button")].find((one) =>
    one.textContent.includes("Situação"),
  );
  assert.ok(header instanceof window.HTMLButtonElement);
  const sorted = (): string | null | undefined => header.closest("th")?.getAttribute("aria-sort");
  for (const direction of ["ascending", "descending"]) {
    await act(async () => {
      header.click();
      await Promise.resolve();
    });
    await until(() => sorted() === direction);
  }
  // Unsorted, the first page mixes the two; sorted, its 13 partial payments come together.
  await until(() => situations().lastIndexOf("Pago em parte") === 12);
  const read = situations();
  for (const range of ["16–30", "31–45", "46–60", "61–63"]) {
    await press(screen, "Próxima página");
    await until(() => screen.host.textContent.includes(range));
    read.push(...situations());
  }
  assert.equal(read.length, 63);
  assert.deepEqual(
    read,
    read.toSorted((left, right) => right.localeCompare(left, "pt-BR")),
  );
  screen.close();
});

void it("offers another conversation when this one is over, never the same question", async () => {
  for (const [reason, words] of [
    ["expired", /Essa conversa expirou\. Comece outra\./u],
    ["size", /atingiu o limite de tamanho/u],
  ] as const) {
    const { engine, asked, say } = spoken();
    const screen = open(engine);
    await press(screen, OVERDUE);
    await say(0, { type: "failed", reason });
    assert.match(screen.host.textContent, words);
    assert.doesNotMatch(screen.host.textContent, /Tentar de novo/u);
    const restart = screen.host.querySelector("[role=note] button");
    assert.ok(restart instanceof window.HTMLButtonElement);
    await act(async () => {
      restart.click();
      await Promise.resolve();
    });
    assert.match(screen.host.textContent, /O que você quer descobrir hoje/u);
    assert.equal(asked.length, 1);
    screen.close();
  }
});

void it("says the limit was reached and offers nothing that would be refused again", async () => {
  const { engine, say } = spoken();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await say(0, { type: "failed", reason: "budget" });
  assert.match(screen.host.textContent, /limite de uso do assistente foi atingido/u);
  assert.equal(screen.host.querySelectorAll("[role=note] button").length, 0);
  screen.close();
});

void it("says the conversation expired when a table can no longer be read", async () => {
  const recorded = recordedEngine(0);
  let reads = 0;
  const screen = open({
    answer: recorded.answer,
    read: () => {
      reads += 1;
      return Promise.reject(new ExpiredConversation());
    },
  });
  await press(screen, OVERDUE);
  await until(() => screen.host.textContent.includes("Essa conversa expirou."));
  assert.doesNotMatch(screen.host.textContent, /Tentar de novo/u);
  assert.equal(reads, 1);
  screen.close();
});

void it("turns the asked order around when the same column is pressed twice in a row", async () => {
  const { engine, reads } = spied();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll(ROWS).length === PAGE);
  const header = [...screen.host.querySelectorAll("th button")].find((one) =>
    one.textContent.includes("Falta pagar"),
  );
  assert.ok(header instanceof window.HTMLButtonElement);
  // The second press comes before the rows of the first one.
  for (let pressed = 0; pressed < 2; pressed += 1)
    act(() => {
      header.click();
    });
  await until(() => header.closest("th")?.getAttribute("aria-sort") === "descending");
  assert.deepEqual(reads.at(-1)?.sort, { column: "saldo_reais", direction: "desc" });
  screen.close();
});

/** The Início of one person, over what the server said about their chat. */
async function composer(said: {
  systemAdmin: boolean;
  lapisModelId?: string;
  lapisModels?: object[];
}): Promise<string> {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  const week = { fraction: 0.37, reached: false, resetsAt: "2026-12-21T03:00:00Z" };
  client.setQueryData(getQueryKey(trpc.chat.status, undefined, "query"), {
    mayUse: true,
    configured: true,
    ...said,
  });
  client.setQueryData(getQueryKey(trpc.chat.myUsage, undefined, "query"), {
    available: true,
    week,
    providers: [{ provider: "openai", week }],
    blockedBy: null,
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <trpc.Provider client={createTRPCClient()} queryClient={client}>
        <QueryClientProvider client={client}>
          <LapisHome
            configured
            frame={({ body }) => <>{body}</>}
            name="Teste"
            subjects={[]}
            waiting={false}
          />
        </QueryClientProvider>
      </trpc.Provider>,
    );
    await Promise.resolve();
  });
  const form = host.querySelector("form");
  assert.ok(form);
  const labels = [...form.querySelectorAll("[aria-label]")].map((one) => one.ariaLabel);
  const shown = [form.textContent, ...labels].join(" ");
  act(() => root.unmount());
  host.remove();
  client.clear();
  return shown;
}

void it("shows everyone their week, and the choice of model only to who the server lets choose", async () => {
  const developer = await composer({
    systemAdmin: true,
    lapisModelId: "gpt-6-luna",
    lapisModels: ["gpt-6-luna", "gpt-6.1-terra"].map((id) => ({
      id,
      effort: id === "gpt-6-luna" ? "medium" : "low",
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 5,
    })),
  });
  assert.match(developer, /37%/u);
  assert.match(developer, /GPT 6\.2 Luna/u);
  assert.match(developer, /Modelo/u);
  assert.match(developer, /Médio.*Esforço/u);
  const staff = await composer({ systemAdmin: false });
  assert.match(staff, /37%/u);
  assert.doesNotMatch(staff, /GPT|Modelo|Esforço|US\$/u);
});

void it("keeps the draft and the field itself while the server confirms the access", async (context) => {
  // The server never answers by itself: the test says when the access is known.
  context.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const client = new QueryClient();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const screen: Screen = { host, close: () => act(() => root.unmount()) };
  await act(async () => {
    root.render(
      <trpc.Provider client={createTRPCClient()} queryClient={client}>
        <QueryClientProvider client={client}>
          <Landing
            arriving={false}
            person={{
              mayUseChat: true,
              lapis: true,
              subjects: recordedSubjects,
              personId: "fixture",
              name: "Teste",
              role: "ADMIN",
              today: "2026-12-14",
              todayLabel: "Hoje",
            }}
          />
        </QueryClientProvider>
      </trpc.Provider>,
    );
    await Promise.resolve();
  });
  await until(() => host.querySelector("textarea") !== null);
  const before = field(screen);
  const draft = "E quantos alunos novos?";
  await write(screen, draft);
  assert.equal(button(screen, "Enviar pergunta").disabled, true);
  await act(async () => {
    client.setQueryData(getQueryKey(trpc.chat.status, undefined, "query"), {
      mayUse: true,
      configured: true,
      available: true,
      systemAdmin: false,
      defaultModelId: "gpt-6-luna",
      unavailableModelIds: [],
      modelIds: [],
    });
    await Promise.resolve();
  });
  await until(() => !button(screen, "Enviar pergunta").disabled);
  assert.equal(field(screen), before);
  assert.equal(field(screen).value, draft);
  screen.close();
  host.remove();
  client.clear();
});

void it("sends each question with the model and effort chosen when it was asked, and names who answered", async () => {
  const asked: (string | undefined)[][] = [];
  const waiting: (() => void)[] = [];
  const { engine } = spied(async function* ({ model, effort }) {
    asked.push([model, effort]);
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
    });
    yield { type: "text", position: 0, delta: "Pronto." };
    yield { type: "done", ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const choose = (choice: Choice): void =>
    act(() =>
      root.render(
        <AssistantHome
          engine={engine}
          frame={({ body }) => <>{body}</>}
          choice={choice}
          name="Pessoa Exemplo"
          subjects={recordedSubjects}
        />,
      ),
    );
  const answers = (): string[] =>
    [...host.querySelectorAll("span")]
      .map((one) => one.textContent)
      .filter((text) => text.startsWith("GPT"));
  choose({ model: "gpt-6.1-terra", effort: "low" });
  await press({ host, close: () => {} }, OVERDUE);
  await until(() => asked.length === 1);
  // A choice made while the answer is on its way is for the next question.
  choose({ model: "gpt-6-luna", effort: "high" });
  waiting.shift()?.();
  await until(() => host.textContent.includes("Pronto."));
  assert.deepEqual(asked, [["gpt-6.1-terra", "low"]]);
  assert.deepEqual(answers(), ["GPT 6.1 Terra · Rápido"]);
  act(() => root.unmount());
  host.remove();
});
