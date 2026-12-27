import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import type { ManualCharges } from "@lazuli/validators";
import {
  giveBack,
  now,
  owed,
  receive,
  scenario,
  type Scene,
} from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const RUNS = Number(process.env["SEEDS"] ?? 25);
const STEPS = 7;
const TODAY = "2026-01-30";
const LATER = "2026-03-31";
type Terms = { dueDate: string; cents: number };
type Payment = { id: string; date: string; cents: number; charges?: ManualCharges };
type Step = "pay" | "settle" | "waive" | "reverse" | "move" | "undo";
type Balance = Awaited<ReturnType<typeof owed>>;

/** Park and Miller's generator: the same seed always replays the same story. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}
const day = (offset: number): string =>
  new Date(Date.UTC(2025, 11, 1 + offset)).toISOString().slice(0, 10);

const balances = async (scene: Scene, id: string): Promise<Balance[]> => [
  await owed(scene, { id, on: TODAY }),
  await owed(scene, { id, on: LATER }),
];
const start = (terms: Terms): Parameters<typeof scenario>[0] => ({
  lines: [[terms.dueDate, terms.cents]],
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"],
});

type Asked = { id: string; date: string; cents?: number; charges?: ManualCharges };
async function fits(scene: Scene, { id, date, cents, charges }: Asked): Promise<boolean> {
  const typed = {
    ...(cents !== undefined && { amountCents: cents }),
    ...(charges && { charges }),
  };
  const [quoted] = await scene.service.previewPayments(
    { date, items: [{ installmentId: id, ...typed }] },
    now,
  );
  const quote = quoted?.line?.quote;
  return quote !== undefined && quote.receivedCents > 0 && quote.remainingCents >= 0;
}

const SETTLED: Balance = { principal: 0, charges: 0 };

/**
 * The same facts by the calendar, entered into an installment that always had its last terms.
 * Money beyond what those terms ask is never credit: the installment is just settled.
 */
async function byCalendar(scene: Scene, payments: Payment[]): Promise<Balance[]> {
  const id = scene.ids[0]!;
  for (const payment of payments.toSorted((left, right) => left.date.localeCompare(right.date))) {
    const input = { ...payment, id };
    if (!(await fits(scene, input))) return [SETTLED, SETTLED];
    await receive(scene, input);
  }
  return balances(scene, id);
}

/** Everything that still stands: the terms, and the payments nobody reversed. */
class Story {
  readonly log: string[] = [];
  payments: Payment[] = [];
  terms: Terms;
  /** Its terms changed while nothing was owed: it stays settled whatever they are now. */
  keptSettled = false;
  readonly #moves: { id: string; before: Terms }[] = [];
  readonly #scene: Scene;
  readonly #below: (limit: number) => number;

  constructor(scene: Scene, input: { terms: Terms; below: (limit: number) => number }) {
    this.#scene = scene;
    this.terms = input.terms;
    this.#below = input.below;
  }

  async step(kind: Step): Promise<void> {
    await this[kind]();
  }

  async pay(): Promise<void> {
    await this.#receive("pay", { cents: 1_000 + this.#below(5_000) });
  }

  /**
   * The whole balance of a day, whatever it is. Never before another receipt: one recorded on time
   * and late only after a move has no interest posted yet, so settling before it leaves cents out.
   */
  async settle(): Promise<void> {
    await this.#receive("settle", {});
  }

  /**
   * Forgives every charge open on the day. Typing no interest is left out: it waives what is new
   * since the last receipt, which depends on the terms staff saw when they typed it.
   */
  async waive(): Promise<void> {
    const cents = 1_000 + this.#below(5_000);
    await this.#receive("waive", { cents, charges: { forgiveCharges: true } });
  }

  async #receive(
    kind: "pay" | "settle" | "waive",
    asked: { cents?: number; charges?: ManualCharges },
  ): Promise<void> {
    const input = { id: this.#scene.ids[0]!, date: day(this.#below(61)), ...asked };
    if (kind === "settle" && this.payments.some((row) => row.date > input.date)) return;
    // The form only offers to waive charges after the due date.
    if (asked.charges && input.date <= this.terms.dueDate) return;
    // Money that would be left over is refused, as staff would be told.
    if (!(await fits(this.#scene, input))) return;
    const { id, amountCents: cents } = await receive(this.#scene, input);
    const { date, charges } = input;
    this.payments.push({ id, date, cents, ...(charges && { charges }) });
    this.log.push(`${kind} ${cents} on ${date} ${JSON.stringify(charges ?? {})}`);
  }

  async #isSettled(): Promise<boolean> {
    const { principal, charges } = await owed(this.#scene, { id: this.#scene.ids[0]!, on: TODAY });
    return principal + charges === 0;
  }

  async reverse(): Promise<void> {
    if (this.payments.length === 0) return;
    const [payment] = this.payments.splice(this.#below(this.payments.length), 1);
    await giveBack(this.#scene, { id: payment!.id, amountCents: payment!.cents });
    this.keptSettled = false;
    this.log.push(`reverse ${payment!.cents} of ${payment!.date}`);
  }

  async move(): Promise<void> {
    const dueDate = day(this.#below(120));
    // With money received only the date may change.
    const cents = this.payments.length === 0 ? 45_000 + this.#below(10_000) : this.terms.cents;
    if (dueDate === this.terms.dueDate) return;
    const settled = await this.#isSettled();
    const id = await this.#scene.edit({
      type: "MOVE",
      installmentId: this.#scene.ids[0]!,
      dueDate,
      ...(cents !== this.terms.cents && { amountCents: cents }),
    });
    this.#moves.push({ id, before: this.terms });
    this.terms = { dueDate, cents };
    this.keptSettled = settled;
    this.log.push(`move to ${dueDate} at ${cents}`);
  }

  async undo(): Promise<void> {
    const last = this.#moves.at(-1);
    if (!last) return;
    const history = await this.#scene.service.contractRestructureHistory(this.#scene.contractId);
    // A payment made or reversed since then blocks it, as staff would be told.
    if (history.find((row) => row.id === last.id)!.undoBlockedBy !== null) return;
    this.keptSettled = await this.#isSettled();
    await this.#scene.undo(last.id);
    this.#moves.pop();
    this.terms = last.before;
    this.log.push(`undo to ${last.before.dueDate} at ${last.before.cents}`);
  }
}

const KINDS: Step[] = ["pay", "pay", "settle", "waive", "reverse", "move", "move", "undo"];

void test("any mix of payments, waivers, settlements, reversals, moves and undos owes what the same facts in order owe", async () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= RUNS; seed += 1) {
    const below = random(seed * 7_919);
    const first = { dueDate: day(below(60)), cents: 50_000 };
    const told: { story: Story; actual: Balance[] }[] = [];
    await scenario(start(first), async (scene) => {
      const story = new Story(scene, { terms: first, below });
      for (let step = 0; step < STEPS; step += 1) await story.step(KINDS[below(KINDS.length)]!);
      told.push({ story, actual: await balances(scene, scene.ids[0]!) });
    });
    const { story, actual } = told[0]!;
    await scenario(start(story.terms), async (scene) => {
      const expected = story.keptSettled
        ? [SETTLED, SETTLED]
        : await byCalendar(scene, story.payments);
      assert.deepEqual(actual, expected, `seed ${seed}: ${story.log.join("; ")}`);
    });
    for (const line of story.log) seen.add(line.split(" ")[0]!);
  }
  assert.deepEqual([...seen].toSorted(), ["move", "pay", "reverse", "settle", "undo", "waive"]);
});
