import path from "node:path";

/** Where the bench keeps what is too big, or too much of a draft, for the repository. */
export const FOLDER = process.env.LAPIS_CRIATIVO_DIR ?? "/mnt/data/lazuli-365/lapis-criativo";
export const DATA = path.join(FOLDER, "dados.json");
