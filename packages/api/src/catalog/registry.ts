import { expenseItems } from "./items/expenses.js";
import { mediasTurma } from "./items/medias-turma.js";
import { pagamentoContratos } from "./items/pagamento-contratos.js";
import { cargaDocente } from "./items/carga-docente.js";
import { recebiveisPagador } from "./items/recebiveis-pagador.js";
import { indicadoresDocente } from "./items/indicadores-docente.js";
import { vagasTurmas } from "./items/vagas-turmas.js";
import { propostasSemestre } from "./items/propostas-semestre.js";
import { horasProgramadas } from "./items/horas-programadas.js";
import { usoEstagios } from "./items/uso-estagios.js";
import { resumoAdministrativo } from "./items/resumo-administrativo.js";
import { aulasSemRegistro } from "./items/aulas-sem-registro.js";
import { pendenciasEscola } from "./items/pendencias-escola.js";
import { movimentoEscolar } from "./items/movimento-escolar.js";
import { alunosPorIdade } from "./items/alunos-por-idade.js";
import { continuidadeAnual } from "./items/continuidade-anual.js";
import { perdasPeriodo } from "./items/perdas-periodo.js";
import { filaEVagas } from "./items/fila-e-vagas.js";
import { ocupacaoTurmas } from "./items/ocupacao-turmas.js";
import { contratosFechados } from "./items/contratos-fechados.js";
import { matriculasLeads } from "./items/matriculas-leads.js";
import { conversaoLeads } from "./items/conversao-leads.js";
import { posicaoRecebiveis } from "./items/posicao-recebiveis.js";
import { parcelasVencidas } from "./items/parcelas-vencidas.js";
import { atrasoPorFaixa } from "./items/atraso-por-faixa.js";
import { saldoVencido } from "./items/saldo-vencido.js";
import { meiosPagamento } from "./items/meios-pagamento.js";
import { receitaAnual } from "./items/receita-anual.js";
import { retencaoSemestral } from "./items/retencao-semestral.js";
import { coberturaIndicadores } from "./items/cobertura-indicadores.js";
import { composicaoSaude } from "./items/composicao-saude.js";
import { frequenciaSemanal } from "./items/frequencia-semanal.js";
import { frequenciaTurma } from "./items/frequencia-turma.js";
import { demandaPorEstagio } from "./items/demanda-por-estagio.js";
import type { CatalogItem } from "./definition.js";
import { monthlyRevenue } from "./items/monthly-revenue.js";
import { pedagogicalIndicators } from "./items/pedagogical-indicators.js";

/**
 * Every catalog item, in the order the model's prompt lists them. Append new items at the end:
 * reordering changes the prompt's bytes and invalidates the provider's cache.
 */
export const CATALOG_ITEMS: readonly CatalogItem[] = [
  pedagogicalIndicators,
  monthlyRevenue,
  demandaPorEstagio,
  frequenciaTurma,
  frequenciaSemanal,
  composicaoSaude,
  coberturaIndicadores,
  retencaoSemestral,
  receitaAnual,
  meiosPagamento,
  saldoVencido,
  atrasoPorFaixa,
  parcelasVencidas,
  posicaoRecebiveis,
  conversaoLeads,
  matriculasLeads,
  contratosFechados,
  ocupacaoTurmas,
  filaEVagas,
  perdasPeriodo,
  continuidadeAnual,
  alunosPorIdade,
  movimentoEscolar,
  pendenciasEscola,
  aulasSemRegistro,
  resumoAdministrativo,
  usoEstagios,
  horasProgramadas,
  propostasSemestre,
  vagasTurmas,
  indicadoresDocente,
  recebiveisPagador,
  cargaDocente,
  pagamentoContratos,
  mediasTurma,
  ...expenseItems,
];
