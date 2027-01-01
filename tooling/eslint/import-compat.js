import path from "node:path";
import { fileURLToPath, URL } from "node:url";

import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import { importX } from "eslint-plugin-import-x";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));

function isInside(directory, filename) {
  const relative = path.relative(path.resolve(repositoryRoot, directory), filename);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * The original rule turns every target into an absolute path, which hides a leading "!". Here
 * "!./folder" exempts the files inside that folder from its own zone, and from no other.
 */
function zonesFor(filename, zones) {
  return zones.flatMap((zone) => {
    const targets = [zone.target].flat();
    const exempt = targets.filter((target) => target.startsWith("!"));
    if (exempt.some((target) => isInside(target.slice(1), filename))) return [];
    return [{ ...zone, target: targets.filter((target) => !target.startsWith("!")) }];
  });
}

function compatibleRule(name) {
  const rule = importX.rules[name];
  return {
    ...rule,
    create(context) {
      const resolver = createTypeScriptImportResolver({
        project: path.join(context.cwd, "tsconfig.json"),
      });
      const adapted = new Proxy(context, {
        get(target, property) {
          if (property === "settings")
            return { ...target.settings, "import-x/resolver-next": [resolver] };
          if (property === "options" && name === "no-restricted-paths") {
            const [options] = target.options;
            const zones = zonesFor(target.physicalFilename, options.zones);
            return [{ ...options, zones, basePath: repositoryRoot }];
          }
          return Reflect.get(target, property);
        },
      });
      return rule.create(adapted);
    },
  };
}

export default {
  rules: {
    "no-cycle": compatibleRule("no-cycle"),
    "no-restricted-paths": compatibleRule("no-restricted-paths"),
  },
};
