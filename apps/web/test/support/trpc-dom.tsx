import { JSDOM } from "jsdom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactElement } from "react";
import superjson from "superjson";

// Installed before React DOM is loaded, which is why it is imported on demand below.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true, url: "http://lazuli.test/" });
const { window } = dom;
class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(globalThis, {
  window,
  self: window,
  document: window.document,
  location: window.location,
  sessionStorage: window.sessionStorage,
  localStorage: window.localStorage,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLDetailsElement: window.HTMLDetailsElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  MutationObserver: window.MutationObserver,
  ResizeObserver: NoResizeObserver,
  // jsdom has no CSS namespace; ids in the app need no escaping.
  CSS: { escape: String },
  addEventListener: window.addEventListener.bind(window),
  removeEventListener: window.removeEventListener.bind(window),
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
window.Element.prototype.scrollIntoView = () => {};
window.Element.prototype.scrollTo = () => {};
window.Element.prototype.checkVisibility = () => true;
window.Element.prototype.getAnimations = () => [];
// jsdom has none; Base UI's checkbox forwards its clicks as one.
if (!("PointerEvent" in window)) Object.assign(window, { PointerEvent: window.MouseEvent });

/** What a fake answer carries; the app reads it through its own types. */
export type Wire = object | null;
type Reply =
  | { data: Wire }
  | { refused: string; code?: "BAD_REQUEST" | "CONFLICT" | "UNAUTHORIZED" };
export type Answer = (path: string, input: Wire) => Reply;

function reply(answer: Reply, path: string): object {
  if ("data" in answer) return { result: { data: superjson.serialize(answer.data) } };
  const code = answer.code ?? "BAD_REQUEST";
  const statuses = { BAD_REQUEST: 400, CONFLICT: 409, UNAUTHORIZED: 401 };
  const data = { code, httpStatus: statuses[code], path };
  return { error: superjson.serialize({ message: answer.refused, code: -32_600, data }) };
}

/** The app's own client, with the server replaced at the network boundary. */
function answerCalls(answer: Answer): void {
  globalThis.fetch = async (target, init) => {
    const url = new URL(target instanceof Request ? target.url : target, window.location.href);
    const paths = url.pathname.split("/").at(-1)?.split(",") ?? [];
    const raw = typeof init?.body === "string" ? init.body : url.searchParams.get("input");
    // Slow operations travel alone: one input, and one answer outside a list.
    const alone = !url.searchParams.has("batch");
    type Sent = Parameters<typeof superjson.deserialize>[0];
    const sent = JSON.parse(raw ?? "{}") as Sent | Record<string, Sent>;
    const inputs = (alone ? { 0: sent } : sent) as Record<string, Sent>;
    const replies = paths.map((path, index) =>
      reply(answer(path, superjson.deserialize<Wire>(inputs[index]!)), path),
    );
    await Promise.resolve();
    return Response.json(alone ? replies[0] : replies);
  };
}

const TURNS = 10;
const TURN_MS = 3;
export async function settle(work: () => void = () => {}): Promise<void> {
  await act(async () => {
    work();
    // Many short waits: on a busy machine a single one ends before the work that was queued.
    for (let turn = 0; turn < TURNS; turn++)
      await new Promise((resolve) => globalThis.setTimeout(resolve, TURN_MS));
  });
}

export async function mount(element: ReactElement, answer: Answer): Promise<() => Promise<void>> {
  answerCalls(answer);
  const { createRoot } = await import("react-dom/client");
  const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");
  const host = document.createElement("div");
  document.body.append(host);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRoot(host);
  await settle(() => {
    root.render(
      <trpc.Provider client={createTRPCClient()} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>
      </trpc.Provider>,
    );
  });
  await settle();
  return async () => {
    await settle(() => root.unmount());
    queryClient.clear();
    host.remove();
  };
}

/** The first enabled control whose text or accessible name has these words. */
export function control(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>("button, a")].find(
    (item) =>
      !item.closest("[inert]") &&
      (item.textContent?.includes(name) || item.getAttribute("aria-label")?.includes(name)),
  );
  if (!found) throw new Error(`No control named ${name}`);
  return found;
}
export const press = (name: string): void => control(name).click();

export function type(selector: string, value: string): void {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!field) throw new Error(`No field ${selector}`);
  const owner =
    field instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement
      : window.HTMLInputElement;
  Object.getOwnPropertyDescriptor(owner.prototype, "value")?.set?.call(field, value);
  field.dispatchEvent(new window.Event("input", { bubbles: true }));
}

/** What a field that loses the focus tells. */
export function blur(field: Element): void {
  field.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
}

export async function waitFor(what: string, ready: () => boolean): Promise<void> {
  let cause: Error | undefined;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      if (ready()) return;
    } catch (error) {
      // What it looks for may not be on the page yet.
      cause = error instanceof Error ? error : undefined;
    }
    await settle();
  }
  throw new Error(`Never happened: ${what}`, { cause });
}
