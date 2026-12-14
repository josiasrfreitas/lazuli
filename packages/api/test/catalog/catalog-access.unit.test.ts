import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ApiClient } from "@lazuli/auth/capabilities";

import type { JsonValue } from "../../src/catalog/definition.js";
import { exportAccess } from "../../src/catalog/export.js";
import { runCatalogKey, type CatalogResult } from "../../src/catalog/run.js";
import { FIXTURE_ITEMS, sessionFor } from "../support/catalog-fixtures.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import {
  PROFILES,
  captureCatalogRead,
  databaseReached,
  type Profile,
} from "../support/catalog-probes.js";

/*
 * Who may run and export each catalog item, for every profile and client, written out by hand.
 * Calls go through the real read procedures over a database that can never answer, so an
 * admitted call to a real item ends in `read` (it reached the database past every gate of the
 * catalog and of the procedures it calls); test items return rows (`ok`). A refusal is the
 * `denied` data class; `invalid` is an item the client is not offered.
 *
 * TEACHER: in this version the catalog is for administrative profiles (the owner opens the chat
 * to administrators first), so a teacher is refused every item as `administrative`.
 */

const CALLS: Record<string, { key: string; input: JsonValue }> = {
  indicadores: { key: "indicadores_pedagogicos", input: {} },
  "indicadores/professor": { key: "indicadores_pedagogicos", input: { groupBy: ["professor"] } },
  receita: { key: "receita_mensal", input: {} },
  "alunos/situacao": { key: "teste_alunos", input: { filters: { situacao: "em_atraso" } } },
  expenseMonths: { key: "despesas_mensais", input: {} },
  expenseCategories: { key: "despesas_por_categoria", input: {} },
  payablesPosition: { key: "posicao_a_pagar", input: {} },
  largestExpenses: { key: "maiores_despesas", input: {} },
  expenseRevenue: { key: "despesas_e_receita", input: {} },
  pendente: { key: "teste_pendente", input: {} },
  demanda_por_estagio: { key: "demanda_por_estagio", input: {} },
  frequencia_turma: { key: "frequencia_turma", input: {} },
  frequencia_semanal: { key: "frequencia_semanal", input: {} },
  "frequencia_semanal/prof": { key: "frequencia_semanal", input: { groupBy: ["professor"] } },
  composicao_saude: { key: "composicao_saude", input: {} },
  "composicao_saude/prof": { key: "composicao_saude", input: { groupBy: ["professor"] } },
  cobertura_indicadores: { key: "cobertura_indicadores", input: {} },
  "cobertura_indicadores/prof": { key: "cobertura_indicadores", input: { groupBy: ["professor"] } },
  retencao_semestral: { key: "retencao_semestral", input: {} },
  "retencao_semestral/prof": { key: "retencao_semestral", input: { groupBy: ["professor"] } },
  "retencao/filtro": { key: "retencao_semestral", input: { filters: { professor: "Ana" } } },
  receita_anual: { key: "receita_anual", input: {} },
  meios_pagamento: { key: "meios_pagamento", input: {} },
  saldo_vencido: { key: "saldo_vencido", input: {} },
  atraso_por_faixa: { key: "atraso_por_faixa", input: {} },
  parcelas_vencidas: { key: "parcelas_vencidas", input: {} },
  posicao_recebiveis: { key: "posicao_recebiveis", input: {} },
  conversao_leads: { key: "conversao_leads", input: {} },
  matriculas_leads: { key: "matriculas_leads", input: {} },
  contratos_fechados: { key: "contratos_fechados", input: {} },
  ocupacao_turmas: { key: "ocupacao_turmas", input: {} },
  fila_e_vagas: { key: "fila_e_vagas", input: {} },
  perdas_periodo: { key: "perdas_periodo", input: {} },
  continuidade_anual: { key: "continuidade_anual", input: {} },
  alunos_por_idade: { key: "alunos_por_idade", input: {} },
  movimento_escolar: { key: "movimento_escolar", input: {} },
  pendencias_escola: { key: "pendencias_escola", input: {} },
  aulas_sem_registro: { key: "aulas_sem_registro", input: {} },
  resumo_administrativo: { key: "resumo_administrativo", input: {} },
  uso_estagios: { key: "uso_estagios", input: {} },
  horas_programadas: { key: "horas_programadas", input: {} },
  propostas_semestre: { key: "propostas_semestre", input: {} },
  vagas_turmas: { key: "vagas_turmas", input: {} },
  indicadores_docente: {
    key: "indicadores_docente",
    input: { filters: { professor: "00000000-0000-0000-0000-000000640002" } },
  },
  recebiveis_pagador: { key: "recebiveis_pagador", input: {} },
  carga_docente: { key: "carga_docente", input: {} },
  pagamento_contratos: { key: "pagamento_contratos", input: {} },
  medias_turma: { key: "medias_turma", input: { filters: { turma: "T1" } } },
  colaboradores: { key: "teste_colaboradores", input: {} },
};

const EXPECTED = `
action  call                   client  ANON            SYSTEM_ADMIN  ADMIN               COORDINATOR          SECRETARY             TEACHER
run     indicadores            app     administrative  read          read                read                 read                  administrative
run     indicadores            chat    administrative  read          read                read                 read                  administrative
run     indicadores            cli     administrative  read          read                read                 read                  administrative
run     indicadores/professor  app     administrative  read          read                teacher-performance  teacher-performance   administrative
run     indicadores/professor  chat    administrative  read          read                teacher-performance  teacher-performance   administrative
run     indicadores/professor  cli     administrative  read          read                teacher-performance  teacher-performance   administrative
run     receita                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     receita                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     receita                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
run     alunos/situacao        app     administrative  ok            ok                  ok                   contracts-receivables administrative
run     alunos/situacao        chat    administrative  ok            ok                  ok                   contracts-receivables administrative
run     alunos/situacao        cli     administrative  ok            ok                  ok                   contracts-receivables administrative
run     pendente               app     administrative  ok            pending-validation  pending-validation   pending-validation    administrative
run     pendente               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     pendente               cli     invalid         invalid       invalid             invalid              invalid               invalid
run     colaboradores          app     administrative  ok            ok                  staff-records        staff-records         administrative
run     colaboradores          chat    administrative  staff-records staff-records       staff-records        staff-records         administrative
run     colaboradores          cli     administrative  staff-records staff-records       staff-records        staff-records         administrative
export  indicadores            app     administrative  allowed       allowed             allowed              allowed               administrative
export  indicadores            chat    client          client        client              client               client                client
export  indicadores            cli     client          client        client              client               client                client
export  indicadores/professor  app     administrative  allowed       allowed             teacher-performance  teacher-performance   administrative
export  indicadores/professor  chat    client          client        client              client               client                client
export  indicadores/professor  cli     client          client        client              client               client                client
export  receita                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  receita                chat    client          client        client              client               client                client
export  receita                cli     client          client        client              client               client                client
export  alunos/situacao        app     administrative  allowed       allowed             allowed              contracts-receivables administrative
export  alunos/situacao        chat    client          client        client              client               client                client
export  alunos/situacao        cli     client          client        client              client               client                client
export  pendente               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  pendente               chat    client          client        client              client               client                client
export  pendente               cli     client          client        client              client               client                client
export  colaboradores          app     administrative  allowed       allowed             staff-records        staff-records         administrative
export  colaboradores          chat    client          client        client              client               client                client
export  colaboradores          cli     client          client        client              client               client                client
run     demanda_por_estagio            app     administrative  read          read                read                 read                  administrative
run     demanda_por_estagio            chat    administrative  read          read                read                 read                  administrative
run     demanda_por_estagio            cli     administrative  read          read                read                 read                  administrative
export  demanda_por_estagio            app     administrative  allowed       allowed             allowed              allowed               administrative
export  demanda_por_estagio            chat    client          client        client              client               client                client
export  demanda_por_estagio            cli     client          client        client              client               client                client
run     frequencia_turma            app     administrative  read          read                read                 read                  administrative
run     frequencia_turma            chat    administrative  read          read                read                 read                  administrative
run     frequencia_turma            cli     administrative  read          read                read                 read                  administrative
export  frequencia_turma            app     administrative  allowed       allowed             allowed              allowed               administrative
export  frequencia_turma            chat    client          client        client              client               client                client
export  frequencia_turma            cli     client          client        client              client               client                client
run     frequencia_semanal            app     administrative  read          read                read                 read                  administrative
run     frequencia_semanal            chat    administrative  read          read                read                 read                  administrative
run     frequencia_semanal            cli     administrative  read          read                read                 read                  administrative
export  frequencia_semanal            app     administrative  allowed       allowed             allowed              allowed               administrative
export  frequencia_semanal            chat    client          client        client              client               client                client
export  frequencia_semanal            cli     client          client        client              client               client                client
run     frequencia_semanal/prof  app     administrative  read          read                teacher-performance  teacher-performance   administrative
run     frequencia_semanal/prof  chat    administrative  read          read                teacher-performance  teacher-performance   administrative
run     frequencia_semanal/prof  cli     administrative  read          read                teacher-performance  teacher-performance   administrative
export  frequencia_semanal/prof  app     administrative  allowed       allowed             teacher-performance  teacher-performance   administrative
export  frequencia_semanal/prof  chat    client          client        client              client               client                client
export  frequencia_semanal/prof  cli     client          client        client              client               client                client
run     composicao_saude            app     administrative  read          read                read                 read                  administrative
run     composicao_saude            chat    administrative  read          read                read                 read                  administrative
run     composicao_saude            cli     administrative  read          read                read                 read                  administrative
export  composicao_saude            app     administrative  allowed       allowed             allowed              allowed               administrative
export  composicao_saude            chat    client          client        client              client               client                client
export  composicao_saude            cli     client          client        client              client               client                client
run     composicao_saude/prof  app     administrative  read          read                teacher-performance  teacher-performance   administrative
run     composicao_saude/prof  chat    administrative  read          read                teacher-performance  teacher-performance   administrative
run     composicao_saude/prof  cli     administrative  read          read                teacher-performance  teacher-performance   administrative
export  composicao_saude/prof  app     administrative  allowed       allowed             teacher-performance  teacher-performance   administrative
export  composicao_saude/prof  chat    client          client        client              client               client                client
export  composicao_saude/prof  cli     client          client        client              client               client                client
run     cobertura_indicadores            app     administrative  read          read                read                 read                  administrative
run     cobertura_indicadores            chat    administrative  read          read                read                 read                  administrative
run     cobertura_indicadores            cli     administrative  read          read                read                 read                  administrative
export  cobertura_indicadores            app     administrative  allowed       allowed             allowed              allowed               administrative
export  cobertura_indicadores            chat    client          client        client              client               client                client
export  cobertura_indicadores            cli     client          client        client              client               client                client
run     cobertura_indicadores/prof  app     administrative  read          read                teacher-performance  teacher-performance   administrative
run     cobertura_indicadores/prof  chat    administrative  read          read                teacher-performance  teacher-performance   administrative
run     cobertura_indicadores/prof  cli     administrative  read          read                teacher-performance  teacher-performance   administrative
export  cobertura_indicadores/prof  app     administrative  allowed       allowed             teacher-performance  teacher-performance   administrative
export  cobertura_indicadores/prof  chat    client          client        client              client               client                client
export  cobertura_indicadores/prof  cli     client          client        client              client               client                client
run     retencao_semestral            app     administrative  read          read                read                 read                  administrative
run     retencao_semestral            chat    administrative  read          read                read                 read                  administrative
run     retencao_semestral            cli     administrative  read          read                read                 read                  administrative
export  retencao_semestral            app     administrative  allowed       allowed             allowed              allowed               administrative
export  retencao_semestral            chat    client          client        client              client               client                client
export  retencao_semestral            cli     client          client        client              client               client                client
run     retencao_semestral/prof  app     administrative  read          read                teacher-performance  teacher-performance   administrative
run     retencao_semestral/prof  chat    administrative  read          read                teacher-performance  teacher-performance   administrative
run     retencao_semestral/prof  cli     administrative  read          read                teacher-performance  teacher-performance   administrative
export  retencao_semestral/prof  app     administrative  allowed       allowed             teacher-performance  teacher-performance   administrative
export  retencao_semestral/prof  chat    client          client        client              client               client                client
export  retencao_semestral/prof  cli     client          client        client              client               client                client
run     receita_anual                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     receita_anual                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     receita_anual                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
export  receita_anual                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  receita_anual                chat    client          client        client              client               client                client
export  receita_anual                cli     client          client        client              client               client                client
run     meios_pagamento                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     meios_pagamento                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     meios_pagamento                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
export  meios_pagamento                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  meios_pagamento                chat    client          client        client              client               client                client
export  meios_pagamento                cli     client          client        client              client               client                client
run     saldo_vencido                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     saldo_vencido                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     saldo_vencido                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
export  saldo_vencido                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  saldo_vencido                chat    client          client        client              client               client                client
export  saldo_vencido                cli     client          client        client              client               client                client
run     atraso_por_faixa                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     atraso_por_faixa                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     atraso_por_faixa                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
export  atraso_por_faixa                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  atraso_por_faixa                chat    client          client        client              client               client                client
export  atraso_por_faixa                cli     client          client        client              client               client                client
run     parcelas_vencidas        app     administrative  read            read                  read                   contracts-receivables administrative
run     parcelas_vencidas        chat    administrative  read            read                  read                   contracts-receivables administrative
run     parcelas_vencidas        cli     administrative  read            read                  read                   contracts-receivables administrative
export  parcelas_vencidas        app     administrative  allowed       allowed             revenue-totals       contracts-receivables administrative
export  parcelas_vencidas        chat    client          client        client              client               client                client
export  parcelas_vencidas        cli     client          client        client              client               client                client
run     posicao_recebiveis                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     posicao_recebiveis                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     posicao_recebiveis                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
export  posicao_recebiveis                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  posicao_recebiveis                chat    client          client        client              client               client                client
export  posicao_recebiveis                cli     client          client        client              client               client                client
run     conversao_leads               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     conversao_leads               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     conversao_leads               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  conversao_leads               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  conversao_leads               chat    client          client        client              client               client                client
export  conversao_leads               cli     client          client        client              client               client                client
run     matriculas_leads               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     matriculas_leads               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     matriculas_leads               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  matriculas_leads               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  matriculas_leads               chat    client          client        client              client               client                client
export  matriculas_leads               cli     client          client        client              client               client                client
run     contratos_fechados               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     contratos_fechados               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     contratos_fechados               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  contratos_fechados               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  contratos_fechados               chat    client          client        client              client               client                client
export  contratos_fechados               cli     client          client        client              client               client                client
run     ocupacao_turmas               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     ocupacao_turmas               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     ocupacao_turmas               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  ocupacao_turmas               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  ocupacao_turmas               chat    client          client        client              client               client                client
export  ocupacao_turmas               cli     client          client        client              client               client                client
run     fila_e_vagas               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     fila_e_vagas               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     fila_e_vagas               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  fila_e_vagas               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  fila_e_vagas               chat    client          client        client              client               client                client
export  fila_e_vagas               cli     client          client        client              client               client                client
run     perdas_periodo               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     perdas_periodo               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     perdas_periodo               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  perdas_periodo               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  perdas_periodo               chat    client          client        client              client               client                client
export  perdas_periodo               cli     client          client        client              client               client                client
run     continuidade_anual               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     continuidade_anual               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     continuidade_anual               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  continuidade_anual               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  continuidade_anual               chat    client          client        client              client               client                client
export  continuidade_anual               cli     client          client        client              client               client                client
run     alunos_por_idade               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     alunos_por_idade               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     alunos_por_idade               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  alunos_por_idade               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  alunos_por_idade               chat    client          client        client              client               client                client
export  alunos_por_idade               cli     client          client        client              client               client                client
run     movimento_escolar               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     movimento_escolar               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     movimento_escolar               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  movimento_escolar               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  movimento_escolar               chat    client          client        client              client               client                client
export  movimento_escolar               cli     client          client        client              client               client                client
run     pendencias_escola               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     pendencias_escola               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     pendencias_escola               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  pendencias_escola               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  pendencias_escola               chat    client          client        client              client               client                client
export  pendencias_escola               cli     client          client        client              client               client                client
run     aulas_sem_registro               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     aulas_sem_registro               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     aulas_sem_registro               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  aulas_sem_registro               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  aulas_sem_registro               chat    client          client        client              client               client                client
export  aulas_sem_registro               cli     client          client        client              client               client                client
run     resumo_administrativo               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     resumo_administrativo               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     resumo_administrativo               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  resumo_administrativo               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  resumo_administrativo               chat    client          client        client              client               client                client
export  resumo_administrativo               cli     client          client        client              client               client                client
run     uso_estagios               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     uso_estagios               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     uso_estagios               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  uso_estagios               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  uso_estagios               chat    client          client        client              client               client                client
export  uso_estagios               cli     client          client        client              client               client                client
run     horas_programadas               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     horas_programadas               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     horas_programadas               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  horas_programadas               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  horas_programadas               chat    client          client        client              client               client                client
export  horas_programadas               cli     client          client        client              client               client                client
run     propostas_semestre               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     propostas_semestre               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     propostas_semestre               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  propostas_semestre               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  propostas_semestre               chat    client          client        client              client               client                client
export  propostas_semestre               cli     client          client        client              client               client                client
run     vagas_turmas               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     vagas_turmas               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     vagas_turmas               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  vagas_turmas               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  vagas_turmas               chat    client          client        client              client               client                client
export  vagas_turmas               cli     client          client        client              client               client                client
run     indicadores_docente               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     indicadores_docente               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     indicadores_docente               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  indicadores_docente               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  indicadores_docente               chat    client          client        client              client               client                client
export  indicadores_docente               cli     client          client        client              client               client                client
run     recebiveis_pagador               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     recebiveis_pagador               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     recebiveis_pagador               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  recebiveis_pagador               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  recebiveis_pagador               chat    client          client        client              client               client                client
export  recebiveis_pagador               cli     client          client        client              client               client                client
run     carga_docente               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     carga_docente               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     carga_docente               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  carga_docente               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  carga_docente               chat    client          client        client              client               client                client
export  carga_docente               cli     client          client        client              client               client                client
run     pagamento_contratos               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     pagamento_contratos               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     pagamento_contratos               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  pagamento_contratos               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  pagamento_contratos               chat    client          client        client              client               client                client
export  pagamento_contratos               cli     client          client        client              client               client                client
run     medias_turma               app     administrative  read            pending-validation  pending-validation   pending-validation    administrative
run     medias_turma               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     medias_turma               cli     invalid         invalid       invalid             invalid              invalid               invalid
export  medias_turma               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  medias_turma               chat    client          client        client              client               client                client
export  medias_turma               cli     client          client        client              client               client                client
run     expenseMonths          app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     expenseMonths          chat    invalid         invalid       invalid             invalid              invalid               invalid
run     expenseMonths          cli     invalid         invalid       invalid             invalid              invalid               invalid
export  expenseMonths          app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  expenseMonths          chat    client          client        client              client               client                client
export  expenseMonths          cli     client          client        client              client               client                client
run     expenseCategories      app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     expenseCategories      chat    invalid         invalid       invalid             invalid              invalid               invalid
run     expenseCategories      cli     invalid         invalid       invalid             invalid              invalid               invalid
export  expenseCategories      app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  expenseCategories      chat    client          client        client              client               client                client
export  expenseCategories      cli     client          client        client              client               client                client
run     payablesPosition       app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     payablesPosition       chat    invalid         invalid       invalid             invalid              invalid               invalid
run     payablesPosition       cli     invalid         invalid       invalid             invalid              invalid               invalid
export  payablesPosition       app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  payablesPosition       chat    client          client        client              client               client                client
export  payablesPosition       cli     client          client        client              client               client                client
run     largestExpenses        app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     largestExpenses        chat    invalid         invalid       invalid             invalid              invalid               invalid
run     largestExpenses        cli     invalid         invalid       invalid             invalid              invalid               invalid
export  largestExpenses        app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  largestExpenses        chat    client          client        client              client               client                client
export  largestExpenses        cli     client          client        client              client               client                client
run     expenseRevenue         app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     expenseRevenue         chat    invalid         invalid       invalid             invalid              invalid               invalid
run     expenseRevenue         cli     invalid         invalid       invalid             invalid              invalid               invalid
export  expenseRevenue         app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  expenseRevenue         chat    client          client        client              client               client                client
export  expenseRevenue         cli     client          client        client              client               client                client
`;

type Expected = { action: string; call: string; client: ApiClient; cells: Record<Profile, string> };

function expectedRows(): Expected[] {
  const lines = EXPECTED.trim().split("\n");
  assert.deepEqual(lines[0]!.split(/\s+/u), ["action", "call", "client", ...PROFILES]);
  return lines.slice(1).map((line) => {
    const [action, call, client, ...cells] = line.split(/\s+/u);
    assert.equal(cells.length, PROFILES.length, line);
    return {
      action: action!,
      call: call!,
      client: client as ApiClient,
      cells: Object.fromEntries(
        PROFILES.map((profile, index) => [profile, cells[index]!]),
      ) as Record<Profile, string>,
    };
  });
}

function resultOutcome(result: CatalogResult): string {
  if (result.status === "ok") return "ok";
  return result.status === "denied" ? result.dataClass : "invalid";
}

async function observe(
  row: Pick<Expected, "action" | "call" | "client">,
  profile: Profile,
): Promise<string> {
  const session = sessionFor(profile, { client: row.client });
  const call = CALLS[row.call]!;
  if (row.action === "export") {
    const decision = exportAccess(session, call);
    return decision.status === "allowed" ? "allowed" : resultOutcome(decision);
  }
  const { result, errors } = await captureCatalogRead(() => runCatalogKey(session, call));
  if (result.status === "error") {
    assert.equal(errors[0], databaseReached);
    return "read";
  }
  assert.deepEqual(errors, []);
  return resultOutcome(result);
}

void describe("catalog access: every item × profile × client, viewing and exporting", () => {
  void it("runs and exports exactly as the table says", async () => {
    const differences: string[] = [];
    for (const row of expectedRows())
      for (const profile of PROFILES) {
        const outcome = await observe(row, profile);
        if (outcome !== row.cells[profile])
          differences.push(
            `${row.action} ${row.call} ${row.client} ${profile}: table ${row.cells[profile]}, call ${outcome}`,
          );
      }

    assert.deepEqual(differences, []);
  });

  void it("covers every item of the registry and every test item, for both actions and all three clients", () => {
    const covered = new Set(
      expectedRows().map((row) => `${row.action} ${CALLS[row.call]!.key} ${row.client}`),
    );
    const missing = [...CATALOG_ITEMS, ...FIXTURE_ITEMS].flatMap((item) =>
      ["run", "export"].flatMap((action) =>
        ["app", "chat", "cli"].flatMap((client) => {
          const cell = `${action} ${item.key} ${client}`;
          return covered.has(cell) ? [] : [cell];
        }),
      ),
    );

    assert.deepEqual(missing, []);
  });

  void it("hides pending items from the chat unless the server setting offers them, and then only to SYSTEM_ADMIN", async () => {
    const outcomes: string[] = [];
    for (const profile of ["SYSTEM_ADMIN", "ADMIN"] as const) {
      const session = sessionFor(profile, { client: "chat", offersPendingItems: true });
      outcomes.push(`${profile} ${resultOutcome(await runCatalogKey(session, CALLS.pendente!))}`);
    }

    assert.deepEqual(outcomes, ["SYSTEM_ADMIN ok", "ADMIN pending-validation"]);
  });

  void it("answers a pending item hidden from the chat exactly like a key that does not exist", async () => {
    const session = sessionFor("SYSTEM_ADMIN", { client: "chat" });
    const hidden = await runCatalogKey(session, { key: "teste_pendente" });
    const unknown = await runCatalogKey(session, { key: "nao_existe" });

    assert.equal(hidden.status, "invalid");
    assert.equal(
      hidden.status === "invalid" &&
        unknown.status === "invalid" &&
        hidden.message.replace("teste_pendente", "nao_existe"),
      unknown.status === "invalid" && unknown.message,
    );
  });
});

void it("keeps pending expense items private even when other pending items are offered", async () => {
  for (const client of ["chat", "cli"] as const) {
    const session = sessionFor("SYSTEM_ADMIN", { client, offersPendingItems: true });
    for (const item of CATALOG_ITEMS.filter(
      (candidate) =>
        candidate.requires.includes("expenses") && candidate.provenance.kind === "new-pending",
    )) {
      const result = await runCatalogKey(session, { key: item.key });
      assert.equal(result.status, "invalid", item.key);
    }
  }
});
