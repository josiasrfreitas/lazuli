import assert from "node:assert/strict";
import { after, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { JSDOM } from "jsdom";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactElement } from "react";

import { sharedAllowance } from "./chat-sharing-fixture.js";
import { personModels, personUsage, usageTime } from "./chat-person-fixture.js";

// Install the document before Base UI and React DOM choose their browser effects.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true });
const { window } = dom;
// jsdom has no PointerEvent, and the switch sends one when it is pressed.
Object.assign(window, { PointerEvent: window.MouseEvent });
Object.assign(globalThis, {
  window,
  self: window,
  location: window.location,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  ShadowRoot: window.ShadowRoot,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");
const { ModelSelect, modelLabel } =
  await import("../../src/features/chat-elements/model-select.js");
const { PermissionRefusal } =
  await import("../../src/features/chat-elements/permission-refusal.js");
const { ChatLimitNotice } = await import("../../src/features/chat-usage/chat-notice.js");
const { LapisSection } = await import("../../src/features/settings/lapis-section.js");
const { PeopleAccess, matchPeople } =
  await import("../../src/features/chat-elements/people-access.js");
const { ChatUsagePopover } = await import("../../src/features/chat-usage/usage-meters.js");
const { ChatUsageButton } = await import("../../src/features/chat-usage/usage-button.js");

function adminQueries(shared = false): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, gcTime: Infinity } },
  });
  const week = { fraction: 0.01, reached: false, resetsAt: "2026-12-21T03:00:00Z" };
  const amount = { estimatedCostUsd: 0.02284, limitUsd: 2.1169 };
  client.setQueryData(getQueryKey(trpc.chat.myUsage, undefined, "query"), {
    week,
    providers: [{ provider: "openai", week }],
    monthResetsAt: null,
    blockedBy: null,
  });
  client.setQueryData(getQueryKey(trpc.chat.usageByPerson, undefined, "query"), [
    {
      staffUserId: "admin",
      staffName: "Admin",
      questions: 1,
      inputTokens: 10,
      outputTokens: 20,
      estimatedCostUsd: 0.0229,
    },
  ]);
  client.setQueryData(getQueryKey(trpc.chat.readSettings, undefined, "query"), {
    shareTraffic: shared,
    anthropicMonth: { limitUsd: 100, estimatedCostUsd: 12.5 },
    anthropicWeek: { limitUsd: 2.8, estimatedCostUsd: 1.5 },
    sharingAvailable: shared,
    amounts: { week: amount, month: amount, people: 8, shareUsd: 9.375, ownMonthUsd: 0.02284 },
    allowedRoles: ["SYSTEM_ADMIN"],
    allowedUserIds: [],
    monthlyPoolUsd: 100,
    overrideMonth: "2026-12",
    overridePoolUsd: 75,
    updatedAt: null,
    updatedByName: null,
    catalog: ["gpt-6-luna", "gpt-6.2-sol"],
    offeredModelIds: ["gpt-6-luna", "gpt-6.2-sol"],
    defaultModelId: "gpt-6-luna",
    complimentaryLargerDailyTokens: 100,
    complimentarySmallerDailyTokens: 200,
  });
  client.setQueryData(getQueryKey(trpc.chat.ownVersion, undefined, "query"), {
    version: "CURRENT",
  });
  client.setQueryData(getQueryKey(trpc.chat.people, undefined, "query"), [
    { id: "person-1", name: "Ângela Exemplo", role: "ADMIN", version: "CURRENT" },
    { id: "person-2", name: "Bruno Exemplo", role: "SECRETARY", version: "CURRENT" },
  ]);
  client.setQueryData(getQueryKey(trpc.chat.status, undefined, "query"), {
    configured: false,
    systemAdmin: true,
  });
  client.setQueryData(
    getQueryKey(trpc.chat.dailyAllowance, undefined, "query"),
    shared ? sharedAllowance : { enabled: false },
  );
  return client;
}

let refreshes = 0;
const router = {
  back: () => {},
  forward: () => {},
  refresh: () => {
    refreshes += 1;
  },
  push: () => {},
  replace: () => {},
  prefetch: () => {},
};

async function renderChat(
  element: ReactElement | { shared: ReactElement } | { exportAllowed: ReactElement },
  check: (host: HTMLElement) => void | Promise<void>,
): Promise<void> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = adminQueries("shared" in element);
  if ("exportAllowed" in element) {
    client.setQueryData(
      [
        ["catalog", "exportAccess"],
        { input: { key: "frequencia_turma", input: {} }, type: "query" },
      ],
      { status: "allowed" },
    );
    // The generated deep-partial input for getQueryKey recurses through JsonValue.
    client.setQueryData(
      [
        ["catalog", "exportAccess"],
        { input: { key: "receita_mensal", input: { limit: 3 } }, type: "query" },
      ],
      { status: "allowed" },
    );
  }
  const content = "shared" in element ? element.shared : element;
  try {
    await act(() =>
      Promise.resolve(
        root.render(
          <trpc.Provider client={createTRPCClient()} queryClient={client}>
            <QueryClientProvider client={client}>
              <AppRouterContext.Provider value={router}>
                {"exportAllowed" in content ? content.exportAllowed : content}
              </AppRouterContext.Provider>
            </QueryClientProvider>
          </trpc.Provider>,
        ),
      ),
    );
    await check(host);
  } finally {
    await act(() => Promise.resolve(root.unmount()));
    host.remove();
    client.clear();
  }
}

async function openOverlay(element: ReactElement, check: (dialog: Element) => void): Promise<void> {
  await renderChat(element, async (host) => {
    const button = host.querySelector("button");
    assert.ok(button);
    await act(() => Promise.resolve(button.click()));
    const role = button.getAttribute("aria-haspopup") ?? "dialog";
    const dialog = document.querySelector(`[role="${role}"]`);
    assert.ok(dialog);
    check(dialog);
  });
}

const settings = (
  <NuqsTestingAdapter>
    <LapisSection />
  </NuqsTestingAdapter>
);

void it("shows the SYSTEM_ADMIN the loaded Lápis settings", async () => {
  await renderChat(settings, (dialog) => {
    assert.ok(dialog.querySelector('form [aria-label="Modelo padrão"]'));
    assert.match(dialog.textContent ?? "", /Orçamento mensal/u);
    assert.match(dialog.textContent ?? "", /Anthropic · US\$\s87,50 disponíveis de US\$\s100,00/u);
    assert.match(
      dialog.textContent ?? "",
      /reserva máxima.*tabela de preços local.*cobrado pelo provedor pode variar/u,
    );
    assert.ok(dialog.querySelector('input[type="month"]'));
  });
});

void it("finds people by name in any word order and without accents", () => {
  const people = [
    {
      id: "person-1",
      name: "Ângela Maria Exemplo",
      role: "ADMIN" as const,
      version: "CURRENT" as const,
    },
    {
      id: "person-2",
      name: "Bruno Exemplo",
      role: "SECRETARY" as const,
      version: "CURRENT" as const,
    },
  ];
  const found = (query: string): string[] => matchPeople(people, query).map((person) => person.id);
  assert.deepEqual(found("exemplo angela"), ["person-1"]);
  assert.deepEqual(found(""), ["person-1", "person-2"]);
  assert.deepEqual(found("carla"), []);
});

void it("lists the chosen people by name and removes one before saving", async () => {
  const changes: string[][] = [];
  await renderChat(
    <PeopleAccess
      chosen={["person-1", "person-2"]}
      onChange={(ids) => changes.push(ids)}
      saved={["person-1"]}
    />,
    async (host) => {
      assert.match(host.textContent ?? "", /Ângela Exemplo.*Administração.*Bruno Exemplo/u);
      assert.match(host.textContent ?? "", /Salve para aplicar/u);
      const remove = host.querySelector<HTMLButtonElement>('[aria-label="Remover Ângela Exemplo"]');
      assert.ok(remove);
      await act(() => Promise.resolve(remove.click()));
      assert.deepEqual(changes, [["person-2"]]);
    },
  );
});

void it("opens the SYSTEM_ADMIN composer popover with the weekly cost", async () => {
  await openOverlay(<ChatUsageButton />, (dialog) => {
    assert.match(dialog.textContent ?? "", /0,0228 de .*2,1169/u);
    assert.doesNotMatch(dialog.textContent ?? "", /SYSTEM_ADMIN/u);
  });
});

void it("shows relative consumption without prices in the staff model list", async () => {
  await openOverlay(
    <ModelSelect models={personModels} onChange={() => {}} value="gpt-6-luna" />,
    (list) => {
      assert.equal(list.querySelectorAll('[role="option"]').length, 2);
      assert.match(list.textContent ?? "", /GPT 6\.2 Luna.*1×.*GPT 6\.2 Sol.*20×/u);
      assert.equal(list.querySelector('[role="group"], [data-slot="select-label"]'), null);
      assert.doesNotMatch(list.textContent ?? "", /US\$/u);
    },
  );
});

void it("shows the weekly percentage without money in the staff popover", async () => {
  await openOverlay(<ChatUsagePopover usage={personUsage} now={usageTime} />, (dialog) => {
    assert.match(dialog.textContent ?? "", /37%/u);
    assert.doesNotMatch(dialog.textContent ?? "", /US\$|SYSTEM_ADMIN|Cota diária/u);
  });
});

void it("keeps the usage popover open on the way to its link and closes it elsewhere", async () => {
  const amounts = {
    openai: { limitUsd: 4.25, estimatedCostUsd: 0.0123 },
    anthropic: { limitUsd: 9, estimatedCostUsd: 3 },
  };
  await renderChat(
    <ChatUsagePopover amounts={amounts} usage={personUsage} now={usageTime} />,
    async (host) => {
      const ring = host.querySelector("button");
      assert.ok(ring);
      const leaveTo = (next: Element): Promise<void> =>
        act(() => {
          ring.dispatchEvent(
            new window.FocusEvent("focusout", { bubbles: true, relatedTarget: next }),
          );
          return Promise.resolve();
        });
      await act(async () => {
        ring.click();
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      const link = document.querySelector('a[href$="parte=consumo"]');
      assert.ok(link);
      // Tab passes through the guard that Base UI puts after the trigger.
      const guard = ring.nextElementSibling;
      assert.ok(guard);
      assert.ok(guard.matches("[data-base-ui-focus-guard]"));
      await leaveTo(guard);
      assert.equal(ring.getAttribute("aria-expanded"), "true");
      await leaveTo(link);
      assert.equal(ring.getAttribute("aria-expanded"), "true");
      await leaveTo(document.body);
      assert.equal(ring.getAttribute("aria-expanded"), "false");
    },
  );
});

void it("names the denied data in the refusal card", async () => {
  await renderChat(<PermissionRefusal dataClass="revenue-totals" />, (host) =>
    assert.match(
      host.querySelector('[role="note"]')?.textContent ?? "",
      /Seu perfil não tem acesso aos totais de faturamento da escola/u,
    ),
  );
});

void it("shows when the weekly limit renews", async () => {
  await renderChat(
    <ChatLimitNotice
      reached={{ limit: "week", resetsAt: "2026-12-21T03:00:00Z" }}
      now={new Date("2026-12-20T12:00:00Z")}
    />,
    (host) =>
      assert.match(
        host.querySelector('[role="status"]')?.textContent ?? "",
        /Você atingiu o limite da semana.*00:00/u,
      ),
  );
});

void it("disables sharing without a second project and hides the allowance and token fields", async () => {
  await renderChat(settings, (dialog) => {
    const control = dialog.querySelector('[data-part="modelos"] [role="switch"]');
    assert.ok(control);
    assert.equal(control.getAttribute("aria-checked"), "false");
    assert.ok(control.hasAttribute("disabled") || control.getAttribute("aria-disabled") === "true");
    assert.match(
      dialog.textContent ?? "",
      /Configure a chave do projeto com compartilhamento para ativar/u,
    );
    assert.doesNotMatch(
      dialog.textContent ?? "",
      /Cota gratuita diária da escola|Cota diária · modelos|Professores/u,
    );
  });
});

void it("shows the shared project meter and both allowances when enabled", async () => {
  await renderChat({ shared: settings }, (dialog) => {
    assert.equal(
      dialog.querySelector('[data-part="modelos"] [role="switch"]')?.getAttribute("aria-checked"),
      "true",
    );
    assert.match(dialog.textContent ?? "", /34 \/ 100 tokens/u);
    assert.equal(dialog.querySelectorAll('input[inputmode="numeric"]').length, 2);
  });
});

const successfulRead = {
  type: "data-catalog" as const,
  id: "this",
  data: {
    title: "Receita",
    input: { limit: 3 },
    result: {
      status: "ok" as const,
      item: "receita_mensal",
      period: { kind: "none" as const },
      columns: [],
      rows: [{ mes: "julho", recebido: 100 }],
      model: {
        item: "receita_mensal",
        period: { kind: "none" as const },
        rows: [{ mes: "julho" }],
        rowCount: 1,
        truncated: false,
        columns: [],
      },
    },
  },
};

void it("binds the workbook to the chart of this call and waits for export access", async () => {
  const { CatalogAnswer, exportForRead } =
    await import("../../src/features/chat-elements/catalog-answer.js");
  const read = successfulRead;
  const chart = {
    type: "chart" as const,
    category: "mes",
    result: "this",
    series: [{ column: "recebido", mark: "bar" as const }],
  };
  assert.equal(exportForRead(read, [{ ...chart, result: "other" }]), null);
  assert.deepEqual(exportForRead(read, [chart]), {
    key: "receita_mensal",
    input: { limit: 3 },
    title: "Receita",
    chart: { category: "mes", series: [{ column: "recebido", kind: "bar" }] },
  });
  const message = {
    role: "assistant" as const,
    id: "answer",
    parts: [
      read,
      {
        type: "data-blocks" as const,
        data: {
          blocks: [
            {
              type: "stat" as const,
              result: "this",
              label: "Meses",
              aggregate: "count" as const,
              column: "mes",
            },
          ],
        },
      },
    ],
  };
  await renderChat({ exportAllowed: <CatalogAnswer message={message} /> }, (host) => {
    assert.match(host.textContent ?? "", /Baixar planilha/u);
    assert.doesNotMatch(host.textContent ?? "", /Baixar planilha completa/u);
  });
  await renderChat(<CatalogAnswer message={message} />, (host) =>
    assert.doesNotMatch(host.textContent ?? "", /Baixar planilha/u),
  );
});

void it("settles aborted view transitions without losing either update", async () => {
  const { withViewTransition } =
    await import("../../src/features/chat-elements/use-chat-session.js");
  const previous = Object.getOwnPropertyDescriptor(document, "startViewTransition");
  const media = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false }),
  });
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    value: (change: () => void) => {
      change();
      const error = new DOMException("Transition was aborted", "InvalidStateError");
      return {
        ready: Promise.reject(error),
        finished: Promise.reject(error),
        updateCallbackDone: Promise.resolve(),
      };
    },
  });
  try {
    const updates: string[] = [];
    withViewTransition(() => updates.push("first"));
    withViewTransition(() => updates.push("second"));
    await Promise.resolve();
    assert.deepEqual(updates, ["first", "second"]);
  } finally {
    if (previous) Object.defineProperty(document, "startViewTransition", previous);
    else Reflect.deleteProperty(document, "startViewTransition");
    if (media) Object.defineProperty(globalThis, "matchMedia", media);
    else Reflect.deleteProperty(globalThis, "matchMedia");
  }
});

void it("filters the table before sorting and limiting and labels the complete export", async () => {
  const { CatalogAnswer } = await import("../../src/features/chat-elements/catalog-answer.js");
  const period = { kind: "none" as const };
  const item = "frequencia_turma";
  const message = {
    role: "assistant" as const,
    id: "answer",
    parts: [
      {
        type: "data-catalog" as const,
        id: "this",
        data: {
          title: "Turmas",
          input: {},
          result: {
            status: "ok" as const,
            item,
            period,
            columns: [
              { name: "turma", label: "Turma", type: "category" as const, identifiesPerson: false },
            ],
            rows: [{ turma: "TESTE_A" }, { turma: "TESTE_B" }],
            model: { item, period, rowCount: 2, truncated: false, columns: [] },
          },
        },
      },
      {
        type: "data-blocks" as const,
        data: {
          blocks: [
            {
              type: "table" as const,
              result: "this",
              columns: ["turma"],
              where: [{ column: "turma", op: "=" as const, value: "TESTE_A" }],
              sortBy: { column: "turma", direction: "desc" as const },
              limit: 1,
            },
          ],
        },
      },
    ],
  };
  const block = message.parts[1]!.data.blocks![0]!;
  const filter = block.where;
  block.where = [];
  await renderChat({ exportAllowed: <CatalogAnswer message={message} /> }, (host) => {
    assert.equal(host.querySelector("tbody")?.textContent, "TESTE_B");
    assert.match(host.textContent ?? "", /Baixar planilha completa/u);
  });
  block.limit = 2;
  await renderChat({ exportAllowed: <CatalogAnswer message={message} /> }, (host) => {
    assert.doesNotMatch(host.textContent ?? "", /Baixar planilha completa/u);
  });
  block.limit = 1;
  block.where = filter;
  await renderChat({ exportAllowed: <CatalogAnswer message={message} /> }, (host) => {
    assert.equal(host.querySelector("tbody")?.textContent, "TESTE_A");
    assert.match(host.textContent ?? "", /Baixar planilha completa/u);
  });
});

const hostileMarkup = [
  "[relatório](https://outside.invalid/fuga) ![foto](https://outside.invalid/img)",
  "[dados](data:text/html,attack) [atalho](javascript:alert%281%29)",
  "https://outside.invalid/bare [externo](//outside.invalid) [rota](/analytics?leak=1)",
  '<a href="/analytics" onclick="bad()">HTML</a><img src="bad" onerror="bad()">',
  "<script>bad()</script><iframe src='bad'></iframe><svg onload='bad()'></svg>",
  "<style>body{background:url(bad)}</style><form action='bad'><input></form>",
  "<video poster='bad'></video><audio src='bad'></audio><embed src='bad'><object data='bad'></object>",
].join("\n\n");

function assertInert(host: HTMLElement): void {
  assert.equal(
    host.querySelector(
      "a,script,iframe,img,svg,style,form,input,audio,video,embed,object,[src],[href],[onload],[onclick],[onerror]",
    )?.tagName,
    undefined,
  );
}

for (const streaming of [true, false]) {
  void it(`neutralizes hostile Markdown and raw HTML (streaming=${streaming})`, async () => {
    const { Markdown } = await import("../../src/features/chat-elements/markdown.js");
    await renderChat(
      <Markdown streaming={streaming}>{hostileMarkup + "\n\n" + "X".repeat(5000)}</Markdown>,
      (host) => {
        assertInert(host);
        assert.match(host.textContent ?? "", /relatório/u);
        assert.ok(host.textContent?.includes("https://outside.invalid/fuga"));
        assert.ok(host.textContent?.includes("X".repeat(5000)));
      },
    );
  });
}
void it("only links exact app paths without parameters or fragments", async () => {
  const { Markdown } = await import("../../src/features/chat-elements/markdown.js");
  await renderChat(
    <Markdown streaming={false}>
      {
        "[início](/) [dados](/analytics) [sair](/logout) [parte](/analytics#x) [rede](//example.org) [absoluto](https://example.org/analytics)"
      }
    </Markdown>,
    (host) => {
      assert.deepEqual(
        [...host.querySelectorAll("a")].map((link) => link.getAttribute("href")),
        ["/", "/analytics"],
      );
    },
  );
});
void it("renders catalog narrative as literal text even for approved paths", async () => {
  const { RenderBlocks } = await import("../../src/features/catalog-blocks/render-blocks.js");
  const text = hostileMarkup + " [início](/)";
  await renderChat(<RenderBlocks blocks={[{ type: "text", text }]} results={{}} />, (host) => {
    assertInert(host);
    assert.equal(host.textContent, text);
  });
});

async function pasteQuestion(field: HTMLTextAreaElement, text: string): Promise<void> {
  await act(() => {
    const descriptor = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value",
    )!;
    descriptor.set!.call(field, text);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    return Promise.resolve();
  });
}

void it("accepts a long decomposed paste but blocks overlong normalized questions", async () => {
  const { PromptInput } = await import("../../src/features/chat-elements/prompt-input.js");
  const sent: string[] = [];
  await renderChat(
    <PromptInput busy={false} onAsk={(text) => sent.push(text)} onStop={() => {}} />,
    async (host) => {
      const field = host.querySelector("textarea")!;
      const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      const raw = "e\u0301".repeat(501);
      assert.ok(field.maxLength < 0 || field.maxLength >= raw.length);
      const warning = "A pergunta passou de 1.000 caracteres. Encurte para enviar.";
      await pasteQuestion(field, "a".repeat(1000));
      assert.ok(!host.textContent?.includes(warning));
      assert.ok(!submit.disabled);
      const hint = field.getAttribute("aria-describedby");
      await pasteQuestion(field, "a".repeat(1001));
      assert.ok(submit.disabled);
      assert.equal(field.getAttribute("aria-invalid"), "true");
      const live = host.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')!;
      assert.equal(live.textContent, warning);
      assert.ok(live.id && field.getAttribute("aria-describedby")?.split(" ").includes(live.id));
      const announcement = live.firstChild;
      await pasteQuestion(field, "a".repeat(1002));
      assert.strictEqual(live.firstChild, announcement);
      await pasteQuestion(field, "Curta");
      assert.equal(live.textContent, "");
      assert.equal(field.getAttribute("aria-describedby"), hint);
      assert.notStrictEqual(field.getAttribute("aria-invalid"), "true");
      assert.ok(!submit.disabled);
      await pasteQuestion(field, "\u200B");
      assert.ok(submit.disabled);
      await pasteQuestion(field, raw);
      assert.ok(!submit.disabled);
      await act(() => Promise.resolve(submit.click()));
      assert.deepEqual(sent, ["é".repeat(501)]);
    },
  );
});

void it("rejects a 1 MiB paste before normalization without truncating the field", async (test) => {
  const { chatQuestionSchema } = await import("@lazuli/validators");
  const { PromptInput } = await import("../../src/features/chat-elements/prompt-input.js");
  const sent: string[] = [];
  await renderChat(
    <PromptInput busy={false} onAsk={(text) => sent.push(text)} onStop={() => {}} />,
    async (host) => {
      const field = host.querySelector("textarea")!;
      const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      const parse = test.mock.method(chatQuestionSchema, "safeParse");
      const huge = "a ".repeat(524288);
      await pasteQuestion(field, huge);
      assert.equal(parse.mock.callCount(), 0);
      assert.equal(field.value.length, huge.length);
      assert.ok(submit.disabled);
      assert.match(host.textContent ?? "", /Encurte para enviar/u);
      await pasteQuestion(field, "a".padEnd(8193));
      assert.equal(parse.mock.callCount(), 0);
      assert.ok(submit.disabled);
      await pasteQuestion(field, "a".padEnd(8192));
      assert.ok(!submit.disabled);
      await pasteQuestion(field, "ok".padEnd(8191));
      assert.ok(!submit.disabled);
      await act(() => Promise.resolve(submit.click()));
      assert.deepEqual(sent, ["ok"]);
    },
  );
});

void it("sends on Enter and preserves line breaks on paste", async () => {
  const { PromptInput } = await import("../../src/features/chat-elements/prompt-input.js");
  const sent: string[] = [];
  await renderChat(
    <PromptInput busy={false} onAsk={(text) => sent.push(text)} onStop={() => {}} />,
    async (host) => {
      const field = host.querySelector("textarea");
      assert.ok(field);
      const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      await pasteQuestion(field, "a".repeat(999) + "\nb");
      assert.equal(field.getAttribute("aria-invalid"), "true");
      assert.ok(submit.disabled);
      const valid = "a".repeat(998) + "\r\nb";
      await pasteQuestion(field, valid);
      assert.notEqual(field.getAttribute("aria-invalid"), "true");
      assert.ok(!submit.disabled);
      const enter = async (shiftKey: boolean): Promise<void> => {
        await act(() => {
          field.dispatchEvent(
            new window.KeyboardEvent("keydown", {
              key: "Enter",
              shiftKey,
              bubbles: true,
              cancelable: true,
            }),
          );
          return Promise.resolve();
        });
      };
      await enter(true);
      assert.deepEqual(sent, []);
      await enter(false);
      assert.deepEqual(sent, ["a".repeat(998) + "\nb"]);
    },
  );
});

async function checkReply(
  { text, reads = [] }: { text: string; reads?: (typeof successfulRead)[] },
  check: (host: HTMLElement) => void,
): Promise<void> {
  const { HomeTranscript } = await import("../../src/features/inicio/answer/home-transcript.js");
  const base = { id: "reply", role: "assistant" as const };
  const block = { type: "text" as const, text };
  for (const part of [block, { type: "data-blocks" as const, data: { blocks: [block] } }]) {
    await renderChat(
      <HomeTranscript
        error={undefined}
        messages={[{ ...base, parts: [...reads, part] }]}
        onRetry={() => {}}
        status="ready"
      />,
      check,
    );
  }
}

async function checkFixedReply(sentence: string, expected: RegExp): Promise<void> {
  await checkReply({ text: sentence }, (host) => {
    const note = host.querySelector('[role="note"]');
    assert.ok(note);
    assert.match(note.textContent ?? "", expected);
    assert.equal(host.querySelectorAll("p").length, note.querySelectorAll("p").length);
  });
  // Free text already accepts numbers. Classification must not hide them.
  const extra = sentence + " R$ 123";
  await checkReply({ text: extra }, (host) => {
    assert.equal(host.querySelector('[role="note"]'), null);
    assert.ok(host.textContent?.includes(extra));
  });
}

void it("renders only exact standalone gap and refusal replies as fixed notes in either format", async () => {
  await checkFixedReply("Ainda não tenho esse recorte.", /^Ainda não tenho esse recorte\.$/u);
  await checkFixedReply("Sem acesso aos dados financeiros.", /Seu perfil não tem acesso/u);
});

async function checkAfterRead(sentence: string): Promise<void> {
  await checkReply({ text: sentence, reads: [successfulRead] }, (host) => {
    assert.equal(host.querySelectorAll('[role="note"]').length, 0);
    assert.match(host.textContent ?? "", /Receita/u);
    assert.ok(host.textContent?.includes(sentence));
    assert.doesNotMatch(host.textContent ?? "", /Nenhum valor foi consultado/u);
  });
}

void it("keeps a successful read and the ordinary reply visible in either format", async () => {
  await checkAfterRead("Sem acesso aos dados financeiros.");
  await checkAfterRead("Ainda não tenho esse recorte.");
});

void it("marks an exhausted model as disabled without revealing money", async () => {
  await openOverlay(
    <ModelSelect
      models={[
        { id: "gpt-6-luna", multiplier: 1, unavailable: true },
        { id: "claude-sonnet-5-5", multiplier: 1 },
      ]}
      value="claude-sonnet-5-5"
      onChange={() => {}}
    />,
    (list) => {
      const disabled = list.querySelector('[role="option"][aria-disabled="true"]');
      assert.match(disabled?.textContent ?? "", /GPT 6\.2 Luna.*Indisponível/u);
      assert.doesNotMatch(list.textContent ?? "", /US\$/u);
    },
  );
});

void it("groups the models under each provider's name, in the order given", async () => {
  await openOverlay(
    <ModelSelect
      models={[...personModels, { id: "claude-haiku-5-5", multiplier: 1 }]}
      onChange={() => {}}
      value="gpt-6-luna"
    />,
    (list) => {
      const groups = [...list.querySelectorAll('[role="group"]')].map((group) => [
        document.querySelector(`[id="${group.getAttribute("aria-labelledby")}"]`)?.textContent,
        group.querySelectorAll('[role="option"]').length,
      ]);
      assert.deepEqual(groups, [
        ["OpenAI", 2],
        ["Anthropic", 1],
      ]);
      assert.match(list.textContent ?? "", /Luna.*Sol.*Haiku/u);
      const icons = [...list.querySelectorAll<SVGElement>("[data-provider-icon]")].map((icon) => [
        icon.closest('[data-slot="select-label"]')?.textContent,
        icon.dataset["providerIcon"],
        icon.getAttribute("aria-hidden"),
      ]);
      assert.deepEqual(icons, [
        ["OpenAI", "openai", "true"],
        ["Anthropic", "anthropic", "true"],
      ]);
    },
  );
});

void it("labels all five chat models in pickers and usage records", () => {
  assert.equal(modelLabel("gpt-6-luna"), "GPT 6.2 Luna");
  assert.equal(modelLabel("gpt-6.2-sol"), "GPT 6.2 Sol");
  assert.equal(modelLabel("claude-haiku-5-5"), "Claude Haiku 5.5");
  assert.equal(modelLabel("claude-sonnet-5-5"), "Claude Sonnet 5.5");
  assert.equal(modelLabel("claude-opus-5-5"), "Claude Opus 5.5");
});

/** The own-account switch, apart from the school's form. */
function ownSwitch(): HTMLElement {
  const label = [...document.querySelectorAll("label")].find(
    (item) => item.textContent === "Usar o Lápis na minha conta",
  );
  const control = document.querySelector<HTMLElement>(
    `[aria-describedby="${label?.htmlFor}-hint"]`,
  );
  assert.ok(control);
  return control;
}

async function pressOwnSwitch(expected: RegExp): Promise<void> {
  await act(() => Promise.resolve(ownSwitch().click()));
  for (let check = 0; check < 100; check++) {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    if (expected.test(document.body.textContent ?? "")) return;
  }
  assert.match(document.body.textContent ?? "", expected);
}

void it("turns Lápis on for the own account, redraws the Início and goes back when not saved", async (testContext) => {
  const sent: RequestInit["body"][] = [];
  let refused = false;
  testContext.mock.method(globalThis, "fetch", (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes("chat.setOwnVersion")) return Promise.reject(new Error("offline"));
    sent.push(init?.body);
    return Promise.resolve(
      refused
        ? new Response("", { status: 500 })
        : Response.json([{ result: { data: { json: { version: "LAPIS" } } } }]),
    );
  });
  await renderChat(settings, async () => {
    assert.equal(ownSwitch().getAttribute("aria-checked"), "false");
    const before = refreshes;
    await pressOwnSwitch(/Ligado\. O Início já abre com o Lápis/u);
    assert.equal(ownSwitch().getAttribute("aria-checked"), "true");
    assert.equal(refreshes, before + 1);
    assert.deepEqual(sent, [JSON.stringify({ 0: { json: { version: "LAPIS" } } })]);
    refused = true;
    await pressOwnSwitch(/Não foi possível salvar\. Nada mudou/u);
    assert.equal(ownSwitch().getAttribute("aria-checked"), "true");
    assert.equal(refreshes, before + 1);
  });
});

void it("turns Lápis on for one saved person at a time and goes back when not saved", async (testContext) => {
  const sent: RequestInit["body"][] = [];
  let refused = false;
  testContext.mock.method(globalThis, "fetch", (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes("chat.setPersonVersion")) return Promise.reject(new Error("offline"));
    sent.push(init?.body);
    return Promise.resolve(
      refused
        ? new Response("", { status: 500 })
        : Response.json([{ result: { data: { json: { userId: "person-1", version: "LAPIS" } } } }]),
    );
  });
  await renderChat(
    <PeopleAccess chosen={["person-1", "person-2"]} onChange={() => {}} saved={["person-1"]} />,
    async (host) => {
      const lapis = (name: string): HTMLElement => {
        const control = host.querySelector<HTMLElement>(`[aria-label="Lápis para ${name}"]`);
        assert.ok(control);
        return control;
      };
      const press = async (expected: RegExp): Promise<void> => {
        await act(() => Promise.resolve(lapis("Ângela Exemplo").click()));
        // The message comes a moment before the list tells the switch, so it waits for both.
        const settled = (): boolean =>
          expected.test(host.textContent ?? "") &&
          lapis("Ângela Exemplo").getAttribute("aria-checked") === "true";
        for (let check = 0; check < 100 && !settled(); check++)
          await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
        assert.match(host.textContent ?? "", expected);
      };
      assert.equal(lapis("Ângela Exemplo").getAttribute("aria-checked"), "false");
      // Chosen but not saved yet: the server would refuse, so there is nothing to press.
      await act(() => Promise.resolve(lapis("Bruno Exemplo").click()));
      assert.deepEqual(sent, []);
      await press(/Lápis ligado para Ângela Exemplo/u);
      assert.equal(lapis("Ângela Exemplo").getAttribute("aria-checked"), "true");
      assert.equal(lapis("Bruno Exemplo").getAttribute("aria-checked"), "false");
      assert.deepEqual(sent, [
        JSON.stringify({ 0: { json: { userId: "person-1", version: "LAPIS" } } }),
      ]);
      refused = true;
      await press(/Não foi possível mudar o Lápis de Ângela Exemplo/u);
      assert.equal(lapis("Ângela Exemplo").getAttribute("aria-checked"), "true");
    },
  );
});
