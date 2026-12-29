// Guard against accidentally restoring shell hand-offs in another feature.
// Runtime behavior and command parameters are also checked in desktop.mjs.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const text = (p) => readFileSync(p, "utf8");
const native = "src-tauri/src";
const forbidden =
  /ms-settings:|ms-windows-store:|(?:^|[^a-z])(?:taskmgr|explorer|cleanmgr|dfrgui|control|appwiz|regedit|mmc|perfmon|resmon|diskmgmt|services|taskschd|devmgmt)\.(?:exe|cpl|msc)\b|InvokeVerb\s*\(|rfd::FileDialog|(?:chrome|edge):\/\/settings\//i;
const oldRoutes =
  /["'](?:vendor_update|system_cleanup|launch|disk_show|launch_folder|cloud_folder|asset_folder|show_resource|app_open|file_folder)["']/;
function* files(p) {
  for (const entry of readdirSync(p, { withFileTypes: true })) {
    const path = join(p, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (
      /\.(rs|ps1|tsx?)$/.test(path) &&
      !/(?:^|\/)(?:tests|msi_test)\.rs$/.test(path)
    )
      yield path;
  }
}
const dictionary = ts.createSourceFile(
  "en.ts",
  text("src/en.ts"),
  ts.ScriptTarget.Latest,
);
const translations = new Set();
function keys(node) {
  if (ts.isPropertyAssignment(node)) translations.add(node.name.text);
  ts.forEachChild(node, keys);
}
keys(dictionary);
let count = 0;
for (const path of [...files(native), ...files("src")]) {
  const body = text(path);
  const production = path.endsWith(".rs")
    ? body.split("#[cfg(test)]\nmod tests")[0]
    : body;
  assert.doesNotMatch(production, forbidden, path);
  if (!path.endsWith(".rs") && !path.endsWith(".ps1")) {
    assert.doesNotMatch(body, oldRoutes, path);
    if (path === "src/en.ts") continue;
    const tree = ts.createSourceFile(path, body, ts.ScriptTarget.Latest);
    function labels(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "tr"
      ) {
        const source = node.arguments[0];
        if (source && ts.isStringLiteral(source) && /[а-яё]/i.test(source.text))
          assert.ok(
            translations.has(source.text.trim()),
            "Missing English translation in " + path + " " + source.text,
          );
      }
      ts.forEachChild(node, labels);
    }
    labels(tree);
  }
  count++;
}
const config = JSON.parse(text("src-tauri/tauri.conf.json"));
assert.equal(config.plugins.updater.windows.installMode, "quiet");
assert.equal(config.bundle.windows.nsis.installMode, "currentUser");
const bin = text(native + "/resources.rs");
for (const flag of [
  "SHERB_NOCONFIRMATION",
  "SHERB_NOPROGRESSUI",
  "SHERB_NOSOUND",
])
  assert.ok(bin.includes(flag));
assert.ok(text(native + "/recycle.rs").includes("FOF_NO_UI"));
const update = text(native + "/update-install.ps1");
assert.match(update, /ForceQuiet\s*=\s*\$true/);
assert.match(update, /AllowSourcePrompts\s*=\s*\$false/);
assert.doesNotMatch(update, /Restart-Computer|shutdown\.exe|AcceptAll/i);
console.log("PASS in-app routes and localized labels across", count, "sources");
