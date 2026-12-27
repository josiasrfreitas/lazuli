import { createStorage } from "./storage.js";
import { createGcsStorage } from "./gcs.js";
import { storageConfig } from "./config.js";

let instance: ReturnType<typeof createStorage> | undefined;

export function getStorage(): ReturnType<typeof createStorage> {
  if (instance) return instance;
  const options = storageConfig();
  instance = "provider" in options ? createGcsStorage(options) : createStorage(options);
  return instance;
}
