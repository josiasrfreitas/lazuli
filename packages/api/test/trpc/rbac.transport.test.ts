import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import {
  adminProcedure,
  appRouter,
  createTRPCContext,
  protectedProcedure,
  router,
} from "@lazuli/api";
import type { StaffRole, StaffSession } from "@lazuli/auth";
import { db } from "@lazuli/db";
import { z } from "@lazuli/validators";

const ENDPOINT = "/api/trpc";
const PREFIX = "api-rbac-http-";
const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const createdEmails: string[] = [];

/**
 * The real BFF boundary: an ADMIN-only procedure mounted on the same fetch adapter the
 * Next.js route uses. Exercising it through HTTP proves the §5.2 acceptance criterion
 * end to end — session -> DB-resolved `ctx.staffUser` -> role gate -> HTTP status.
 */
const httpRouter = router({
  adminOnly: adminProcedure.query(() => ({ ok: true })),
});

/** Issues a real GET request for `adminOnly`, resolving context exactly as the route does. */
function callAdminOnly(session: StaffSession | null): Promise<Response> {
  return fetchRequestHandler({
    endpoint: ENDPOINT,
    req: new Request(`http://localhost${ENDPOINT}/adminOnly`, { method: "GET" }),
    router: httpRouter,
    createContext: () => createTRPCContext({ db, session }),
  });
}

const browserRouter = router({
  me: appRouter.me,
  echo: protectedProcedure.input(z.object({ client: z.string() })).mutation(({ ctx, input }) => ({
    input,
    client: ctx.client ?? "app",
    role: ctx.staffUser.role,
  })),
});

function browserRequest(
  session: StaffSession,
  [path, init]: [string, RequestInit?],
): Promise<Response> {
  const req = new Request(`http://localhost${ENDPOINT}/${path}`, init);
  return fetchRequestHandler({
    endpoint: ENDPOINT,
    req,
    router: browserRouter,
    createContext: () => createTRPCContext({ db, session, headers: req.headers }),
  });
}

void describe("RBAC over the tRPC HTTP boundary", () => {
  void before(async () => {
    await db.$connect();
  });

  void after(async () => {
    await db.user.deleteMany({ where: { email: { in: createdEmails } } });
    await db.$disconnect();
  });

  for (const role of ["ADMIN", "TEACHER"] as const) {
    void it(`keeps me available to ${role} and ignores client selectors in HTTP requests`, async () => {
      const { email } = await createUser(role);
      const session = sessionFor(email);
      const ordinary = await browserRequest(session, ["me"]);
      assert.equal(ordinary.status, HTTP_OK);
      const payload = (await ordinary.json()) as {
        result: { data: { json: { role: string; email: string } } };
      };
      assert.equal(payload.result.data.json.role, role);
      assert.equal(payload.result.data.json.email, email);

      for (const client of ["chat", "cli"]) {
        for (const [path, init] of [
          ["me", { headers: { "x-client": client, "x-api-client": client, client } }],
          ["me", { headers: { cookie: `client=${client}` } }],
          [`me?client=${client}`, {}],
        ] as const) {
          const response = await browserRequest(session, [path, init]);
          assert.equal(response.status, HTTP_OK);
          assert.deepEqual(await response.json(), payload);
        }
        const response = await browserRequest(session, [
          "echo",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ json: { client } }),
          },
        ]);
        assert.equal(response.status, HTTP_OK);
        assert.deepEqual(await response.json(), {
          result: { data: { json: { input: { client }, client: "app", role } } },
        });
      }
    });
  }

  void it("admin gets 200, teacher gets 403, anonymous gets 401", async () => {
    const admin = await createUser("ADMIN");
    const teacher = await createUser("TEACHER");

    const adminResponse = await callAdminOnly(sessionFor(admin.email));
    const teacherResponse = await callAdminOnly(sessionFor(teacher.email));
    const anonResponse = await callAdminOnly(null);

    assert.equal(adminResponse.status, HTTP_OK);
    const adminPayload = (await adminResponse.json()) as {
      result: { data: { json: { ok: boolean } } };
    };
    assert.equal(adminPayload.result.data.json.ok, true);
    assert.equal(teacherResponse.status, HTTP_FORBIDDEN);
    assert.equal(anonResponse.status, HTTP_UNAUTHORIZED);
  });
});

async function createUser(role: StaffRole): Promise<{ email: string }> {
  const email = `${PREFIX}${randomUUID()}@example.com`;
  createdEmails.push(email);
  await db.user.create({ data: { email, name: "Equipe Teste", role, isEnabled: true } });
  return { email };
}

function sessionFor(email: string): StaffSession {
  return { user: { email } };
}
