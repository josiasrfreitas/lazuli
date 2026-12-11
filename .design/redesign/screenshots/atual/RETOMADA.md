# Retomada do inventário visual

**Estado (2026-12-11): inventário do admin concluído; área do professor e login NÃO feitos.**
Leia `RELATORIO.md` (telas por padrão, subcasos por módulo, o que não foi capturado e por quê, conferência visual,
bugs vistos) e abra `index.html` (galeria). Nada de código de produto foi alterado, nada commitado, nenhum formulário enviado.

## O que falta (opcional)

1. Professor: entrar como `renata.cavalcanti@lazuli.local` (não existe `camila.duarte`), por link mágico no Mailpit
   (`http://localhost:8025`, só mensagens com host `redesign-pedra.lazuli.localhost`), e capturar as rotas listadas em
   `RELATORIO.md` seção 2.7. O ambiente de execução do agente negou esse login; precisa de aprovação do dono.
   Depois, voltar a `dev@lazuli.local`, tema claro, 1440x900.
2. `/login` e `/cadastrar-senha`: screenshot derruba a ponte do browser do Orca; tentar com outro mecanismo.
3. Subcasos listados como "NC" no relatório (wizard de aluno após o 1o passo, diálogos de turma, pagamento de fornecedor etc.).

## Como rodar os scripts

`_captura/cap.py` (P, BASE, OUT e LOG já apontam para esta worktree), `sub.py` (cliques/overlays), `B*.py` (lotes),
`gallery.py` (regera `index.html`), `capture.jsonl` (registro por captura). Rodar em background; a EC2 desliga 4 h após o boot.
Armadilhas: conferir `location.pathname` e tamanho do PNG (<20 KB ou largura 1026 = suspeito); esperar o h1 aparecer;
reiniciar do dev server em 2 vCPU deixa capturas em branco; não fotografar `/login`.
