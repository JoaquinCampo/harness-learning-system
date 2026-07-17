import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Parses trusted local JSON while converting malformed package metadata into an assertion failure. */
function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch (error) {
    assert.fail(`invalid ${label} JSON: ${String(error)}`);
  }
}

const manifest = parseJson(readFileSync(join(packageRoot, "package.json"), "utf8"), "manifest");

assert.deepEqual(
  manifest.dependencies ?? {},
  { zod: "4.4.3" },
  "production dependencies must remain closed",
);
assert.deepEqual(manifest.pi, { extensions: ["./src/extension/index.ts"] });
assert.equal(manifest.engines.node, ">=26.0.0 <27");

const packed = spawnSync("npm", ["pack", "--dry-run", "--json"], {
  cwd: packageRoot,
  encoding: "utf8",
  timeout: 120_000,
});
assert.equal(packed.error, undefined, String(packed.error));
assert.equal(packed.status, 0, packed.stderr);

const result = parseJson(packed.stdout, "npm pack");
assert.equal(result.length, 1);
const files = result[0].files.map((entry) => entry.path).sort();
assert.ok(files.includes("package.json"));
assert.ok(files.includes("src/extension/index.ts"));
assert.ok(files.includes("src/environment/runtime-capabilities.ts"));
const allowedRootFiles = new Set(["LICENSE", "README.md", "package.json"]);
assert.ok(
  files.every(
    (path) => allowedRootFiles.has(path) || path.startsWith("src/") || path.startsWith("dist/"),
  ),
);
assert.ok(files.every((path) => !path.startsWith("tests/") && !path.includes("node_modules")));

const sourceDirectory = join(packageRoot, "src");
const sourceFiles = readdirSync(sourceDirectory, { recursive: true })
  .filter((entry) => String(entry).endsWith(".ts"))
  .map((entry) => join(sourceDirectory, String(entry)));
const runtimeImports = [];
for (const sourceFile of sourceFiles) {
  const source = readFileSync(sourceFile, "utf8");
  for (const match of source.matchAll(/(?:from\s+|import\()(["'])([^"']+)\1/gu)) {
    const specifier = match[2];
    if (!specifier || specifier.startsWith("node:") || specifier.startsWith(".")) continue;
    if (specifier === "@earendil-works/pi-coding-agent") {
      assert.match(
        source,
        /import\s+type\s+\{\s*ExtensionAPI\s*\}\s+from\s+"@earendil-works\/pi-coding-agent"/u,
      );
      continue;
    }
    runtimeImports.push({ sourceFile, specifier });
  }
}
const runtimeSpecifiers = [...new Set(runtimeImports.map(({ specifier }) => specifier))].sort();
assert.deepEqual(
  runtimeSpecifiers,
  Object.keys(manifest.dependencies ?? {}).sort(),
  "source runtime imports must match declared production dependencies",
);

process.stdout.write(
  `${JSON.stringify({ packageRoot, files, productionDependencies: manifest.dependencies }, null, 2)}\n`,
);
