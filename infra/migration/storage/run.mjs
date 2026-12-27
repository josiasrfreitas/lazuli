import { configuration, migrate } from "./migrate.mjs";
import { adapters } from "./cloud.mjs";

try {
  const config = configuration(process.env, process.argv.slice(2));
  const summary = await migrate(adapters(config), config.mode);
  process.stdout.write(`${JSON.stringify(summary)}\n`);
  if (!summary.ok) process.exitCode = 1;
} catch {
  // SDK messages, URLs, response headers and stack traces may expose object keys.
  process.stderr.write("Migração interrompida. Confira configuração, permissões e integridade.\n");
  process.exitCode = 1;
}
