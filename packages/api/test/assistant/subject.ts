import assert from "node:assert/strict";
import { db } from "@lazuli/db";
import { readSource } from "../../src/assistant/sources/index.js";
import type { Result } from "../../src/assistant/result.js";
import type { Request } from "../../src/assistant/sources/registry.js";
import { PAYMENT_NOW } from "../support/payment-operation.js";

type Session = Parameters<typeof readSource>[0];
export function subject(input: { nome: string; paths: string[]; hidden?: string; now?: Date }): {
  token: (id: string, kind?: string) => string;
  read: (filters: NonNullable<Request["filtros"]>, role?: "ADMIN" | "SECRETARY") => Promise<Result>;
  session: (role: "ADMIN" | "SECRETARY") => Session;
  check: (restricted: string, financial: boolean) => Promise<void>;
} {
  const ids: string[] = [];
  const roles = new Map<string, string>();
  function token(id: string, kind?: string): string {
    if (kind) roles.set(id, kind);
    if (!ids.includes(id)) ids.push(id);
    return (roles.get(id) ?? "REF") + "_" + String(ids.indexOf(id) + 1);
  }
  function personIds(value: string): string[] {
    const id = ids[Number(value.split("_")[1]) - 1];
    return id ? [id] : [];
  }
  function session(
    role: "ADMIN" | "SECRETARY" | "COORDINATOR" | "SYSTEM_ADMIN" | "TEACHER",
  ): Session {
    return {
      db,
      now: input.now ?? PAYMENT_NOW,
      requestId: "subject",
      references: {
        token: (id) => token(id),
        personIds,
        personRef: (value) => (personIds(value).length > 0 ? value : null),
        document: () => null,
        matchesName: () => false,
        containsName: (text) => text.includes("Fulana"),
        stages: new Map(),
      },
      authorize: () =>
        Promise.resolve({
          actor: { role, id: "fixture", client: "chat" },
          paths: new Set(input.paths),
        }),
    };
  }
  const { nome } = input;
  async function read(
    filtros: NonNullable<Request["filtros"]>,
    role: "ADMIN" | "SECRETARY" = "ADMIN",
  ): Promise<Result> {
    const reply = await readSource(session(role), { nome, filtros });
    assert.equal(reply.status, "ok");
    return reply.result;
  }
  return {
    token,
    session,
    read,
    async check(restricted, financial) {
      const { hidden } = input;
      for (const role of [
        "SYSTEM_ADMIN",
        "ADMIN",
        "COORDINATOR",
        "SECRETARY",
        "TEACHER",
      ] as const) {
        const reply = await readSource(session(role), { nome, esquema: true });
        assert.equal(reply.status, "feedback");
        const allowed =
          role === "SYSTEM_ADMIN" || role === "ADMIN" || (!financial && role !== "TEACHER");
        assert.equal(reply.message !== "Sem acesso.", allowed, role);
      }
      if (hidden) {
        const reply = await readSource(session("SECRETARY"), {
          nome,
          filtros: { [hidden]: "PROFESSOR_001" },
        });
        assert.equal(reply.status, "feedback");
        const schema = await readSource(session("SECRETARY"), { nome, esquema: true });
        assert.equal(schema.status, "feedback");
        assert.ok(!schema.message.includes('"' + hidden + '"'));
      }
      for (const filtros of [{ de: "invalid" }, { [restricted]: "private" }]) {
        const reply = await readSource(session("ADMIN"), { nome, filtros });
        assert.equal(reply.status, "feedback");
      }
      const empty = await read({ de: "2999-12-31", ate: "2999-12-31" });
      assert.equal(empty.total, 0);
    },
  };
}
