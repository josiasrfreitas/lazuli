# Retomada do inventário visual (parado a pedido em 2026-12-10)

Nenhum código de produto foi alterado, nada foi commitado, nenhum formulário foi enviado.
O dev server foi derrubado (porta 3000 livre).

## Já capturado

Cada item tem `NN-nome.png` (viewport) e `NN-nome-full.png` (página inteira), tema claro, 1440 px.
Só admin ("Clara"). Das imagens, abri apenas algumas; **o restante não foi conferido visualmente**.

| Pasta                         | Capturas                                                                   |
| ----------------------------- | -------------------------------------------------------------------------- |
| `inicio/home/`                | 01-home                                                                    |
| `pedagogico/ficha-aluno/`     | 01-visao-geral, 02-cadastro, 03-pedagogico, 04-planejamento, 05-financeiro |
| `pedagogico/alunos/`          | 01-lista                                                                   |
| `pedagogico/analytics/`       | 01-analytics                                                               |
| `pedagogico/docentes/`        | 01-lista                                                                   |
| `pedagogico/ficha-docente/`   | 01-visao-geral, 02-turmas, 03-alunos, 04-cadastro                          |
| `pedagogico/turmas/`          | 01-lista (**errada**, ver abaixo)                                          |
| `pedagogico/ficha-turma/`     | 01-visao-geral, 02-alunos, 03-desempenho, 04-aulas, 05-planejamento        |
| `pedagogico/formacao-turmas/` | 01-formacao                                                                |
| `pedagogico/agenda-aulas/`    | 01-dia, 02-semana                                                          |

Os 4 `now-*.png` soltos continuam na raiz (apagar só depois de recapturar tudo).

### Refazer

- `pedagogico/turmas/01-lista`: os dois PNGs mostram a **home**, não `/turmas`. Causa não identificada.
- Viewport saiu em 1026x812 em vez de 1440x900 (o `-full` está em 1440 de largura):
  `pedagogico/turmas/01-lista.png`, `pedagogico/ficha-docente/01-visao-geral.png`,
  `pedagogico/ficha-turma/01-visao-geral.png`, `pedagogico/agenda-aulas/01-dia.png`.
- `pedagogico/ficha-docente/03-alunos`: ainda havia 22 skeletons visíveis após 35 s de espera
  (as primeiras dobras estão carregadas; conferir o `-full`).

## Falta (nesta ordem)

### 1. Resto do pedagógico (`_captura/admin1.py`, interrompido aqui)

1. calendario-academico: `/aulas?visao=academico`
2. calendario-workshop: `/aulas/calendario-workshop`
3. aula-detalhe: `/aulas/ca045ef0-7d26-9b2c-d6b7-1d2453828678`
4. estagios: `/estagios`
5. estagio-detalhe: `/estagios/06b0a4c6-7132-4e88-a9c7-0bb463ef533c`
6. planejamento: `/planejamento`
7. proximo-semestre: `/proximo-semestre`
8. avaliacoes: `/avaliacoes` e `/avaliacoes/lancar` (na navegação é só de docente; se der 403 como admin, fazer na passada do professor)
9. acompanhamento: `/acompanhamento`
10. `/acompanhamento/intervencoes/2e1dec54-9ad0-7e76-1fa7-ba9eae4b1191`
11. `/acompanhamento/ocorrencias/00757a40-9742-09a7-6d4b-bb73da0559ef`
12. `/atendimentos` e `/atendimentos/00c0a3b0-64af-be7e-1634-60385584c335`
13. `/materiais`
14. `/workshop/acompanhamento` e `/workshop/materiais`

### 2. Comercial, financeiro, administração, público (`_captura/admin2.py`, não rodou)

1. `/comercial/analytics`, `/colaboradores`, `/interessados`, `/interessados/02939e2c-1e7a-4a7f-8f5d-5ec62b4551d9`
2. `/financeiro`, `/contratos`, `/recebiveis`, `/despesas`, `/parcelas-a-pagar`
3. `/atividades`, `/ajustes`, `/ajustes?secao=financeiro`, `/configuracoes/presenca` (redireciona para ajustes), `/organizacao`, `/perfil`
4. `/403`, `/professor` como admin (403)
5. `/presenca`, `/presenca/previa`, `/presenca/previa/projecao`, `/presenca/projecao`
6. `/documentos`, `/documentos/professor`, `/cadastrar-senha`

### 3. Estados do sistema (sem script; nunca enviar)

Filtro aberto, menu/popover aberto, "Novo aluno", "Registrar pagamento", command menu (⌘K),
tabela com linha selecionada.

### 4. Tema escuro e 390 px

Home, `/alunos`, ficha do aluno, `/recebiveis`, uma turma. No fim, voltar o tema para claro
(`localStorage["lazuli-theme"]="light"`). Em 390 px o admin mostra o aviso
"Administração no celular": fotografar e fechar em "Entendi, continuar".

### 5. Professor (inclui escuro e 390 px do início)

`/professor`, `/professor/agenda`, `/professor/agenda/ca045ef0-7d26-9b2c-d6b7-1d2453828678/chamada`,
`/professor/turmas`, `/professor/turmas/05c11b5f-d352-6d80-8b7c-aa867b9bd25d`, `/professor/alunos`,
`/professor/alunos/[id]` (pegar o id na lista), `/professor/acompanhamento`, `/professor/atendimentos`,
`/professor/experimentais`, `/professor/analytics`, `/professor/chamada/previa`, `/avaliacoes`,
`/avaliacoes/lancar`.

### 6. Login e entrega

1. `/login` (precisa estar deslogado).
2. Apagar os `now-*.png`.
3. `index.html` (galeria) e `RELATORIO.md` (nenhum dos dois foi iniciado).

## Como subir o server

Em background:

```sh
cd apps/web && pnpm exec dotenv -e ../../.env -v APP_URL=http://localhost:3000 -v BETTER_AUTH_URL=http://localhost:3000 -- pnpm exec next dev --turbopack --port 3000
```

Não usar `pnpm dev` (Caddy não pega a porta 80) nem `--webpack`.

## Como logar

- **`DEV_AUTH_EMAIL` não funciona mais**, apesar do brief: não está no `.env` nem no código
  (o bypass saiu no commit `a27904fd`). Subir o server com outro e-mail não troca o usuário.
- **Admin:** o perfil do browser do Orca ainda tinha sessão válida em `localhost:3000`; entrou direto.
- **Docente (não testado):** `/login` com `camila.duarte@lazuli.local`, link mágico, abrir o e-mail
  no Mailpit (`http://localhost:8025`). Antes é preciso sair da sessão admin. Isso grava
  `Verification`/`Session` no banco local e envia um formulário, exceção à regra "não enviar"
  do brief que vale confirmar. Depois, relogar `dev@lazuli.local` para devolver o browser como estava.
- Não há senha nas fixtures (nenhuma encontrada no seed).

## Dados usados (banco `lazuli_lazuli`, container `lazuli-postgres`)

| O quê                                    | Qual                     | Id                                     |
| ---------------------------------------- | ------------------------ | -------------------------------------- |
| Aluno (tem PPT, logo a aba Planejamento) | Isadora Ferreira Andrade | `b974fe63-c57f-5dc5-e58d-864b52e11441` |
| Turma                                    | 2026.2-C4A (Connect 4)   | `05c11b5f-d352-6d80-8b7c-aa867b9bd25d` |
| Docente                                  | Camila Duarte            | `a3beac3d-00c7-4202-82b6-3b8e7a403ebd` |

## Armadilhas

- O viewport volta para 1026x812 depois de navegação. Aplicar `orca viewport --width 1440 --height 900 --scale 1`
  após cada `goto` **e conferir o tamanho do PNG** (`sips -g pixelWidth -g pixelHeight`), porque
  isso ainda falhou 4 vezes.
- Conferir `location.pathname` antes de salvar: o script não validava e salvou a home como turmas.
- `orca full-screenshot` não serve: o conteúdo rola num contêiner interno. O script aumenta a altura
  do viewport até caber (teto de 7000 px), ignorando a sidebar.
- Esperar skeletons (`.animate-pulse`) sumirem; a primeira carga de cada rota é lenta.
- Rodar a leva inteira passa dos 600 s do Bash em primeiro plano: usar background.
- O indicador de dev do Next é escondido por CSS injetado (`nextjs-portal`).

## Scripts

`_captura/cap.py` (funções), `admin1.py`, `admin2.py`, `capture.jsonl` (rota, h1, skeletons e altura
extra de cada captura). Antes de reusar: trocar o `P` (id da aba, via `orca tab list --json`) e o
caminho `LOG` em `cap.py`, e remover de `admin1.py` as linhas já feitas.
Rodar com `cd _captura && python3 admin2.py`.
