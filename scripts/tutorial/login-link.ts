/**
 * Gera um link de entrada (magic link) para um usuário do tutorial sem enviar e-mail.
 *
 *   node --import tsx scripts/tutorial/login-link.ts tutorial.secretaria@lazuli.local
 *
 * Grava a verificação do Better Auth (token em texto, como a configuração atual guarda),
 * válida por dez minutos e consumida no primeiro uso. Só aceita os e-mails do tutorial.
 */
import { randomBytes } from "node:crypto";
import { stagingDatabase, TUTORIAL_ADMIN, TUTORIAL_TEACHER } from "./staging-guard.js";

const email = process.argv[2];
if (email !== TUTORIAL_ADMIN.email && email !== TUTORIAL_TEACHER.email)
  throw new Error("Informe um dos e-mails do tutorial.");

const database = stagingDatabase();
const token = randomBytes(24).toString("base64url");
await database.verification.create({
  data: {
    identifier: token,
    value: JSON.stringify({ email }),
    expiresAt: new Date(Date.now() + 10 * 60_000),
  },
});
const base = process.env.APP_URL ?? "https://staging.lazuli.fisklagarto.com.br";
console.log(`${base}/api/auth/magic-link/verify?token=${token}&callbackURL=%2F`);
await database.$disconnect();
