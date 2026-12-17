export class UnusedResults extends Error {
  constructor(ids: string[]) {
    super(
      "Resultados fora do cálculo: " +
        ids.join(", ") +
        ". Faça uma chamada por resultado, use join para cruzar, totals para contas independentes ou SQL com UNION ALL para reunir linhas.",
    );
  }
}
