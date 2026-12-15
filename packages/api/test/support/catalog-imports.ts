import { readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript6";

const ALLOWED_IMPORTS = new Set([
  "@trpc/server",
  "@lazuli/logging",
  "@lazuli/auth/capabilities",
  "@lazuli/domain",
  "@lazuli/validators",
  "../trpc/context.js",
  "../trpc/init.js",
  "../trpc/rbac.js",
  "../dashboard/router.js",
  "../finance/router.js",
  "../reports/artifact-access.js",
]);

const READ_ROUTERS = new Set([
  "../calendar/router.js",
  "../classes/router.js",
  "../semester-organization/router.js",
  "../teachers/router.js",
  "../teaching-programs/router.js",
]);

const DEFINITION_TYPES = new Set([
  "@lazuli/auth/capabilities",
  "../reports/artifact-access.js",
  "./reads.js",
]);

function allowedImport(node: ts.ImportDeclaration, relative: string): boolean {
  if (!node.importClause || !ts.isStringLiteral(node.moduleSpecifier)) return false;
  const specifier = node.moduleSpecifier.text;
  if (relative.startsWith("model/")) return modelImport(specifier, node.importClause.isTypeOnly);
  if (relative.startsWith("items/")) return specifier === "../definition.js";
  if (relative === "definition.ts")
    return node.importClause.isTypeOnly && DEFINITION_TYPES.has(specifier);
  return catalogImport(relative, specifier);
}

function catalogImport(relative: string, specifier: string): boolean {
  return (
    (relative === "reads.ts" && READ_ROUTERS.has(specifier)) ||
    ALLOWED_IMPORTS.has(specifier) ||
    (specifier.startsWith("./") && !specifier.split("/").includes(".."))
  );
}

function forbidden(node: ts.Node, relative: string): boolean {
  if (ts.isImportDeclaration(node)) return !allowedImport(node, relative);
  return (
    ts.isImportEqualsDeclaration(node) ||
    ts.isImportTypeNode(node) ||
    ts.isExportDeclaration(node) ||
    ts.isExportAssignment(node) ||
    node.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node) && node.text === "require")
  );
}

/** Inspect every nested expression, including dynamic imports inside item handlers. */
export function forbiddenImports(file: string, relative: string): string[] {
  const source = ts.createSourceFile(
    relative,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const problems: string[] = [];
  function visit(node: ts.Node): void {
    if (forbidden(node, relative.split(path.sep).join("/")))
      problems.push(`${relative}: ${node.getText(source)}`);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return problems;
}

function modelImport(specifier: string, typeOnly: boolean): boolean {
  return (
    specifier === "@lazuli/validators" ||
    specifier === "./blocks.js" ||
    specifier === "./query.js" ||
    (typeOnly &&
      ["../client.js", "../definition.js", "../listing.js", "../run.js", "../shape.js"].includes(
        specifier,
      ))
  );
}
