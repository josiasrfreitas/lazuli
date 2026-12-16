// Compact schema for the broad reads. No live values or personal identifiers here.
const definitions = `
lista_agendamentos data:d mes:t dia_semana:t hora:t turno:t fim:t agendamento:t aluno:t professor:t matricula:t aula:t tipo:t situacao:t formato:t previstos_min:n realizados_min:n atrasado:b
lista_aulas data:d mes:t dia_semana:t hora:t turno:t hora_grade:t alterada:b fim:t horas:n aula:t turma:t semestre:t estagio:t trilha:t professor:t titular:t substituto:t realizada:b chamada_confirmada:b chamada_pendente:b
lista_presencas data:d mes:t dia_semana:t hora:t turno:t aluno:t matricula:t turma:t aula:t situacao:t presente:b
lista_notas data:d mes:t dia_semana:t aluno:t avaliacao:t turma:t estagio:t trilha:t bloco:t prova:t nota:n
lista_reposicoes data:d mes:t dia_semana:t hora:t turno:t aluno:t turma:t aula:t matricula:t minutos_perdidos:n minutos_repostos:n minutos_agendados:n minutos_livres:n minutos_por_realizar:n
lista_saidas data:d mes:t dia_semana:t pagamento:t parcela:t fornecedor:t despesa:t vencimento:d metodo:t valor_reais:n
lista_recebimentos data:d mes:t dia_semana:t pagamento:t pagador:t metodo:t valor_reais:n taxa_reais:n liquido_reais:n estorno_reais:n
lista_parcelas data:d mes:t dia_semana:t vencimento:d parcela:t contrato:t pedido:t numero:n tipo:t pagador:t aluno:t beneficiarios:n original_reais:n liquido_reais:n desconto_reais:n pago_reais:n saldo_reais:n situacao:t dias_atraso:n quitacao:d
lista_pagamentos data:d mes:t dia_semana:t pagamento:t pagador:t parcela:t contrato:t tipo:t metodo:t original_reais:n estorno_reais:n valor_reais:n
lista_despesas data:d mes:t dia_semana:t vencimento:d despesa:t parcela:t fornecedor:t categoria:t competencia:d valor_reais:n pago_reais:n saldo_reais:n
lista_contratos data:d mes:t dia_semana:t contrato:t aluno:t pagador:t inicio:d fim:d situacao:t mensalidade_reais:n material_reais:n parcelas:n
lista_matriculas data:d mes:t dia_semana:t entrada:d saida:d motivo:t transferencia:b matricula:t aluno:t turma:t semestre:t ocupa_vaga:b
lista_alunos data:d mes:t dia_semana:t aluno:t idade:n responsavel:t situacao:t matricula:t turma:t entrada:d estagio:t
lista_turmas data:d mes:t dia_semana:t turma:t semestre:t professor:t estagio:t nivel:t trilha:t situacao:t capacidade:n alunos:n vagas:n tipo:t formato:t
lista_horarios data:d mes:t dia_semana:t turma:t semestre:t professor:t estagio:t nivel:t trilha:t situacao:t capacidade:n alunos:n vagas:n tipo:t formato:t dia:t hora:t turno:t fim:t
lista_professores data:d mes:t dia_semana:t professor:t turmas:n horas_semanais:n
lista_rematriculas data:d mes:t dia_semana:t aluno:t turma:t semestre:t situacao:t estagio_destino:t confirmacao:d
lista_interessados data:d mes:t dia_semana:t interessado:t aluno:t matricula:t idade:n situacao:t interesse:t origem:t tipo:t formato:t estagio:t fila:t na_fila:b fila_desde:d
lista_visitas data:d mes:t dia_semana:t hora:t turno:t fim:t visita:t interessado:t professor:t turma:t aula:t tipo:t situacao:t correcao:t estagio:t
lista_ocorrencias data:d mes:t dia_semana:t hora:t turno:t ocorrencia:t aluno:t aula:t turma:t situacao:t categoria:t
lista_intervencoes data:d mes:t dia_semana:t intervencao:t aluno:t colaborador:t
lista_acompanhamentos data:d mes:t dia_semana:t acompanhamento:t intervencao:t aluno:t colaborador:t
lista_materiais data:d mes:t dia_semana:t pedido:t contrato:t pagador:t aluno:t categoria:t metodo:t livros:n estagio:t valor_reais:n
lista_calendario data:d mes:t dia_semana:t fim:d tipo:t semestre:t
lista_pendencias data:d mes:t dia_semana:t tipo:t area:t pendencia:t aluno:t professor:t turma:t aula:t contrato:t agendamento:t interessado:t ocorrencia:t idade_dias:n
`;
export const columns: Record<string, Record<string, string>> = Object.fromEntries(
  definitions
    .trim()
    .split("\n")
    .map((line) => {
      const [name, ...fields] = line.split(" ");
      return [name, Object.fromEntries(fields.map((field) => field.split(":")))];
    }),
);

// Keep the actual join/filter keys identical in every read and derived table.
export const personColumn = (key: string) =>
  /^(?:r\d+_)?(?:aluno|professor|titular|substituto|pagador|responsavel|interessado|fornecedor|colaborador|contato)$/.test(
    key,
  );

const schemaOnly = new Set([
  "publicada_em",
  "recusada_em",
  "vencimento_anterior",
  "vencimento_acordado",
  "registro_com_chamada",
  "situacao_cadastro",
]);
export const indexed = (field: string) => !schemaOnly.has(field);
export function visibleRows<T extends Record<string, unknown>>(rows: T[]) {
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([field]) => indexed(field))),
  );
}
