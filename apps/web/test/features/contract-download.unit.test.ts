import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { JSDOM } from "jsdom";
import type { StudentContractPreviewInput } from "@lazuli/domain";
import { downloadContract } from "../../src/features/students/profile/contract-download-logic.js";

type Options = Parameters<typeof downloadContract>[1];
const request = { contractId: "contract", studentId: "student" } as Options["request"];
const blankParty = {
  name: null,
  phone: null,
  address: null,
  cityState: null,
  cpf: null,
  birthDate: null,
  email: null,
};
const input: StudentContractPreviewInput = {
  student: blankParty,
  classLabel: null,
  contractualObservations: "",
  imageClause: null,
  contractingParty: null,
  stages: [],
  materialOffers: [],
  priorMaterialPayments: [],
  tuitionInstallmentsCents: null,
  materialInstallmentsCents: null,
  enrollmentFeeCents: null,
  nominalMonthlyCents: null,
  onTimeMonthlyCents: null,
  firstTuitionDueDate: null,
  issuedOn: null,
};

let calls: string[] = [];
const restore: (() => void)[] = [];

function replace(target: object, values: object): void {
  for (const [key, replacement] of Object.entries(Object.getOwnPropertyDescriptors(values))) {
    const previous = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { ...replacement, configurable: true });
    restore.push(() => {
      if (previous) Object.defineProperty(target, key, previous);
      else Reflect.deleteProperty(target, key);
    });
  }
}

function endpoint<Result>(
  name: string,
  result: Result,
): { mutate: () => Promise<Result>; query: () => Promise<Result> } {
  const call = (): Promise<Result> => {
    calls.push(name);
    return Promise.resolve(result);
  };
  return { mutate: call, query: call };
}

const client: Parameters<typeof downloadContract>[0] = {
  finance: {
    requestContractPreviewPdf: endpoint("request pdf", { id: "file" }),
    requestContractPreviewDocx: endpoint("request docx", { id: "file" }),
    contractPreviewPdfStatus: endpoint("status pdf", "ready" as const),
    contractPreviewDocxStatus: endpoint("status docx", "ready" as const),
  },
};

beforeEach(() => {
  calls = [];
  const { window } = new JSDOM("<body></body>");
  replace(globalThis, {
    document: window.document,
    fetch: (url: string) => {
      calls.push(url);
      const type = url.endsWith("pdf")
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      return Promise.resolve(new Response("file", { headers: { "Content-Type": type } }));
    },
    setTimeout: () => 0,
  });
  replace(URL, { createObjectURL: () => "about:blank", revokeObjectURL: () => {} });
  replace(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement) {
      calls.push(`save ${this.download}`);
    },
  });
  replace(window.HTMLIFrameElement.prototype, {
    contentWindow: { focus: () => {}, print: () => calls.push("print") },
  });
});
afterEach(() => {
  for (const undo of restore.splice(0).toReversed()) undo();
});

async function run(kind: Options["kind"]): Promise<string[]> {
  calls = [];
  const signal = new AbortController().signal;
  await downloadContract(client, { request, input, kind, signal });
  return calls;
}

void it("saves each format from its own request", async () => {
  for (const format of ["pdf", "docx"] as const) {
    const [requested, status, read, saved] = await run(format);
    assert.equal(requested, `request ${format}`);
    assert.equal(status, `status ${format}`);
    assert.equal(read, `/api/contract-previews/file?format=${format}`);
    assert.match(saved ?? "", new RegExp(`^save .*${format}$`, "u"));
  }
});

void it("prints the generated PDF without saving it, keeping a single frame", async () => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await run("print");
    assert.deepEqual(result, [
      "request pdf",
      "status pdf",
      "/api/contract-previews/file?format=pdf",
      "print",
    ]);
  }
  assert.equal(document.querySelectorAll("iframe").length, 1);
});
