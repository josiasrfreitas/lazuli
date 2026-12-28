import { createLists } from "../../src/assistant/names/lists.js";

/* A tiny stand-in for the lists, which are built outside the repository. */
const vocabulary =
  "escreve uma mensagem sobre o saiu hoje de forma deve aula mais conta veio alta horta pagou liga " +
  "rua escola identidade quanto entrou em sem notas finais nascidos entre data nascimento tem luz passaporte final saldo quantas reais semana santo santa avenida travessa instagram sobrenome pagamento termo antonio chuva pessoa localizada " +
  "mostre as turmas por semestre";
export const lists = createLists({
  vocabulary: new Map(vocabulary.split(" ").map((word) => [word, 9000])),
  first: new Map([
    ["clara", 400_000],
    ["ana", 3_000_000],
    ["kaue", 90_000],
    ["antonio", 2_000],
    ["rosa", 300_000],
  ]),
  last: new Map([
    ["dias", 900_000],
    ["prates", 20_000],
    ["horta", 2000],
    ["luz", 12_000],
  ]),
});
