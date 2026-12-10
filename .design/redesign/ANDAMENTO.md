# Andamento do redesign do admin (#339)

Quem retomar começa por aqui. Atualizado a cada fatia.

## Pilha

| Camada              | Branch              | PR   | Estado   |
| ------------------- | ------------------- | ---- | -------- |
| Fase 0 · Preparação | `redesign-pedra`    | #341 | rascunho |
| Fase 1 · Fundação   | `redesign/fundacao` | —    | —        |

## Agora

- **Fase:** 0
- **Fatia atual:** 0.1 · terminar o inventário (`screenshots/atual/RETOMADA.md`)

## Feito

- Ambiente conferido em 2026-12-10 (EC2, 2 vCPU): deps instaladas, Postgres/Mailpit/Hatchet de pé,
  fixtures carregadas (`lazuli_redesign_pedra`), `gh` autenticado, `gh stack` instalado.
- Pilha iniciada com `gh stack init --base main redesign-pedra`; PR #341 aberto como rascunho.

## Ambiente (diferenças em relação ao `RETOMADA.md`, que foi escrito num Mac)

- `pnpm dev` funciona nesta worktree: Caddy registra `http://redesign-pedra.lazuli.localhost`
  (Next na porta 3001). A porta 3000 é de outra worktree; não mexer.
- Login de admin: `/login` → "Entrar por link no email" → `dev@lazuli.local` → link no Mailpit
  (`http://localhost:8025`, compartilhado: filtrar por `redesign-pedra` na busca).
- Sem `sips`/PIL: conferir tamanho de PNG com `file <png>`.

## Falta

- Fase 0: inventário (0.1), revisão do protótipo A (0.2), registro em `docs/decisions/` (0.3).
- Fases 1, 2 e 3.

## Decisões provisórias

Nenhuma ainda.
