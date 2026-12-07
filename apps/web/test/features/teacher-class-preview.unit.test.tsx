import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { TeacherClassMetrics } from "../../src/features/teachers/teacher-class-metrics.js";

void test("opens a class from its teacher's profile before metrics resolve, respecting directory filters", () => {
  const cache = new QueryClient();
  const id = "00000000-0000-4000-8000-000000000001";
  cache.setQueryData(getQueryKey(trpc.teachers.byId, { id }, "query"), {
    currentClasses: [
      { id: "regular", name: "TC1", scheduleType: "REGULAR" },
      { id: "personalized", name: "PPT", scheduleType: "PERSONALIZED" },
    ],
  });
  try {
    const html = renderToStaticMarkup(
      <trpc.Provider queryClient={cache} client={createTRPCClient()}>
        <QueryClientProvider client={cache}>
          <TeacherClassMetrics
            id={id}
            back="/professores"
            order="score"
            direction="asc"
            filters={{ type: "REGULAR", attention: false }}
            onClearFilters={() => {}}
          />
        </QueryClientProvider>
      </trpc.Provider>,
    );
    assert.match(html, /href="\/turmas\/regular\?voltar=/);
    assert.doesNotMatch(html, /\/turmas\/personalized|Sem score|Nenhuma aula realizada/);
  } finally {
    cache.clear();
  }
});
