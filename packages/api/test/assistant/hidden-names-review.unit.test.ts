import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { lists } from "../support/name-lists.js";

/* What an independent review found. Every name here is invented. */
const contact = "[contato não localizado]";
const registered = ["Ana Carolina Lima", "Bruno Sampaio Wunsch", "Caio Prates"];
const people = (): Aliases =>
  new Aliases(
    createAliasBook(),
    new Map(registered.map((name) => [name, { name, kind: "ALUNO" as const }])),
  );
const masked = (text: string): string => people().protect(text, { lists }).text;
const locked = (text: string, word: string): void => {
  const { hidden } = people().protect(text, { lists });
  assert.ok(hidden.length > 0, text);
  assert.ok(
    hidden.every(({ releasable }) => !releasable),
    JSON.stringify(hidden),
  );
  assert.throws(() => people().protect(text, { lists, release: [word] }), /release_refused/u);
};

void it("keeps each code with its own person when a document follows a name", () => {
  const typed = ["Ana Carolina", "Bruno Sampaio", "Caio Prates"];
  for (const paper of ["cpf", "rg", "documento", "título", "certidão"])
    for (const number of ["15/12/2026", "12345", "123456"])
      for (const count of [2, 3]) {
        const school = people();
        const [first = "", ...others] = typed.slice(0, count);
        const text = [`${paper} da ${first} ${number}`, ...others].join(" e do ");
        const { text: output } = school.protect(text, { lists });
        const codes = output.match(/ALUNO_\d+/gu) ?? [];
        assert.deepEqual(
          codes.map((code) => school.personIds(code)),
          registered.slice(0, count).map((name) => [name]),
          `${text} => ${output}`,
        );
        assert.doesNotMatch(output, /[\u{10400}-\u{1044F}]/u);
      }
});

void it("never releases part of a registered name that is no common word", () => {
  locked("wunsch deve quanto?", "wunsch");
  locked("wunschzinho deve quanto?", "wunschzinho");
  locked("WUNSCH2 deve quanto?", "WUNSCH2");
  locked("jorge wunsch deve quanto?", "jorge wunsch");
  assert.match(people().protect("jorge deve", { lists, release: ["jorge"] }).text, /^jorge deve$/u);
});

void it("treats a street without a number and a spaced contact as what they are", () => {
  for (const text of [
    "avenida fernandes lima",
    "av fernandes lima",
    "av. doutor fernandes lima",
    "travessa jorge",
    "joana@ gmail . com",
    "joana @ gmail . com",
    "joana@ gmail",
  ]) {
    assert.equal(masked(text), contact, text);
    locked(text, text);
  }
  for (const [text, word] of [
    ["instagram joana_silva", "joana_silva"],
    ["insta é joana.silva", "joana.silva"],
    ["instagram: joanasilva", "joanasilva"],
  ] as const) {
    assert.equal(masked(text), text.replace(word, contact), text);
    locked(text, word);
  }
});

void it("hides a phone whatever separates or writes its digits", () => {
  for (const text of [
    "82,90000,1234",
    "82, 90000, 1234",
    "(82),90000,1234",
    "82_90000_1234",
    "82|90000|1234",
    "82 | 9 | 0000 | 1234",
    "82~90000~1234",
    "90000~1234",
    "+55_82_90000_1234",
    "82|3000|1234",
    [..."82900001234"].map((digit) => `${digit}\uFE0F\u20E3`).join(""),
    [..."82900001234"].map((digit) => `${digit}\uFE0F\u20E3`).join(" "),
    "٨٢ ٩٠٠٠٠ ١٢٣٤",
    "۸۲۹۰۰۰۰۱۲۳۴",
  ])
    assert.equal(masked(text), contact, text);
  for (const text of [
    "R$ 1.234,56, R$ 90.000,00",
    "1.500,00, 2.300,50, 90,00",
    "150,90, 200,75",
    "15/12/2026, 16/12/2026",
    "1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12",
    "10, 20, 30, 40, 50, 60",
    "1|2|3|4|5|6|7|8|9|10",
    "10|20|30|40|50",
    "150, 200, 350, 400",
    "10~20",
    "2024~2026",
    "2024, 2025, 2026",
    "25|2024|2025",
    "7,5, 8,0, 9,5, 10",
    "95000, 3000",
  ])
    assert.equal(masked(text), text);
});

void it("hides an unknown surname in capitals or after a feast", () => {
  assert.equal(masked("sobre o Caio Prates ZYLB hoje"), "sobre o ALUNO_001 TERMO_002 hoje");
  assert.equal(masked("sobre o Jorge ZYLB hoje"), "sobre o TERMO_001 hoje");
  assert.doesNotMatch(masked("semana do santo Zylber deve"), /zylber/iu);
  for (const text of ["semana de santa clara", "entrou em ZYLB hoje"])
    assert.equal(masked(text), text);
});

void it("writes a code the answer can read, whatever was glued to the name", () => {
  for (const [text, output] of [
    ["Jorge_Silva deve", "TERMO_001 deve"],
    ["Jorge_deve", "TERMO_001 deve"],
    ["deve_Jorge", "deve TERMO_001"],
    ["sobrenome Jorge_Silva", "sobrenome BUSCA_001 TERMO_002"],
  ] as const) {
    const school = people();
    const result = school.protect(text, { lists });
    assert.equal(result.text, output);
    assert.deepEqual(school.deliver(result.text).unknown, []);
    assert.match(school.deliver(result.text).text, /Jorge/u);
  }
});

void it("tells a code somebody typed from its own", () => {
  for (const [text, output] of [
    ["TERMO_001 e Jorge", "TERMO 001 e TERMO_001"],
    ["termo＿001 e Jorge", "termo 001 e TERMO_001"],
    ["ALUNO_001 e Ana Carolina", "ALUNO 001 e ALUNO_001"],
    ["PESSOA_NAO_LOCALIZADA_001 e Jorge", "PESSOA NAO LOCALIZADA 001 e TERMO_001"],
  ] as const)
    assert.equal(masked(text), output);
});

void it("passes the acronyms of the school, whatever stands before them", () => {
  for (const text of [
    "pagamento do PIX",
    "cadastro do CPF",
    "nota do TOEFL",
    "aluno TDAH",
    "aula do PPT",
    "turma do KIDS",
    "aluno PCD",
    "prova do ENEM",
    "nota do EAD",
    "boleto do FGTS",
  ])
    assert.equal(masked(text), text);
  assert.equal(masked("Jorge TDAH"), "TERMO_001 TDAH");
});

void it("leaves dates, amounts and grades in a row as they are", () => {
  for (const text of [
    "15/9/2026, 1500 reais",
    "15-9-2026, 1500 reais",
    "15.9.26, 1500 reais",
    "de 25, 900, 150, 200",
    "35, 900, 150, 200",
    "35, 95000, 3000",
    "35,95000,3000",
    "12 | 2500 | 3000",
    "45 | 2347 | 9512",
    "12; 2500; 3000",
    "7,5,9,8,7,6,9,8,7,6,8",
    "7|5|9|8|7|6|9|8|7|6",
    "8:00, 9:30, 14:00, 15:30",
    "12 * 350 * 3000",
  ])
    assert.equal(masked(text), text);
});

void it("does not take a street, a set or a sign for an address or a contact", () => {
  for (const text of [
    "rua clara e tem luz",
    "tv samsung",
    "tv da escola",
    "aula@ 20 reais",
    "aula @ 14h. hoje tem",
  ])
    assert.equal(masked(text), text);
});

void it("locks shortened streets and a page said after its owner", () => {
  for (const text of [
    "r. kauê zylber",
    "tv kauê zylber 12",
    "Edf. Kauê Zylber",
    "R. Kauê Zylber",
  ]) {
    assert.equal(masked(text), contact, text);
    locked(text, text);
  }
  const page = "o instagram da Ana Carolina é joana_silva22";
  assert.equal(masked(page), `o instagram da ALUNO_001 é ${contact}`);
  // The initial of somebody is no street.
  assert.equal(masked("jorge r. zylber deve"), "TERMO_001 r. TERMO_002 deve");
});

void it("hides a phone with the other signs", () => {
  for (const text of [
    "82;90000;1234",
    "82:90000:1234",
    "82*90000*1234",
    "82; 90000; 1234",
    "82 3000, 1234",
    "(82) 3000; 1234",
  ])
    assert.equal(masked(text), contact, text);
  assert.equal(masked("whatsapp 82, 90000, 1500"), `whatsapp ${contact}`);
  assert.equal(masked("whatsapp 8,2,9,0,0,0,0,1,2,3,4"), `whatsapp ${contact}`);
});

void it("hides a surname in capitals that owes or has kin, and a name that is no saint", () => {
  assert.equal(masked("o KWAN deve"), "o TERMO_001 deve");
  assert.equal(masked("a mãe do KWAN"), "a mãe do TERMO_001");
  assert.equal(masked("aluno do KWAN"), "aluno do KWAN");
  assert.equal(masked("semana de santo Kauê"), "semana de santo TERMO_001");
  assert.equal(masked("semana de santo antônio"), "semana de santo antônio");
});

void it("reads hostile separators quickly", () => {
  for (const text of [
    "8,".repeat(500),
    "8 | ".repeat(250),
    "82_".repeat(333),
    "a@ ".repeat(333),
    "a @ ".repeat(250),
    "instagram ".repeat(100),
    "insta a.".repeat(125),
    "av ".repeat(333),
    "avenida jorge ".repeat(71),
    "TERMO_".repeat(166),
    "TERMO_1".repeat(142),
    "_".repeat(1000),
    "título Ana Carolina ".repeat(50),
    "semana do santo ".repeat(62),
    "9\uFE0F\u20E3".repeat(333),
  ]) {
    const start = performance.now();
    masked(text);
    assert.ok(performance.now() - start < 1000, text.slice(0, 12));
  }
});
