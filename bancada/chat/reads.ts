import { PROCEDURE_ACCESS_TABLE } from "../../packages/api/test/trpc/procedure-access.expected.js";
import { appRouter } from "../../packages/api/src/root.js";
import { missingCapability } from "../../packages/api/src/catalog/run.js";
import { zodSchema } from "../../packages/api/node_modules/ai/dist/index.js";
import type { StaffUser } from "../../packages/api/src/trpc/context.js";
const descriptions = `
studentAttendance status Situação da frequência do aluno
classRecords experimentalSessions Aulas experimentais
classRecords progress Andamento dos registros
classRecords pending Registros de aula pendentes
classRecords list Registros de aulas
classRecords detail Detalhe do registro
planning contexts Contextos do planejamento pedagógico
planning detail Planejamento por etapa
planning history Histórico dos planos
teachingPrograms directory Programas de ensino
teachingPrograms detail Detalhe de programa
teachingPrograms catalog Estágios, livros e trilhas
semesterOrganization caseHistory Histórico do caso
semesterOrganization caseFinance Financeiro do caso
semesterOrganization undatedIntakes Entradas sem data
semesterOrganization studentIntent Intenção de rematrícula
semesterOrganization semesters Semestres
semesterOrganization detail Organização de turmas
semesterOrganization students Alunos da organização
semesterOrganization student Colocação de aluno
semesterOrganization history Histórico de organização
students healthBatch Saúde pedagógica de vários alunos
students health Acompanhamento individual
students agenda Agenda de aluno
students pendingActions Ações pendentes de aluno
students intakeOptions Opções de entrada
students listFilterOptions Filtros disponíveis de alunos
students list Alunos, situação e turma
students pedagogy Pedagógico do aluno
students pedagogyCards Cartões pedagógicos
students attendanceHistory Histórico de frequência
students byId Ficha do aluno
students search Localizar aluno
classes generation Situação da geração de aulas
classes sessions Aulas de uma turma
classes list Turmas, horários, professor, ocupação e vagas
classes openSeats Resumo de vagas regulares do semestre
classes byId Ficha da turma
classes rosterAverages Médias de nota e presença
classes roster Alunos da turma
classes actions Histórico de matrículas
classes formOptions Professores, estágios e semestres disponíveis
teachers listScores Indicadores dos docentes
teachers metrics Métricas do professor
teachers classes Turmas de professor
teachers options Docentes disponíveis
teachers directory Diretório docente e turmas atuais
teachers agenda Grade recorrente de professor
teachers week Semana de professor
teachers uncovered Aulas sem cobertura
admissions visitCalendar Calendário de visitas
admissions stages Estágios de admissão
admissions placementCalendar Agenda de nivelamento
admissions guests Visitantes
admissions list Interessados e fila de espera
admissions byId Ficha do interessado
admissions matches Turmas compatíveis com interessado
admissions meetings Encontros de admissão
calendar.academic year Calendário, semestres, fechamentos, eventos e interrupções
enrollment searchCandidates Candidatos à matrícula
enrollment pausedSearch Matrículas pausadas
attendance sessionRoster Chamada e reposições da aula
attendance sessionRates Taxas da aula
attendance enrollmentSemesterPercent Presença semestral
appointments academicDay Dia letivo ou fechado
appointments forStudent Agendamentos do aluno
appointments list Compromissos agendados
appointments detail Detalhe do compromisso
appointments student Opções do aluno
appointments availability Horários disponíveis
appointments destinations Destinos de reposição
appointments absences Faltas
assessments classes Turmas avaliadas
assessments byProgress Avaliação por progresso
assessments student Avaliações de aluno
assessments class Avaliações da turma
occurrences pendingForClass Ocorrências pendentes da turma
occurrences recentForClass Ocorrências recentes da turma
occurrences list Ocorrências
occurrences byId Detalhe de ocorrência
occurrences forStudent Ocorrências de aluno
occurrences sessions Aulas de ocorrências
occurrences roster Participantes da ocorrência
interventions list Intervenções
interventions byId Detalhe da intervenção
interventions staff Equipe de intervenções
interventions formOptions Opções de intervenção
activity list Atividade administrativa
activity actors Autores de atividades
finance expenseReasons Motivos de despesa
finance suppliers Fornecedores
finance expenseFilterOptions Opções de despesa
finance expenseMonths Despesas por mês
finance expenseCategories Despesas por categoria
finance payablesPosition Posição de contas a pagar
finance largestExpenses Maiores despesas
finance expenseRevenue Despesas e receitas
finance moneySeries Série financeira
finance upcoming Próximos vencimentos
finance expenses Despesas
finance payables Contas a pagar
finance supplierPaymentHistory Histórico de pagamento ao fornecedor
finance contractInstallments Parcelas do contrato
finance installmentPayments Pagamentos da parcela
finance studentPayments Pagamentos do aluno
finance paymentMethods Formas de pagamento
finance renewalTerms Condições de renovação
finance treatmentInstallments Parcelas de negociação
finance treatmentHistory Histórico de negociação
finance studentBooks Livros do aluno
finance studentMaterials Materiais do aluno
finance studentSummary Financeiro do aluno
finance analytics Indicadores financeiros
finance contractClosings Assinaturas de contratos por agreedOn. Para vencimento use contratos.
finance readMaterialPrice Preço do material
finance readContract Detalhe do contrato
finance contractMaterialOptions Materiais para contrato
finance listContracts Vigência sobreposta ao intervalo. Para vencimento use contratos.
finance searchContractParties Alunos e pagadores
finance readContractOffer Oferta de contrato
finance receivablesSnapshot Posição de recebíveis
finance overdueList Lista em atraso
finance installments Parcelas a receber ou pagas
dashboard pedagogicalPeriods Períodos pedagógicos
dashboard pedagogicalRetention Retenção pedagógica
dashboard pedagogicalRetentionTeachers Docentes de retenção
dashboard pedagogicalDemand Demanda pedagógica
dashboard pedagogicalIndicators Indicadores pedagógicos
dashboard overdueStudents Alunos com dívida vencida por contrato
dashboard weeklyAttendance Frequência semanal
dashboard classTickets Ticket por turma
dashboard leadOrigins Origem dos interessados
dashboard leadPerformance Conversão de interessados
dashboard enrollmentProduction Produção de matrículas
dashboard schoolRetention Retenção da escola
dashboard teachingActivity Atividade docente
dashboard receiptTypes Tipos de recebimento
dashboard placementDemand Demanda de colocação
dashboard reenrollment Rematrículas
dashboard activeStudents Série de matrículas ativas
dashboard home Resumo do Início
dashboard studentAges Idades de alunos
dashboard activeStudentCount Alunos ativos agora
dashboard pendingWork Trabalho pendente
dashboard pending Pendências do Início
dashboard pendingLessons Aulas pendentes
dashboard pendingLessonSummaries Resumo de aulas pendentes
dashboard pendingLessonPage Página de aulas pendentes
dashboard overdueContracts Contratos em atraso
dashboard business Negócios
dashboard adminMetrics Métricas administrativas`;
const access = new Map(
  PROCEDURE_ACCESS_TABLE.trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .map((parts) => [parts[0], parts]),
);
export const procedures = new Map(Object.entries(appRouter._def.procedures));
export function listing(staffUser: StaffUser) {
  const list = new Map<string, string>();
  for (const line of descriptions.trim().split("\n")) {
    const [module, query, ...description] = line.split(" ");
    const path = module + "." + query;
    const row = access.get(path);
    if (!row || procedures.get(path)?._def.type !== "query")
      throw Error("Consulta não registrada: " + path);
    const capabilities =
      row[8].includes("capability-part") || row[9] === "-" ? [] : row[9].split(",");
    if (!missingCapability({ client: "chat", staffUser }, capabilities as never))
      list.set(path, description.join(" "));
  }
  return list;
}
export function schema(path: string) {
  const parser = procedures.get(path)?._def.inputs[0];
  return parser ? zodSchema(parser as never).jsonSchema : { type: "object", properties: {} };
}
