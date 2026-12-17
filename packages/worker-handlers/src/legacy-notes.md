# Importação das observações dos alunos

A migration só acrescenta estrutura. Aguarde o fim das escritas antigas em `Student.notes` antes da importação em lote. O novo editor serializa por aluno e importa a observação existente antes da primeira escrita. Abas antigas podem continuar usando a API nova sem versão.

Para testar em banco local isolado com `DATABASE_URL` já definido, execute da raiz

```sh
pnpm --filter @lazuli/worker-handlers exec node --import tsx src/import-legacy-notes.ts
```

Cada lote de até 100 alunos grava as notas e suas revisões em uma transação. O comando informa apenas a quantidade importada. Repita após falha. Uma segunda execução, sem novas escritas na coluna antiga, deve informar zero.

Para conferir sem imprimir textos, conte as divergências. O resultado esperado é zero.

```sql
SELECT count(*)
FROM "Student" s
LEFT JOIN "Note" n ON n."importedFor" = s.id
LEFT JOIN "NoteRevision" r ON r."noteId" = n.id AND r.version = 1
WHERE s.notes IS NOT NULL AND s.notes <> ''
  AND (r.body IS DISTINCT FROM s.notes OR r."editorId" IS NOT NULL
       OR n."authorId" IS NOT NULL OR n."occurredAt" IS NOT NULL);
```

Uma divergência exige investigar se um processo antigo ainda escreve na coluna. A rotina nunca substitui revisões já gravadas.
