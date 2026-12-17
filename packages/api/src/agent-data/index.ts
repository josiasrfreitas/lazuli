export { calendarMonths } from "./semantic/period.js";
export { facts, measures, type Fact, type FactMeasure } from "./semantic/facts/index.js";
export { rematricula } from "./semantic/facts/rematricula.js";
export { classAtDate, dimensions, type FactDimension } from "./semantic/dimensions.js";
export { terms, type Unit, type Aggregation } from "./semantic/definitions.js";
export type { FactRequest } from "./query/request.js";
export { validateFacts } from "./exposure/access.js";
export { formulaDescriptions, projectFacts } from "./exposure/local-view.js";
export { countExcludedStudents, readFacts, type OnAggregate } from "./query/compile.js";
export { parcela } from "./semantic/facts/parcela.js";
export { chamada } from "./semantic/facts/presenca.js";
export { matricula } from "./semantic/facts/matricula.js";
export {
  catalogSession,
  chatCatalog,
  createCatalogClientForRequest,
  type CatalogClient,
} from "../catalog/client.js";
export type { AppliedPeriod, ColumnType, JsonValue, Row } from "../catalog/definition.js";
export { listCatalog, type CatalogEntry, type CatalogListing } from "../catalog/listing.js";
export { catalogQueries } from "../catalog/router.js";
export {
  authorize,
  runCatalogKey,
  type CatalogResult,
  type CatalogSession,
  type DeniedClass,
} from "../catalog/run.js";
export { exportAccess, planExport } from "../catalog/export.js";
export { catalogExportSchema, type CatalogExportRequest } from "../catalog/spec.js";
export { readCatalogExport, type CatalogExportData } from "../catalog/generate.js";

export {
  receivables,
  requestSchema,
  type DatasetDefinition,
  type DatasetRequest,
} from "../catalog/datasets/receivables.js";
export { validateDataset, projectDataset } from "../catalog/dataset.js";
export { runDataset } from "../run-dataset.js";

export {
  modelView,
  type ModelView,
  type ColumnSummary,
  type ResultColumn,
} from "../catalog/shape.js";
export { createAnswer, validateAnswer } from "../catalog/model/answer.js";
export { BLOCK_LIMITS, filterRows, type Block, type Spec } from "../catalog/model/blocks.js";
export { instructionRules } from "../catalog/model/instructions.js";
export {
  listingForModel,
  queryTool,
  runQueryTool,
  type QueryOutputs,
} from "../catalog/model/query.js";
export { executeChatDataset, chatSchema } from "./adapters/chat-tool.js";
export { compactListing, factIndex, fixedItems } from "./discovery/model-index.js";
export { compileExpressions, type ExpressionFact, type Node } from "./query/expressions/index.js";
export { schoolDates, unavailableSubjects, type SchoolDates } from "./discovery/school.js";
export { canonical } from "./query/request.js";
