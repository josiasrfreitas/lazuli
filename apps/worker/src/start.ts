// Initialize telemetry before loading application modules, only in the worker's main thread.
import "./instrumentation.js";

await import("./index.js");
