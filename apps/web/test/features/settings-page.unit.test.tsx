import assert from "node:assert/strict";
import { after, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { JSDOM } from "jsdom";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactElement } from "react";

import type { StaffIdentity } from "@lazuli/auth/server";

// Install the document before Base UI and React DOM choose their browser effects.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
const { window } = dom;
Object.assign(window, {
  PointerEvent: window.MouseEvent,
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
});
Object.assign(globalThis, {
  window,
  self: window,
  location: window.location,
  document: window.document,
  localStorage: window.localStorage,
  addEventListener: window.addEventListener.bind(window),
  removeEventListener: window.removeEventListener.bind(window),
  Node: window.Node,
  NodeFilter: window.NodeFilter,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  ShadowRoot: window.ShadowRoot,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle,
  matchMedia: window.matchMedia,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { PathnameContext, SearchParamsContext } =
  await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");
const { LocaleProvider } = await import("../../src/i18n/locale.js");
const { TopBar } = await import("../../src/components/app-shell/app-shell.js");
const { SettingsHome } = await import("../../src/features/settings/settings-home.js");
const { settingsSectionsFor } = await import("../../src/features/settings/sections.js");

const router = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  push: () => {},
  replace: () => {},
  prefetch: () => {},
};

const MONTH = { estimatedCostUsd: 12.5, limitUsd: 75 };

function queries(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, gcTime: Infinity } },
  });
  client.setQueryData(getQueryKey(trpc.finance.readSettings, undefined, "query"), null);
  client.setQueryData(getQueryKey(trpc.chat.ownVersion, undefined, "query"), {
    version: "CURRENT",
  });
  client.setQueryData(getQueryKey(trpc.chat.people, undefined, "query"), []);
  client.setQueryData(getQueryKey(trpc.chat.usageByPerson, undefined, "query"), [
    {
      staffUserId: "person-1",
      staffName: "Ângela Exemplo",
      questions: 1,
      inputTokens: 10,
      outputTokens: 20,
      estimatedCostUsd: 0.02,
    },
  ]);
  client.setQueryData(getQueryKey(trpc.chat.usageByPersonDay, { days: 30 }, "query"), []);
  client.setQueryData(getQueryKey(trpc.chat.readSettings, undefined, "query"), {
    shareTraffic: false,
    sharingAvailable: false,
    anthropicMonth: MONTH,
    anthropicWeek: MONTH,
    amounts: { week: MONTH, month: MONTH, people: 2, shareUsd: 37.5, ownMonthUsd: 0 },
    allowedRoles: ["SYSTEM_ADMIN"],
    allowedUserIds: [],
    monthlyPoolUsd: 100,
    overrideMonth: null,
    overridePoolUsd: null,
    updatedAt: null,
    updatedByName: null,
    catalog: ["gpt-6-luna"],
    offeredModelIds: ["gpt-6-luna"],
    defaultModelId: "gpt-6-luna",
    complimentaryLargerDailyTokens: 100,
    complimentarySmallerDailyTokens: 200,
  });
  return client;
}

async function render(
  element: ReactElement,
  {
    search = "",
    check,
  }: { search?: string; check: (host: HTMLElement, client: QueryClient) => Promise<void> | void },
): Promise<void> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = queries();
  try {
    await act(() =>
      Promise.resolve(
        root.render(
          <trpc.Provider client={createTRPCClient()} queryClient={client}>
            <QueryClientProvider client={client}>
              <AppRouterContext.Provider value={router}>
                <PathnameContext.Provider value="/ajustes">
                  <SearchParamsContext.Provider value={new URLSearchParams(search)}>
                    <NuqsTestingAdapter hasMemory searchParams={search}>
                      <LocaleProvider>{element}</LocaleProvider>
                    </NuqsTestingAdapter>
                  </SearchParamsContext.Provider>
                </PathnameContext.Provider>
              </AppRouterContext.Provider>
            </QueryClientProvider>
          </trpc.Provider>,
        ),
      ),
    );
    await check(host, client);
  } finally {
    await act(() => Promise.resolve(root.unmount()));
    host.remove();
    client.clear();
  }
}

/** A press and the two frames the page waits before it points at a field. */
async function press(element: Element | null | undefined): Promise<void> {
  assert.ok(element);
  await act(async () => {
    (element as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

async function type(input: Element | null, value: string): Promise<void> {
  assert.ok(input instanceof window.HTMLInputElement);
  await act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(
      input,
      value,
    );
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return Promise.resolve();
  });
}

function menuLink(host: Element, section: string): Element | null {
  return host.querySelector(`nav a[href="/ajustes?secao=${section}"]`);
}

function labelled(host: Element, { tag, text }: { tag: string; text: string }): Element | null {
  return [...host.querySelectorAll(tag)].find((node) => node.textContent?.trim() === text) ?? null;
}

function openSections(host: Element): (string | null)[] {
  return [...host.querySelectorAll("section[aria-label]")]
    .filter((section) => section.parentElement?.closest("section") === null)
    .filter((section) => !(section as HTMLElement).hidden)
    .map((section) => section.getAttribute("aria-label"));
}

const identity = (role: StaffIdentity["role"]): StaffIdentity => ({
  id: "person-1",
  name: "Ângela Exemplo",
  email: "angela@example.test",
  role,
  isEnabled: true,
});

for (const role of ["SYSTEM_ADMIN", "SECRETARY", "TEACHER"] as const)
  void it(`leaves theme and language out of the top bar and offers Ajustes in the account menu to ${role}`, async () => {
    await render(<TopBar identity={identity(role)} />, {
      check: async (host) => {
        const bar = host.querySelector("[data-top-bar]");
        assert.ok(bar);
        assert.equal(bar.querySelector('[aria-label="Idioma"]'), null);
        assert.doesNotMatch(bar.textContent ?? "", /tema|English|\bEN\b/iu);
        assert.match(bar.textContent ?? "", /Ajustes.*Aparência e idioma/u);
        assert.equal(host.querySelector('a[href="/ajustes"]'), null);
        await press(bar.querySelector("[data-account-trigger]"));
        const menu = document.querySelector("[data-account-menu]");
        assert.ok(menu);
        assert.match(
          menu.textContent ?? "",
          /Ângela Exemplo.*angela@example\.test.*Ajustes.*Sair/u,
        );
        assert.ok(menu.querySelector('a[href="/ajustes"]'));
      },
    });
  });

void it("shows a teacher only appearance and language, even from a closed section's address", async () => {
  for (const search of ["", "?secao=localizacao", "?secao=financeiro", "?secao=lapis"])
    await render(<SettingsHome sections={settingsSectionsFor("TEACHER")} />, {
      search,
      check: (host) => {
        assert.deepEqual(openSections(host), ["Aparência e idioma"], search);
        assert.equal(host.querySelectorAll("nav a").length, 1);
        assert.doesNotMatch(host.textContent ?? "", /Localização|Financeiro|Lápis/u);
      },
    });
});

void it("applies and keeps the theme and the language as soon as they are pressed", async () => {
  document.documentElement.dataset.theme = "dark";
  await render(<SettingsHome sections={settingsSectionsFor("ADMIN")} />, {
    check: async (host) => {
      const dark = labelled(host, { tag: "button", text: "Escuro" });
      const light = labelled(host, { tag: "button", text: "Claro" });
      assert.equal(dark?.getAttribute("aria-pressed"), "true");
      await press(light);
      assert.equal(document.documentElement.dataset.theme, "light");
      assert.equal(light?.getAttribute("aria-pressed"), "true");
      assert.equal(localStorage.getItem("lazuli-theme"), "light");
      await press(labelled(host, { tag: "button", text: "English" }));
      assert.equal(localStorage.getItem("lazuli-locale"), "en");
      await press(labelled(host, { tag: "button", text: "Português" }));
      assert.equal(localStorage.getItem("lazuli-locale"), "pt-BR");
    },
  });
});

void it("opens the former finance address and keeps what was typed while another section is open", async () => {
  await render(<SettingsHome sections={settingsSectionsFor("SYSTEM_ADMIN")} />, {
    search: "?secao=financeiro",
    check: async (host) => {
      assert.deepEqual(openSections(host), ["Financeiro"]);
      assert.equal(menuLink(host, "financeiro")?.getAttribute("aria-current"), "page");
      await press(labelled(host, { tag: "button", text: "Configurar" }));
      assert.equal(document.activeElement?.getAttribute("name"), "tuitionCeilingCents");
      await type(host.querySelector('input[name="tuitionCeilingCents"]'), "250,00");
      await press(menuLink(host, "aparencia"));
      assert.deepEqual(openSections(host), ["Aparência e idioma"]);
      await press(menuLink(host, "financeiro"));
      assert.deepEqual(openSections(host), ["Financeiro"]);
      const input = host.querySelector<HTMLInputElement>('input[name="tuitionCeilingCents"]');
      assert.equal(input?.value, "250,00");
    },
  });
});

void it("edits finance in the same lines, keeps the floor as a result and discards what was typed", async () => {
  await render(<SettingsHome sections={settingsSectionsFor("SYSTEM_ADMIN")} />, {
    search: "?secao=financeiro",
    check: async (host) => {
      const names = (selector: string): string[] =>
        [...host.querySelectorAll(selector)].map((node) => node.textContent?.trim() ?? "");
      const groups = ["Mensalidade", "Atrasos e desistência", "Livros", "Cartão"];
      assert.deepEqual(names("h3"), groups);
      const reading = names("dt");
      await press(labelled(host, { tag: "button", text: "Configurar" }));
      assert.deepEqual(names("h3"), groups);
      assert.deepEqual(
        names("form label").map((name) => name.replace(/ \((?:R\$|%)\)$/u, "")),
        reading,
      );
      const floor = host.querySelector("output");
      assert.equal(floor?.textContent, "—");
      assert.ok(labelled(host, { tag: "button", text: "Cancelar" }));

      await type(host.querySelector('input[name="tuitionCeilingCents"]'), "300");
      await type(host.querySelector('input[name="maximumDiscountPct"]'), "10");
      assert.equal(floor?.textContent, "R$270");
      await type(host.querySelector('input[name="maximumDiscountPct"]'), "101");
      await press(labelled(host, { tag: "button", text: "Salvar" }));
      const invalid = host.querySelector('input[name="maximumDiscountPct"]');
      assert.equal(invalid?.getAttribute("aria-invalid"), "true");
      assert.equal(document.activeElement, invalid);
      assert.match(
        document.querySelector(`[id="${invalid?.getAttribute("aria-describedby")}"]`)
          ?.textContent ?? "",
        /entre 0 e 100/u,
      );

      // One wrong fee is marked alone, under the group's message.
      for (const [name, value] of [
        ["maximumDiscountPct", "10"],
        ["cancellationFeePct", "10"],
        ["materialCardFeeRates.3", "150"],
      ])
        await type(host.querySelector(`input[name="${name}"]`), value ?? "");
      await press(labelled(host, { tag: "button", text: "Salvar" }));
      assert.deepEqual(
        [...host.querySelectorAll('[aria-invalid="true"]')].map((node) =>
          node.getAttribute("name"),
        ),
        ["materialCardFeeRates.3"],
      );
      assert.match(host.textContent ?? "", /Confira as taxas por quantidade de parcelas/u);
      await press(labelled(host, { tag: "button", text: "Descartar" }));
      assert.equal(host.querySelector('section[aria-label="Financeiro"] input'), null);
    },
  });
});

void it("shows one Lápis part at a time, one draft for them all, and one table in Consumo", async () => {
  await render(<SettingsHome sections={settingsSectionsFor("SYSTEM_ADMIN")} />, {
    search: "?secao=lapis",
    check: async (host) => {
      const tab = (text: string): Element | null => labelled(host, { tag: '[role="tab"]', text });
      const openPanels = (): number =>
        [...host.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter(
          (panel) => !panel.hidden,
        ).length;
      assert.deepEqual(
        [...host.querySelectorAll('[role="tab"]')].map((node) => node.textContent),
        ["Acesso", "Orçamento e saldo", "Consumo", "Modelos e provedor"],
      );
      assert.equal(openPanels(), 1);
      assert.equal(host.querySelectorAll("table").length, 0);
      const save = labelled(host, { tag: "button", text: "Salvar configuração" });
      assert.ok(save?.hasAttribute("disabled") || save?.getAttribute("aria-disabled") === "true");

      await press(tab("Orçamento e saldo"));
      const pool = host.querySelector('[data-part="orcamento"] input[type="number"]');
      await type(pool, "0");
      assert.match(host.textContent ?? "", /Há mudanças que ainda não foram salvas/u);

      // The invalid value is in a closed part: saving opens it instead of failing in silence.
      await press(tab("Consumo"));
      assert.equal(openPanels(), 1);
      assert.equal(host.querySelectorAll("table").length, 1);
      await press(labelled(host, { tag: "button", text: "Salvar configuração" }));
      assert.equal(tab("Orçamento e saldo")?.getAttribute("aria-selected"), "true");
      assert.equal((pool as HTMLInputElement).value, "0");

      await press(labelled(host, { tag: "button", text: "Descartar" }));
      assert.equal((pool as HTMLInputElement).value, "100");
      assert.doesNotMatch(host.textContent ?? "", /ainda não foram salvas/u);
    },
  });
});

const settingsKey = getQueryKey(trpc.chat.readSettings, undefined, "query");

/** Another administrator's save, as a reconnection would read it. */
async function readNewer(client: QueryClient, monthlyPoolUsd: number): Promise<void> {
  await act(async () => {
    client.setQueryData(settingsKey, (old: object | undefined) => ({
      ...old,
      monthlyPoolUsd,
      updatedAt: new Date(monthlyPoolUsd),
    }));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

const poolField = (host: Element): HTMLInputElement | null =>
  host.querySelector('[data-part="orcamento"] input[type="number"]');

void it("keeps what was typed in Lápis when another administrator's version is read", async () => {
  await render(<SettingsHome sections={settingsSectionsFor("SYSTEM_ADMIN")} />, {
    search: "?secao=lapis&parte=orcamento",
    check: async (host, client) => {
      // Nothing typed: the newer version simply appears.
      await readNewer(client, 110);
      assert.equal(poolField(host)?.value, "110");
      await type(poolField(host), "150");
      await readNewer(client, 120);
      assert.equal(poolField(host)?.value, "150");
      assert.ok(host.querySelector('[role="alert"]'));
      // Giving up the draft opens the newer version, not the one it started from.
      await press(labelled(host, { tag: "button", text: "Descartar" }));
      assert.equal(poolField(host)?.value, "120");
      assert.equal(host.querySelector('[role="alert"]'), null);
    },
  });
});

void it("closes the Lápis fields while saving and sends the version the draft started from", async () => {
  const original = globalThis.fetch;
  const sent: string[] = [];
  let answer: ((response: Response) => void) | undefined;
  globalThis.fetch = (_input, init) => {
    sent.push(typeof init?.body === "string" ? init.body : "");
    return new Promise((resolve) => {
      answer = resolve;
    });
  };
  try {
    await render(<SettingsHome sections={settingsSectionsFor("SYSTEM_ADMIN")} />, {
      search: "?secao=lapis&parte=orcamento",
      check: async (host, client) => {
        await readNewer(client, 110);
        await type(poolField(host), "150");
        await readNewer(client, 120);
        await press(labelled(host, { tag: "button", text: "Salvar configuração" }));
        assert.equal(sent.length, 1);
        assert.match(sent[0] ?? "", /"monthlyPoolUsd":150/u);
        assert.ok(sent[0]?.includes(new Date(110).toISOString()));
        assert.equal(poolField(host)?.matches(":disabled"), true);
        await type(poolField(host), "999");
        assert.equal(poolField(host)?.value, "150");
        // A failed save gives the fields back with the draft in them.
        await act(async () => {
          answer?.(Response.json({}, { status: 500 }));
          await new Promise((resolve) => setTimeout(resolve, 60));
        });
        assert.equal(poolField(host)?.matches(":disabled"), false);
        assert.equal(poolField(host)?.value, "150");
      },
    });
  } finally {
    globalThis.fetch = original;
  }
});
