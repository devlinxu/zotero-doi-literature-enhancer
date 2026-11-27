const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("Cloudflare verification uses a real Chromium CDP response capture", () => {
  const root = path.join(__dirname, "..");
  const script = fs.readFileSync(path.join(root, "content", "chrome-verifier.js"), "utf8");
  const enhancer = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");

  assert.match(script, /--remote-debugging-port=/);
  assert.match(script, /runwAsync\(/);
  assert.match(script, /"Fetch\.enable"/);
  assert.match(script, /"Fetch\.getResponseBody"/);
  assert.doesNotMatch(script, /IOUtils\.sys\.mjs/);
  assert.doesNotMatch(script, /hiddenDOMWindow/);
  assert.match(script, /readAPI\(globalThis, "IOUtils"\)/);
  assert.match(script, /readAPI\(mainWindow, "IOUtils"\)/);
  assert.match(enhancer, /DOIChromeVerifier\.acquire/);
  assert.match(enhancer, /Zotero\.Attachments\.importFromFile/);
  assert.doesNotMatch(enhancer, /verification\.xhtml/);
});

test("Chrome verifier recognizes and decodes PDF response bodies", () => {
  const verifier = require("../content/chrome-verifier.js");
  const io = {};
  const paths = {};
  assert.deepEqual(verifier.modules({ IOUtils: io, PathUtils: paths }), {
    IOUtils: io,
    PathUtils: paths
  });
  const bytes = new TextEncoder().encode("%PDF-1.7\nexample");
  assert.equal(verifier.isPDF(bytes), true);
  assert.equal(verifier.isPDF(new TextEncoder().encode("<html>blocked</html>")), false);

  const binary = Array.from(bytes, value => String.fromCharCode(value)).join("");
  const encoded = Buffer.from(binary, "binary").toString("base64");
  const decoded = verifier.decodeBody(globalThis, encoded, true);
  assert.deepEqual(Array.from(decoded), Array.from(bytes));
});
