const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("manifest contains Zotero 10 install requirements", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "manifest.json"), "utf8"));
  const zotero = manifest.applications?.zotero;
  assert.equal(manifest.author, "DevlinXU");
  assert.equal(manifest.homepage_url, "https://github.com/devlinxu/zotero-doi-literature-enhancer");
  assert.equal(manifest.icons?.["48"], "icon48.png");
  assert.equal(zotero?.id, "doi-literature-enhancer@local.codex");
  assert.equal(zotero?.update_url, "https://raw.githubusercontent.com/devlinxu/zotero-doi-literature-enhancer/main/updates.json");
  assert.equal(zotero?.strict_min_version, "7.0");
  assert.equal(zotero?.strict_max_version, "10.0.*");
});
