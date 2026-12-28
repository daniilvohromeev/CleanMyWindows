// Run from the repository root after signing the final NSIS installer.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const { version } = JSON.parse(
  readFileSync("src-tauri/tauri.conf.json", "utf8"),
);
assert.equal(version, JSON.parse(readFileSync("package.json", "utf8")).version);
const channel = process.argv[2];
assert.ok(
  ["stable", "preview"].includes(channel),
  "Expected stable or preview",
);
const filename = "CleanMyWindows-Setup-x64.exe";
const signature = readFileSync("../" + filename + ".sig", "utf8").trim();
const signed = Buffer.from(signature, "base64").toString().split("\n")[2];
assert.ok(
  signed.startsWith("trusted comment: ") &&
    signed.split("\t").includes("version:" + version),
  "Use tauri signer sign --app-version with the release version",
);
const url =
  "https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v" +
  version +
  "/" +
  filename;
// A version without release copy intentionally has no description.
const release = JSON.parse(readFileSync("packaging/changes.json", "utf8"))[
  version
];
const details = {};
if (release) {
  assert.ok(
    Number.isFinite(Date.parse(release.published)),
    "Expected a release date",
  );
  details.pub_date = new Date(release.published).toISOString();
  const lines = ["ru", "en"].map((lang) => {
    const text = release[lang];
    assert.ok(
      typeof text === "string" &&
        text.trim().length &&
        text.length <= 480 &&
        !/[\r\n]/.test(text),
    );
    return "[" + lang + "] " + text.trim();
  });
  details.notes = lines.join("\n");
}
const feed =
  JSON.stringify(
    {
      version,
      ...details,
      platforms: { "windows-x86_64": { url, signature } },
    },
    null,
    2,
  ) + "\n";
writeFileSync("updates/" + channel + ".json", feed);
writeFileSync("../latest.json", feed);
