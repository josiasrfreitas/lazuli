export class Busy extends Error {
  constructor() {
    super("Os cálculos estão ocupados. Tente novamente em instantes.");
  }
}
