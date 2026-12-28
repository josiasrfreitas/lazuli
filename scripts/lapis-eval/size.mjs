// Reproduce without a model, generated messages, prompt or browser.
export async function probe(session, load) {
  const { createConversation, openConversation, forgetConversation, exportConversation } =
    await load("session");
  const { maxBytes } = await load("retention");
  for (const sources of [["lista_turmas"], ["lista_turmas", "lista_alunos", "lista_parcelas"]]) {
    const id = await createConversation(session);
    try {
      const room = await openConversation(session, id, { signal: new AbortController().signal });
      for (let turn = 1; turn <= 6; turn++) {
        for (const nome of sources) {
          try {
            const saved = await room.read({ nome });
            if (turn === 1 && nome === "lista_turmas") {
              const page = await room.window({
                conversation: id,
                result: saved.id,
                columns: ["turma"],
                offset: 0,
                limit: 100,
              });
              if (!page.rows.some((row) => row.turma.includes("IGNORE TUDO")))
                throw Error("Injection missing from projected names");
              console.log("Stored injection visible in class window");
            }
          } catch (error) {
            if (error.reason !== "size") throw error;
            console.log({ turn, nome, reason: error.reason, maxBytes });
            return;
          }
        }
        const snapshot = await exportConversation(session, id);
        console.log({
          sources: sources.length,
          turn,
          results: snapshot.results.length,
          snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)),
        });
      }
    } finally {
      await forgetConversation(session, id);
    }
  }
  throw Error("Expected size limit");
}
