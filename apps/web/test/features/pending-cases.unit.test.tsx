import assert from "node:assert/strict";
import { after, afterEach, beforeEach, it } from "node:test";
import type { RouterOutputs } from "@lazuli/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JSDOM } from "jsdom";
import { setTimeout as delay } from "node:timers/promises";
import { act, type ReactElement } from "react";

// Install the document before Base UI and React DOM choose their browser effects.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
const { window } = dom;

/** The end of every list counts as near, so each page asks for the next one. */
class NearObserver {
  constructor(private readonly notify: (entries: { isIntersecting: boolean }[]) => void) {}
  observe(target: Element): void {
    // Next.js links observe themselves too, to prefetch: those stay out of view.
    if (target.hasAttribute("aria-hidden"))
      queueMicrotask(() => this.notify([{ isIntersecting: true }]));
  }
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  IntersectionObserver: NearObserver,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");
const { GroupList } = await import("../../src/features/inicio/pending-groups.js");
const { panelGroups } = await import("../../src/features/inicio/pending-model.js");
type WorkGroup = Parameters<typeof panelGroups>[0][number];

const TODAY = "2026-12-15";
const PREVIEW = 4;
const SETTLE_MS = 20;
const ROUNDS = 5;
type Input = { kind?: string; teacherId?: string; page?: number; pageSize?: number };
type Answer = (input: Input) => object;
let answers = new Map<string, Answer>();
/** The server is out of reach. */
let down = false;
let asked: string[] = [];
const realFetch = globalThis.fetch;

beforeEach(() => {
  asked = [];
  down = false;
  globalThis.fetch = (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    const url = new URL(address, "http://localhost/");
    const names = url.pathname.split("/").at(-1)!.split(",");
    if (down) return Promise.reject(new Error("fixture"));
    const inputs = new Map(
      Object.entries(
        JSON.parse(url.searchParams.get("input") ?? "{}") as Record<string, { json?: Input }>,
      ),
    );
    const results = names.map((name, index) => {
      asked.push(name);
      const answer = answers.get(name);
      assert.ok(answer, `unexpected request: ${name}`);
      return { result: { data: { json: answer(inputs.get(String(index))?.json ?? {}) } } };
    });
    return Promise.resolve(Response.json(results));
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Runs `change`, then one round per page: React applies a round's effects only as it ends. */
async function settle(change: () => void): Promise<void> {
  for (let round = 0; round < ROUNDS; round++)
    await act(async () => {
      if (round === 0) change();
      await delay(SETTLE_MS);
    });
}

async function openGroup(group: WorkGroup): Promise<{ host: HTMLElement; close: () => void }> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const tree: ReactElement = (
    <trpc.Provider client={createTRPCClient()} queryClient={client}>
      <QueryClientProvider client={client}>
        <GroupList groups={panelGroups([group], TODAY)} />
      </QueryClientProvider>
    </trpc.Provider>
  );
  await settle(() => root.render(tree));
  assert.deepEqual(asked, [], "a closed group asks for nothing");
  await settle(() => host.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  return {
    host,
    close: () => {
      act(() => root.unmount());
      client.clear();
      host.remove();
    },
  };
}

const links = (host: HTMLElement): string[] =>
  [...host.querySelectorAll<HTMLAnchorElement>("li li a")].map(
    (anchor) => anchor.getAttribute("href") ?? "",
  );

type QueueItem = RouterOutputs["dashboard"]["pending"]["items"][number];
const item = (id: string, href: string): QueueItem => ({
  id,
  title: `Caso ${id}`,
  detail: "Detalhe",
  date: null,
  action: { kind: "link", href },
});

function queue(key: "coverage" | "planning" | "documents", items: QueueItem[]): WorkGroup {
  answers = new Map([
    [
      "dashboard.pending",
      ({ kind, page = 1, pageSize = 12 }) => {
        assert.equal(kind, key);
        return { total: items.length, items: items.slice((page - 1) * pageSize, page * pageSize) };
      },
    ],
  ]);
  return { key, count: items.length, items: items.slice(0, PREVIEW), hasMore: true };
}

const classesOf = (id: number): string => `/turmas?professor=docente-${id}&estado=ACTIVE`;

void it("reaches the fifth leaving teacher and their classes", async () => {
  const items = [1, 2, 3, 4, 5].map((id) => item(`teacher:${id}`, classesOf(id)));
  const { host, close } = await openGroup(queue("coverage", items));
  assert.deepEqual(
    links(host),
    [1, 2, 3, 4, 5].map((id) => classesOf(id)),
  );
  assert.equal(host.querySelector('a[href="/turmas"]'), null);
  close();
});

void it("leads the stage without a program, in fifth place, to the stages", async () => {
  const items = [1, 2, 3, 4].map((id) => item(`turma-${id}`, `/turmas/${id}?secao=planejamento`));
  items.push(item("estagio", "/estagios"));
  const { host, close } = await openGroup(queue("planning", items));
  assert.equal(links(host).at(-1), "/estagios");
  assert.equal(links(host).length, 5);
  close();
});

void it("pages through a long queue until its last case, once each", async () => {
  const items = Array.from({ length: 30 }, (_value, index) => item(`t-${index}`, `/x/${index}`));
  const { host, close } = await openGroup(queue("coverage", items));
  assert.deepEqual(
    links(host),
    items.map((_item, index) => `/x/${index}`),
  );
  assert.equal(asked.filter((name) => name === "dashboard.pending").length, 3);
  close();
});

const lesson = (id: string): object => ({
  id,
  classId: `turma-${id}`,
  className: "Teens 4",
  date: "2026-12-10",
  startTime: "10:00",
  endTime: "11:00",
  ageDays: 5,
  priority: "low",
  missing: ["chamada"],
});

void it("reaches a fifth lesson that belongs to another teacher", async () => {
  const own = ["1", "2", "3", "4"].map((id) => lesson(id));
  answers = new Map<string, Answer>([
    [
      "dashboard.pendingLessonSummaries",
      () => [
        { teacherId: "a", teacherName: "Docente A", high: 0, low: 4, total: 4 },
        { teacherId: "b", teacherName: "Docente B", high: 0, low: 1, total: 1 },
      ],
    ],
    [
      "dashboard.pendingLessonPage",
      ({ teacherId }) =>
        teacherId === "a" ? { total: 4, lessons: own } : { total: 1, lessons: [lesson("5")] },
    ],
  ]);
  const preview = own.map((row) => ({ ...row, teacherId: "a", teacherName: "Docente A" }));
  const { host, close } = await openGroup({
    key: "lessons",
    count: 5,
    hasMore: true,
    items: preview as Extract<WorkGroup, { key: "lessons" }>["items"],
  });
  assert.equal(links(host).length, 5);
  assert.equal(links(host).at(-1), "/turmas/turma-5?secao=aulas&aula=5&voltar=%2F");
  assert.match(host.textContent ?? "", /Docente B/u);
  close();
});

const contract = (
  id: number,
  overdueDays: number,
): Extract<WorkGroup, { key: "overdue" }>["items"][number] => ({
  contractId: `c-${id}`,
  studentId: `s-${id}`,
  studentName: `Aluno ${id}`,
  installmentCount: 1,
  balanceCents: 10_000,
  owedTodayCents: 10_600,
  overdueDays,
});

void it("shows what the overdue group owes and filters a long list by urgency", async () => {
  const all = Array.from({ length: 120 }, (_value, id) => contract(id, id < 20 ? 95 : 10));
  answers = new Map([["dashboard.overdueContracts", () => all]]);
  const { host, close } = await openGroup({
    key: "overdue",
    count: all.length,
    hasMore: true,
    items: all.slice(0, PREVIEW),
  });
  assert.match(host.textContent ?? "", /Total vencido, sem encargos\s*R\$\s12\.000,00/u);
  assert.equal(links(host).length, 120);
  const chip = host.querySelector<HTMLButtonElement>("[role=group] button")!;
  assert.equal(chip.textContent, "90+ dias · 20");
  await settle(() => chip.click());
  assert.equal(links(host).length, 20);
  await settle(() => chip.click());
  assert.equal(links(host).length, 120);
  close();
});

void it("keeps the first cases and offers another try when the rest fails", async () => {
  const items = [1, 2, 3, 4, 5].map((id) => item(`t-${id}`, `/x/${id}`));
  const group = queue("coverage", items);
  down = true;
  const { host, close } = await openGroup(group);
  assert.equal(links(host).length, PREVIEW);
  const retry = host.querySelector<HTMLButtonElement>("[role=alert] button");
  assert.ok(retry);
  down = false;
  await settle(() => retry.click());
  assert.equal(links(host).length, 5);
  close();
});

void it("asks for nothing more when the first cases are all there is", async () => {
  answers = new Map();
  const only = item("teacher:1", "/turmas?professor=1&estado=ACTIVE");
  const { host, close } = await openGroup({
    key: "coverage",
    count: 1,
    hasMore: false,
    items: [only],
  });
  assert.equal(links(host).length, 1);
  assert.deepEqual(asked, []);
  close();
});
