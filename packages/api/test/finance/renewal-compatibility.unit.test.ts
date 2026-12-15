import assert from "node:assert/strict";
import { it } from "node:test";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createMonthlyContractInputSchema } from "@lazuli/validators";
import superjson from "superjson";
import type { Context } from "../../src/trpc/context.js";
import { publicProcedure, router } from "../../src/trpc/init.js";

void it("tells a tab opened before the deploy, in plain words, why its renewal was refused", async () => {
  let saved = 0;
  const response = await fetchRequestHandler({
    endpoint: "/trpc",
    router: router({
      renew: publicProcedure.input(createMonthlyContractInputSchema).mutation(() => {
        saved += 1;
      }),
    }),
    createContext: (): Context => ({ db: {} as Context["db"], staffUser: null }),
    req: new Request("http://localhost/trpc/renew", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // The earlier screen reserves the first book for semester 1 without charging it.
      body: superjson.stringify({
        commandId: "00000000-0000-4000-8000-000000000001",
        studentId: "00000000-0000-4000-8000-000000000002",
        payerId: "00000000-0000-4000-8000-000000000003",
        renewedFromId: "00000000-0000-4000-8000-000000000004",
        agreedOn: "2027-01-31",
        startsOn: "2027-02-01",
        firstDueDate: "2027-02-28",
        durationMonths: 12,
        monthlyAmountCents: 25000,
        books: [
          {
            stageId: "00000000-0000-4000-8000-000000000005",
            acquisitionSemester: 1,
            agreedPriceCents: 50000,
          },
        ],
      }),
    }),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as { error: { json: { message: string } } };
  assert.equal(
    body.error.json.message,
    "Todo livro do contrato gera uma cobrança. Escolha o livro e confira os termos, ou remova-o.",
  );
  assert.equal(saved, 0);
});
