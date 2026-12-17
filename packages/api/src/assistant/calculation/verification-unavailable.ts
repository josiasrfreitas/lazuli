export class VerificationUnavailable extends Error {
  constructor() {
    super("Não consegui conferir este cálculo agora. Tente de novo.");
  }
}
