import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import { giveBack, owed, receive, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const RUNS = 25;
const STEPS = 7;
const TODAY = "2026-01-30";
const LATER = "2026-03-31";
type Terms = { dueDate: string; cents: number };
type Payment = { id: string; date: string; cents: number };
type Step = "pay" | "reverse" | "move" | "undo";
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

/** Everything that still stands: the terms, and the payments nobody reversed. */
class Story {
  readonly log: string[] = [];
  payments: Payment[] = [];
  terms: Terms;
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
    const cents = 1_000 + this.#below(5_000);
    const date = day(this.#below(61));
    const { id } = await receive(this.#scene, { id: this.#scene.ids[0]!, date, cents });
    this.payments.push({ id, date, cents });
    this.log.push(`pay ${cents} on ${date}`);
  }

  async reverse(): Promise<void> {
    if (this.payments.length === 0) return;
    const [payment] = this.payments.splice(this.#below(this.payments.length), 1);
    await giveBack(this.#scene, { id: payment!.id, amountCents: payment!.cents });
    this.log.push(`reverse ${payment!.cents} of ${payment!.date}`);
  }

  async move(): Promise<void> {
    const dueDate = day(this.#below(120));
    // With money received only the date may change.
    const cents = this.payments.length === 0 ? 45_000 + this.#below(10_000) : this.terms.cents;
    if (dueDate === this.terms.dueDate) return;
    const id = await this.#scene.edit({
      type: "MOVE",
      installmentId: this.#scene.ids[0]!,
      dueDate,
      ...(cents !== this.terms.cents && { amountCents: cents }),
    });
    this.#moves.push({ id, before: this.terms });
    this.terms = { dueDate, cents };
    this.log.push(`move to ${dueDate} at ${cents}`);
  }

  async undo(): Promise<void> {
    const last = this.#moves.at(-1);
    if (!last) return;
    const history = await this.#scene.service.contractRestructureHistory(this.#scene.contractId);
    // A payment made or reversed since then blocks it, as staff would be told.
    if (history.find((row) => row.id === last.id)!.undoBlockedBy !== null) return;
    await this.#scene.undo(last.id);
    this.#moves.pop();
    this.terms = last.before;
    this.log.push(`undo to ${last.before.dueDate} at ${last.before.cents}`);
  }
}

const KINDS: Step[] = ["pay", "pay", "reverse", "move", "move", "undo"];

void test("any mix of payments, reversals, moves and undos owes what the same facts in order owe", async () => {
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
    // The same facts by the calendar, entered into an installment that always had its last terms.
    await scenario(start(story.terms), async (scene) => {
      const id = scene.ids[0]!;
      for (const { date, cents } of story.payments.toSorted((left, right) =>
        left.date.localeCompare(right.date),
      ))
        await receive(scene, { id, date, cents });
      const expected = await balances(scene, id);
      assert.deepEqual(actual, expected, `seed ${seed}: ${story.log.join("; ")}`);
    });
    for (const line of story.log) seen.add(line.split(" ")[0]!);
  }
  assert.deepEqual([...seen].toSorted(), ["move", "pay", "reverse", "undo"]);
});
