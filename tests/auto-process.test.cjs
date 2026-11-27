const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

test("new imported regular items are observed and queued automatically", () => {
  const source = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");
  assert.match(source, /Zotero\.Notifier\.registerObserver/);
  assert.match(source, /event !== "add"/);
  assert.match(source, /item\.isRegularItem\?\.\(\)/);
  assert.match(source, /processAutoQueue/);
  assert.match(source, /Zotero\.Notifier\.unregisterObserver/);
});

test("automatic processing is enabled by default and exposed in preferences", () => {
  const defaults = fs.readFileSync(path.join(root, "prefs.js"), "utf8");
  const pane = fs.readFileSync(path.join(root, "content", "preferences.xhtml"), "utf8");
  const controller = fs.readFileSync(path.join(root, "content", "preferences.js"), "utf8");
  const bootstrap = fs.readFileSync(path.join(root, "bootstrap.js"), "utf8");
  assert.match(defaults, /autoProcessNewItems", true/);
  assert.match(pane, /doi-enhancer-auto-process/);
  assert.match(controller, /"autoProcessNewItems"/);
  assert.match(bootstrap, /DOIEnhancer\?\.shutdown\(\)/);
});

test("manual context-menu processing and the full preference pane remain available", () => {
  const source = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");
  const pane = fs.readFileSync(path.join(root, "content", "preferences.xhtml"), "utf8");
  const controller = fs.readFileSync(path.join(root, "content", "preferences.js"), "utf8");
  const bootstrap = fs.readFileSync(path.join(root, "bootstrap.js"), "utf8");

  assert.match(source, /id = "doi-enhancer-item-menu"/);
  assert.match(source, /依据 DOI 完善信息并查找 PDF/);
  assert.match(source, /this\.runForSelection\(window\)/);
  assert.match(source, /id = "doi-enhancer-tools-menu"/);
  assert.match(bootstrap, /Zotero\.PreferencePanes\.register/);
  assert.match(bootstrap, /rootURI \+ "preferences\.xhtml"/);

  const expectedControls = [
    "doi-enhancer-auto-process",
    "doi-enhancer-overwrite",
    "doi-enhancer-skip-existing",
    "doi-enhancer-manual-cloudflare",
    "doi-enhancer-openalex",
    "doi-enhancer-openalex-key",
    "doi-enhancer-unpaywall",
    "doi-enhancer-europepmc",
    "doi-enhancer-semanticscholar",
    "doi-enhancer-doaj",
    "doi-enhancer-email"
  ];
  for (const id of expectedControls) {
    assert.match(pane, new RegExp(`id="${id}"`));
    assert.match(controller, new RegExp(`"${id}"`));
  }
});

test("Zotero add notifications process DOI records but ignore added attachments", async () => {
  const source = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");
  let observer = null;
  let unregisteredID = null;
  const items = new Map([
    [11, {
      deleted: false,
      isRegularItem: () => true,
      getField: field => field === "DOI" ? "10.1000/auto" : field === "title" ? "Auto item" : ""
    }],
    [12, {
      deleted: false,
      isRegularItem: () => false,
      getField: () => ""
    }]
  ]);
  const context = {
    DOIEnhancer: null,
    DOIEnhancerCore: { normalizeDOI: value => String(value || "").toLowerCase() },
    DOIChromeVerifier: {},
    Services: {},
    Zotero: {
      debug() {},
      logError(error) { throw error; },
      Prefs: {
        get(key) { return key.endsWith("autoProcessNewItems") ? true : undefined; }
      },
      Notifier: {
        registerObserver(value) { observer = value; return 77; },
        unregisterObserver(id) { unregisteredID = id; }
      },
      Promise: { delay: () => Promise.resolve() },
      Items: { getAsync: async id => items.get(id) },
      getMainWindow: () => null,
      getMainWindows: () => []
    }
  };
  vm.runInNewContext(source, context);
  const enhancer = context.DOIEnhancer;
  enhancer.init({ id: "test", version: "0", rootURI: "" });
  assert.equal(observer, enhancer);

  let scheduled = 0;
  enhancer.scheduleAutoProcessing = () => { scheduled++; };
  observer.notify("add", "item", [11, 12]);
  assert.equal(scheduled, 1);
  assert.deepEqual(Array.from(enhancer.autoQueue), [11, 12]);

  const processed = [];
  enhancer.processItem = async item => {
    processed.push(item.getField("DOI"));
    return { metadataUpdated: true, pdfAdded: false, message: "ok" };
  };
  await enhancer.processAutoQueue();
  assert.deepEqual(processed, ["10.1000/auto"]);
  assert.equal(enhancer.running, false);

  enhancer.shutdown();
  assert.equal(unregisteredID, 77);
});
