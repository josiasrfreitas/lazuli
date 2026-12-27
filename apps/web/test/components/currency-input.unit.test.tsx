import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { useState, type ReactElement } from "react";
import { mount, press, settle } from "../support/trpc-dom.js";

const { CurrencyInput } = await import("@lazuli/ui");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

function Amount({ initial }: { initial: number | null }): ReactElement {
  const [value, setValue] = useState(initial);
  return (
    <>
      <CurrencyInput name="amount" value={value} onValueChange={setValue} />
      <button type="button" onClick={() => setValue(23_000)}>
        quote
      </button>
    </>
  );
}
const field = (): HTMLInputElement => document.querySelector<HTMLInputElement>("input")!;
const shown = (): string => field().value.replaceAll(/\s/gu, " ");
const selection = (): (number | null)[] => [field().selectionStart, field().selectionEnd];
const fire = (event: Event): Promise<void> => settle(() => field().dispatchEvent(event));
const pointerDown = (): Event => new globalThis.window.MouseEvent("pointerdown", { bubbles: true });
const click = (): Event => new globalThis.window.MouseEvent("click", { bubbles: true });
async function keys(text: string): Promise<void> {
  for (const key of text)
    await fire(
      new globalThis.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
}

void it("replaces the amount on screen with the first digits typed", async () => {
  unmount = await mount(<Amount initial={22_500} />, () => ({ data: null }));
  await settle(() => field().focus());
  assert.deepEqual(selection(), [0, field().value.length]);
  await keys("23000");
  assert.equal(shown(), "R$ 230,00");
});

void it("still replaces an amount that arrives after the field took the focus", async () => {
  unmount = await mount(<Amount initial={null} />, () => ({ data: null }));
  await settle(() => field().focus());
  await settle(() => press("quote"));
  await keys("5");
  assert.equal(shown(), "R$ 0,05");
});

void it("selects on the click that brings the focus and leaves the next one to correct", async () => {
  unmount = await mount(<Amount initial={2250} />, () => ({ data: null }));
  await fire(pointerDown());
  await settle(() => field().focus());
  field().setSelectionRange(2, 2);
  await fire(click());
  assert.deepEqual(selection(), [0, field().value.length]);
  await fire(pointerDown());
  await fire(click());
  await keys("0");
  assert.equal(shown(), "R$ 225,00");
});
