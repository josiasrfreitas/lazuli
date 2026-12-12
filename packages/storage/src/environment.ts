import { createStorage } from "./storage.js";
import { storageConfig } from "./config.js";

let instance: ReturnType<typeof createStorage> | undefined;

export function getStorage(): ReturnType<typeof createStorage> {
  instance ??= createStorage(storageConfig());
  return instance;
}
