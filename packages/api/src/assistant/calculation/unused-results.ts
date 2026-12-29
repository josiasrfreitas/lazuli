export class UnusedResults extends Error {
  constructor(ids: string[]) {
    super(
      "Resultados fora do cálculo: " +
        ids.join(", ") +
        ". Faça uma chamada por resultado com um único id, use join para cruzar, totals para contas independentes ou SQL com UNION ALL para reunir linhas sem sobreposição. Para média conjunta, aplique AVG depois da união.",
    );
  }
}
