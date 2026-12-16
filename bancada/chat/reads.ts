import { PROCEDURE_ACCESS_TABLE } from "../../packages/api/test/trpc/procedure-access.expected.js";
import { appRouter } from "../../packages/api/src/root.js";
import { missingCapability } from "../../packages/api/src/catalog/run.js";
import { zodSchema } from "../../packages/api/node_modules/ai/dist/index.js";
import type { StaffUser } from "../../packages/api/src/trpc/context.js";
const descriptions = `
studentAttendance status Situação de frequência individual, não chamada da turma
classRecords experimentalSessions Aula experimental pela data da aula entre from e to, não visita
classRecords progress Progresso de preenchimento dos registros, não presença
classRecords pending Aula com registro pendente, não falta de aluno
classRecords list Registro pela data da aula entre from e to, não pela edição
classRecords detail Ficha de um registro de aula
planning contexts Contexto disponível para planejar, não aula realizada
planning detail Plano de uma etapa, não execução
planning history Versão histórica do planejamento
teachingPrograms directory Programa de ensino cadastrado, não turma
teachingPrograms detail Ficha de um programa com suas etapas
teachingPrograms catalog Catálogo de estágios, livros e trilhas, sem ocupação
semesterOrganization caseHistory Evento no histórico de um caso de organização
semesterOrganization caseFinance Posição financeira do caso, não caixa da escola
semesterOrganization undatedIntakes Entrada sem data definida, não matrícula efetivada
semesterOrganization studentIntent Intenção de rematrícula individual, não contrato
semesterOrganization semesters Semestre cadastrado com datas letivas
semesterOrganization detail Quadro de organização do semestre escolhido, não grade realizada
semesterOrganization students Aluno na organização do semestre escolhido
semesterOrganization student Colocação individual no semestre escolhido
semesterOrganization history Histórico da organização, não histórico de presença
students healthBatch Saúde pedagógica por aluno selecionado
students health Indicadores pedagógicos individuais, não dados clínicos
students agenda Agenda individual por data de compromisso entre from e to
students pendingActions Pendência individual atual, não histórico
students intakeOptions Opção de entrada no período e janela de datas, não matrícula
students listFilterOptions Opções de filtro do cadastro, sem contagem
students list Aluno por situação atual. registeredFrom/To filtram cadastro, não entrada em turma
students pedagogy Ficha pedagógica individual, não financeiro
students pedagogyCards Cartões de acompanhamento individual
students attendanceHistory Histórico individual de frequência, não agenda futura
students byId Ficha cadastral individual
students search Aluno localizado pelo texto, não lista completa
classes generation Estado da geração de aulas, não aulas dadas
classes sessions Sessão datada de uma turma, não horário recorrente
classes list Turma dos semestres selecionados com horários e ocupação, não encontro semanal
classes openSeats Resumo de vagas regulares do semestre, não todas as modalidades
classes byId Ficha de uma turma, não lista de alunos
classes rosterAverages Médias da turma em nota e presença, não notas individuais
classes roster Matrícula na turma com entrada e saída, não aluno único na escola
classes actions Movimentação de matrícula na turma, não chamada
classes formOptions Opções de professor, estágio e semestre, não disponibilidade
teachers listScores Indicadores comparáveis por docente, não folha de pagamento
teachers metrics Resumo pedagógico de um docente
teachers classes Turma vinculada ao docente, não aula avulsa
teachers options Professor disponível para seleção na data, não aula agendada
teachers directory Docente cadastrado e turmas atuais
teachers agenda Grade semanal recorrente do professor, sem exceções de uma semana específica
teachers week Agenda datada do docente na semana de week, não grade recorrente
teachers uncovered Aula sem cobertura docente, não falta de aluno
admissions visitCalendar Agenda por data da visita entre from e through, não cadastro
admissions stages Estágio para admissão, não vaga
admissions placementCalendar Agenda por data de nivelamento entre from e through
admissions guests Visitante na data escolhida, não interessado único no funil
admissions list Interessado por situação atual. arrivedFrom usa chegada, fila indica alocação pendente
admissions byId Ficha individual do interessado, não matrícula
admissions matches Turma compatível na data, não vaga reservada
admissions meetings Encontro de admissão na data, não conversão
calendar.academic year Fechamento, semestre, evento ou interrupção do ano, não aula
enrollment searchCandidates Candidato disponível na data de entrada, não matrícula efetiva
enrollment pausedSearch Matrícula pausada encontrada, não cancelamento
attendance sessionRoster Aluno ou reposição na chamada de uma sessão
attendance sessionRates Taxas de uma aula, não frequência semestral
attendance enrollmentSemesterPercent Presença da matrícula no semestre, não chamada de uma aula
appointments academicDay Situação letiva da data, não agenda
appointments forStudent Agendamento de um aluno, não presença realizada
appointments list Compromisso pela data agendada entre from e through, não data de criação
appointments detail Ficha de um compromisso agendado
appointments student Opções de agendamento individual, não reserva
appointments availability Horário disponível na janela semanal, não compromisso marcado
appointments destinations Destino possível de reposição na janela de datas
appointments absences Falta pela data da aula entre from e through, não reposição realizada
assessments classes Turma para avaliação, não nota individual
assessments byProgress Avaliação ligada a um progresso pedagógico
assessments student Avaliação de um aluno, não média da turma
assessments class Avaliações da turma, não frequência
occurrences pendingForClass Ocorrência pendente da turma, não todas
occurrences recentForClass Ocorrência recente da turma, histórico parcial
occurrences list Ocorrência no intervalo from/to, não intervenção
occurrences byId Ficha de uma ocorrência
occurrences forStudent Ocorrência vinculada ao aluno
occurrences sessions Aula para registro de ocorrência, não ocorrência registrada
occurrences roster Participante elegível, não ocorrência confirmada
interventions list Intervenção pedagógica, não ocorrência
interventions byId Ficha de uma intervenção
interventions staff Integrante da equipe de intervenções
interventions formOptions Opções para intervenção, não ações registradas
activity list Ação administrativa pelo período de atividade, não data do fato escolar
activity actors Autor de atividade, não evento
finance expenseReasons Motivo cadastrado de despesa, não valor lançado
finance suppliers Fornecedor cadastrado, não despesa
finance expenseFilterOptions Opção de filtro de despesa, sem totais
finance expenseMonths Mês do ano com parcelas por vencimento e pagamentos por data de pagamento
finance expenseCategories Motivo de despesa por vencimento entre from e to, não caixa
finance payablesPosition Posição atual a pagar por prazo de vencimento, não pagamentos
finance largestExpenses Maiores despesas por vencimento entre from e to, lista limitada
finance expenseRevenue Mês do ano por data de pagamento e recebimento, não competência
finance moneySeries Série mensal financeira na janela de months, não lançamentos
finance upcoming Próximos vencimentos, não pagamentos realizados
finance expenses Despesa lançada, não parcela
finance payables Parcela a pagar por vencimento dueFrom/dueTo, não pagamento
finance supplierPaymentHistory Pagamento de uma parcela de fornecedor
finance contractInstallments Parcela de um pedido, não movimento de caixa
finance installmentPayments Pagamento vinculado à parcela
finance studentPayments Pagamento do aluno, não parcela em aberto
finance paymentMethods Forma de pagamento disponível, não recebimento
finance renewalTerms Condições de renovação do contrato, não renovação confirmada
finance treatmentInstallments Parcela vinculada à negociação do aluno
finance treatmentHistory Evento de negociação do aluno, não contrato novo
finance studentBooks Livro do aluno, não pagamento
finance studentMaterials Material do aluno, não recebimento
finance studentSummary Posição financeira individual, não movimento mensal
finance analytics Resumo financeiro anual, veja a data de cada série
finance contractClosings Contratos por mês do acordo agreedOn no ano, não término nem recebimento
finance readMaterialPrice Preço atual do material, não preço histórico pago
finance readContract Ficha de um contrato, não parcela
finance contractMaterialOptions Opção de material para contrato, não venda
finance listContracts Contrato com vigência sobreposta ao intervalo ou grupo se grouped. Para término use contratos
finance searchContractParties Pessoa candidata como aluno ou pagador, não contrato
finance readContractOffer Condições de oferta, não contrato assinado
finance receivablesSnapshot Posição atual de recebíveis, não caixa do período
finance overdueList Atrasos atuais, não histórico de inadimplência
finance installments Parcela por vencimento dueFrom/dueTo. grouped e overdue agrupam por pagador, overdue só vencidas
dashboard pedagogicalPeriods Período pedagógico disponível, não turma
dashboard pedagogicalRetention Retenção do período até through pelo grupo selecionado, não renovação contratual
dashboard pedagogicalRetentionTeachers Professor disponível no filtro de retenção, não desligamento
dashboard pedagogicalDemand Demanda por estágio no período, não capacidade
dashboard pedagogicalIndicators Indicadores do período por grupo, não ficha individual
dashboard overdueStudents Dívida vencida atual de aluno por contrato, não pagador único
dashboard weeklyAttendance Frequência por semana das aulas do ano, não agenda
dashboard classTickets Ticket por turma na referência escolhida, não parcela individual
dashboard leadOrigins Distribuição por origem do interessado, não matrícula
dashboard leadPerformance Conversão por ano e trimestre de chegada, não entrada
dashboard enrollmentProduction Matrículas por mês de entrada no ano, não cadastro
dashboard schoolRetention Continuidade escolar até through no ano, não vigência contratual
dashboard teachingActivity Atividade docente do ano, não jornada contratual
dashboard receiptTypes Recebimentos por tipo no ano, não vencimentos
dashboard placementDemand Demanda de alocação atual, não vagas
dashboard reenrollment Resumo de rematrículas, não contratos renovados
dashboard activeStudents Análises: alunos distintos com matrícula vigente no corte dentro do semestre, independentemente da situação cadastral
dashboard home Resumo do Início, não lista completa
dashboard studentAges Distribuição etária atual, não idade na matrícula
dashboard activeStudentCount Início: cadastros de aluno ACTIVE hoje, inclusive sem matrícula
dashboard pendingWork Resumo de pendências atuais, não histórico
dashboard pending Pendência do tipo e período escolhidos
dashboard pendingLessons Aula com registro pendente hoje, não ausência
dashboard pendingLessonSummaries Resumo de registros pendentes, não aula individual
dashboard pendingLessonPage Aula pendente por docente, não total de docentes
dashboard overdueContracts Contrato em atraso hoje, não fim contratual
dashboard business Resumo comercial atual, não lista de vendas
dashboard adminMetrics Indicadores administrativos atuais, não histórico`;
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
