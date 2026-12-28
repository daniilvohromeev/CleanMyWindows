// Exercise a real console executable using disposable data only. With no
// launcher, run the binary passed as the last argument directly on Windows.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  realpathSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join, basename } from "node:path";
const params = process.argv.slice(2);
const binary =
  params.pop() ??
  resolve(
    "src-tauri/target/release",
    process.platform === "win32"
      ? "cleanmywindows-cli.exe"
      : "cleanmywindows-cli",
  );
const hostRoot = process.env.CMW_DRIVE_C;
const fixture = realpathSync(
  mkdtempSync(join(hostRoot || tmpdir(), "cmw-terminal-")),
);
const root = hostRoot ? "C:\\" + basename(fixture) : fixture;
const file = (name, text) => writeFileSync(join(fixture, name), text);
function run(args, code = 0) {
  const [cmd, ...values] = [...params, binary, ...args];
  const result = spawnSync(cmd, values, {
    encoding: "utf8",
    timeout: 30000,
    input: "",
  });
  assert.equal(
    result.status,
    code,
    [result.stderr, result.error, result.stdout?.slice(0, 320)].join(" "),
  );
  return result.stdout.trim();
}
const data = (...args) => JSON.parse(run([...args, "--json"]));
try {
  file("Тест 1.txt", "abc");
  file("Document.txt", "def");
  const version = JSON.parse(readFileSync("package.json", "utf8")).version;
  assert.equal(data("--version").version, version);
  assert.equal(data("settings").telemetry, false);
  const files = data("scan", "--folder", root);
  assert.equal(files.entries, 2);
  assert.equal(files.bytes, 6);
  assert.equal(files.partial, false);
  assert.ok(files.plan.report.files.some((f) => f.path.endsWith("Тест 1.txt")));
  const tree = data("disk", root);
  assert.equal(tree.page.current.files, files.entries);
  assert.equal(tree.page.current.bytes, files.bytes);
  file("package.json", "{}");
  mkdirSync(join(fixture, "node_modules/.cache/webpack"), { recursive: true });
  file("node_modules/.cache/webpack/index.pack.gz", "fixture");
  file("node_modules/.cache/webpack/config.json", "{}");
  const project = data("project", root);
  assert.deepEqual(project.plan.manifests, ["package.json"]);
  assert.equal(project.entries, 1);
  assert.equal(project.plan.inventory.rows[0].name, "index.pack.gz");
  assert.match(
    run(["project", root, "--apply", "--lang", "en"], 64),
    /interactive terminal/,
  );
  assert.match(
    run(["--lang", "ru", "clean", "--force"], 64),
    /Проверьте параметры/,
  );
  assert.equal(JSON.parse(run(["bin", "--json", "--apply"], 64)).exit, 64);
  assert.equal(
    readFileSync(
      join(fixture, "node_modules/.cache/webpack/index.pack.gz"),
      "utf8",
    ),
    "fixture",
  );
  console.log(
    "CLI " +
      version +
      " PASS  folder, UTF-8, tree, project, confirmation, JSON and exit status",
  );
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
