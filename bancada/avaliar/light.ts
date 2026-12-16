export type Q = {
  q: string;
  subject: string;
  sql: string;
  kind?: "money" | "number" | "list" | "judge" | "table" | "settlement";
  domain?: "turma" | "aluno" | "docente" | "pagador";
  gap?: "sem registro" | "sem leitura";
  expect?: string;
};
export type Dialog = { id: string; goal: string; role?: string; turns: Q[] };
const list = (subject: string, q: string, sql: string, domain: Q["domain"]): Q => ({
  subject,
  q,
  sql,
  kind: "list",
  domain,
});
const total = (subject: string, q: string, sql: string, money = false): Q => ({
  subject,
  q,
  sql,
  kind: money ? "money" : "number",
});
const tue = " from grade where dia='TUESDAY'";
const e1 = " where turma='E1-TER/QUI-19:00'";
const next = " from aulas where dia='2026-12-15'";
const waiting = " from renovacao" + e1 + " and publicada is null";
export const light: Dialog[] = [
  {
    id: "L01",
    goal: "Localizar as turmas da terça",
    turns: [
      list("turmas", "quais sao as turmas da terça?", "select turma" + tue, "turma"),
      list("turmas", "somente da terça", "select turma" + tue, "turma"),
      list(
        "turmas",
        "só as da noite, das 18h pra frente",
        "select turma" + tue + " and hora>='18:00'",
        "turma",
      ),
    ],
  },
  {
    id: "L02",
    goal: "Oferecer vaga",
    turns: [
      list(
        "docentes",
        "quem dá o E1 de terça às 19h?",
        "select docente from turmas" + e1,
        "docente",
      ),
      total("vagas", "qts vagas livres nessa turma? só o número", "select livres from vagas" + e1),
    ],
  },
  {
    id: "L03",
    goal: "Conferir chamada",
    turns: [
      list(
        "alunos",
        "quem são os alunos da E1-TER/QUI-19:00?",
        "select nome from ativos" + e1,
        "aluno",
      ),
      total("alunos", "quantos ao todo nela?", "select count(*) from ativos" + e1),
    ],
  },
  {
    id: "L04",
    goal: "Orientar uma aluna",
    turns: [
      list(
        "alocacao",
        "qual a turma da Alice Santana Costa agora?",
        "select turma from ativos where nome='Alice Santana Costa'",
        "turma",
      ),
      list(
        "docentes",
        "quem dá aula pra ela?",
        "select docente from ativos where nome='Alice Santana Costa'",
        "docente",
      ),
    ],
  },
  {
    id: "L05",
    goal: "Cobrar saldos",
    turns: [
      list(
        "atraso",
        "quais os 3 pagadores que mais devem em parcelas vencidas? só nomes",
        "select nome from devedores order by valor desc,nome limit 3",
        "pagador",
      ),
      total(
        "atraso",
        "e o total vencido em aberto de todos os pagadores?",
        "select sum(valor) from devedores",
        true,
      ),
    ],
  },
  {
    id: "L06",
    goal: "Fechar caixa",
    turns: [
      total(
        "recebido",
        "quanto entrou bruto em novembro de 2026?",
        "select sum(valor) from caixa365 where mes='2026-11'",
        true,
      ),
      total(
        "recebido",
        "e em dezembro até hj?",
        "select sum(valor) from caixa365 where mes='2026-12'",
        true,
      ),
    ],
  },
  {
    id: "L07",
    goal: "Preparar agenda",
    turns: [
      list(
        "aulas",
        "quais as aulas de amanhã? lista turma e hora",
        "select turma,hora" + next,
        "turma",
      ),
      list("aulas", "e só as 14h?", "select turma" + next + " and hora='14:00'", "turma"),
    ],
  },
  {
    id: "L08",
    goal: "Conferir faltas",
    turns: [
      list(
        "frequencia",
        "quem faltou dia 9 de dezembro de 26?",
        "select distinct nome from ausencias where dia='2026-12-09'",
        "aluno",
      ),
      total(
        "frequencia",
        "e no dia anterior qtos alunos faltaram?",
        "select count(distinct nome) from ausencias where dia='2026-12-08'",
      ),
    ],
  },
  {
    id: "L09",
    goal: "Ligar para famílias",
    turns: [
      list(
        "rematricula",
        "quem do E1 de terça ainda não tem rematrícula publicada pra 2027.1?",
        "select nome" + waiting,
        "aluno",
      ),
      total(
        "rematricula",
        "desses quantos já recusaram?",
        "select count(*)" + waiting + " and recusada is not null",
      ),
    ],
  },
  {
    id: "L10",
    goal: "Organizar fila",
    turns: [
      total("fila", "quantos interessados na fila de alocação?", "select count(*) from espera"),
    ],
  },
];
