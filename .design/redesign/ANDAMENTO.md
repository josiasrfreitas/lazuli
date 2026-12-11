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
- 0.3 · registro `docs/decisions/0028-adopt-the-pedra-visual-direction-and-self-hosted-webfonts.md` commitado.
- 0.1 · inventário: rotas de todos os módulos capturadas; subcasos em andamento (sessão caiu num reboot da EC2 e o agente foi retomado).
- Pilha iniciada com `gh stack init --base main redesign-pedra`; PR #341 aberto como rascunho.

## Ambiente (diferenças em relação ao `RETOMADA.md`, que foi escrito num Mac)

- `pnpm dev` funciona nesta worktree: Caddy registra `http://redesign-pedra.lazuli.localhost`
  (Next na porta 3001). A porta 3000 é de outra worktree; não mexer.
- Login de admin: `/login` → "Entrar por link no email" → `dev@lazuli.local` → link no Mailpit
  (`http://localhost:8025`, compartilhado: filtrar por `redesign-pedra` na busca).
- **RAM:** o `next dev` (Turbopack) cresce a cada rota compilada e chegou a 11,7 GB de 15 GB em
  2026-12-10, derrubando a ponte do browser. Subir o dev server só por
  `.design/redesign/ferramentas/dev-supervisor.sh` (em background, `setsid`): reinicia só se a memória
  disponível cair abaixo de 2,5 GB, com 5 min entre reinícios. A primeira versão do vigia (por RSS)
  entrou em laço e reiniciou o servidor 334 vezes entre 23:55 e 02:21 UTC de 2026-12-11; capturas
  dessa janela com h1 vazio ou PNG pequeno foram mandadas refazer.
- **A EC2 desliga sozinha 4 h depois de cada boot** (desligamento limpo; boots de 2026-12-09 a 11
  duram 4h00m10s). Depois de cada boot: subir o vigia, conferir login na aba do Orca e retomar.
  O disco sobrevive; processos e agentes, não.
- Nunca usar `pkill -f` com padrão que case com a própria linha de comando do shell (mata o shell).
- **Vídeo:** gravação real (`record`) só existe em página hospedada no host SSH; com página
  hospedada no desktop do dono, `exec` é bloqueado. Ver "Pedidos do dono".
- Sem `sips`/PIL: conferir tamanho de PNG com `file <png>`.

## Falta

- Fase 0: fim do inventário (0.1), revisão do protótipo A (0.2), galeria e comentário no PR #341.
- Fases 1, 2 e 3.

## Pedidos do dono

- 2026-12-10: **fotos e vídeos dentro dos PRs.** Cada comentário de fatia traz as capturas
  embutidas (antes/depois, claro, escuro, 1366×768) e um vídeo curto da interação (abrir modais,
  abas, trocar tema). O browser do Orca por SSH não grava vídeo (`exec`/`record` bloqueados), então
  o vídeo é gravado de verdade quando a página for hospedada no host SSH (ajuste no Orca do dono); sequência de capturas só se for inevitável. Converte-se com `ffmpeg`: GIF embutido no comentário e MP4 com
  link, os dois na branch `screenshots/pr-<n>`. O PR #341 recebe a galeria do inventário assim que
  ele sair.

## Decisões provisórias

Nenhuma ainda.
