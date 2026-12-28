type Place =
  | "cobranca"
  | "escolherTurma"
  | "livro"
  | "matricula"
  | "material"
  | "novaMatricula"
  | "renovarContrato"
  | "voltar";

/** The student's finance page, already on a charge or an enrollment, and with the way back. */
export function financeLink(studentId: string, place: Partial<Record<Place, string>>): string {
  const params = new URLSearchParams({ secao: "financeiro", ...place });
  return `/alunos/${studentId}?${params.toString()}`;
}
