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
  assert.match(defaults, /lookupIdentifiersByTitle", true/);
  assert.match(pane, /doi-enhancer-auto-process/);
  assert.match(pane, /preference="extensions\.doi-literature-enhancer\.autoProcessNewItems"/);
  assert.match(pane, /preference="extensions\.doi-literature-enhancer\.lookupIdentifiersByTitle"/);
  assert.match(controller, /"autoProcessNewItems"/);
  assert.match(controller, /\["input", "change"\]/);
  assert.match(bootstrap, /DOIEnhancer\?\.shutdown\(\)/);
});

test("preference controls persist and reload checked and text values", () => {
  const source = fs.readFileSync(path.join(root, "content", "preferences.js"), "utf8");
  const store = new Map([
    ["extensions.doi-literature-enhancer.autoProcessNewItems", true],
    ["extensions.doi-literature-enhancer.email", ""]
  ]);

  function openPreferencePane() {
    const elements = new Map();
    const ids = [
      "doi-enhancer-auto-process",
      "doi-enhancer-overwrite",
      "doi-enhancer-title-lookup",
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
    for (const id of ids) {
      const listeners = new Map();
      elements.set(id, {
        checked: false,
        value: "",
        dataset: {},
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, listener) { listeners.set(name, listener); },
        dispatch(name) { listeners.get(name)?.(); }
      });
    }
    const context = {
      document: { getElementById: id => elements.get(id) || null },
      Zotero: {
        Prefs: {
          get: key => store.get(key),
          set: (key, value) => store.set(key, value)
        }
      }
    };
    vm.runInNewContext(source, context);
    context.DOIEnhancerPrefs.init();
    return elements;
  }

  const firstPane = openPreferencePane();
  firstPane.get("doi-enhancer-auto-process").checked = false;
  firstPane.get("doi-enhancer-auto-process").dispatch("command");
  firstPane.get("doi-enhancer-email").value = "reader@example.com";
  firstPane.get("doi-enhancer-email").dispatch("input");

  assert.equal(store.get("extensions.doi-literature-enhancer.autoProcessNewItems"), false);
  assert.equal(store.get("extensions.doi-literature-enhancer.email"), "reader@example.com");

  const reopenedPane = openPreferencePane();
  assert.equal(reopenedPane.get("doi-enhancer-auto-process").checked, false);
  assert.equal(reopenedPane.get("doi-enhancer-email").value, "reader@example.com");
  assert.equal(
    reopenedPane.get("doi-enhancer-email").attributes.preference,
    "extensions.doi-literature-enhancer.email"
  );
});

test("title fallback resolves and stores DOI and PMID for DOI-less items", async () => {
  const source = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");
  const core = require("../content/core.js");
  const context = {
    DOIEnhancer: null,
    DOIEnhancerCore: core,
    DOIChromeVerifier: {},
    Services: {},
    Zotero: { debug() {}, logError() {} }
  };
  vm.runInNewContext(source, context);
  const enhancer = context.DOIEnhancer;
  enhancer.pref = name => name === "lookupIdentifiersByTitle";
  const title = "Peripherally acting anti-CGRP monoclonal antibodies attenuate cortical resting-state connectivity in migraine patients";
  enhancer.getJSON = async url => {
    if (url.includes("api.crossref.org")) {
      return { message: { items: [{
        DOI: "10.1177/03331024241313377",
        title: [title],
        issued: { "date-parts": [[2025]] }
      }] } };
    }
    return { resultList: { result: [{
      doi: "10.1177/03331024241313377",
      pmid: "39995155",
      title: title + ".",
      pubYear: "2025"
    }] } };
  };
  const fields = new Map([["title", title], ["date", "2025"], ["extra", ""]]);
  const item = {
    getField: field => fields.get(field) || "",
    setField: (field, value) => fields.set(field, value)
  };

  const match = await enhancer.lookupIdentifiersByTitle(item);
  assert.equal(match.doi, "10.1177/03331024241313377");
  assert.equal(match.pmid, "39995155");

  enhancer.fieldIsValid = (_item, field) => field === "DOI";
  enhancer.saveItem = async () => {};
  assert.equal(await enhancer.applyIdentifiers(item, match), true);
  assert.equal(fields.get("DOI"), "10.1177/03331024241313377");
  assert.equal(fields.get("extra"), "PMID: 39995155");
  assert.match(source, /PMID:" \+ pmid/);
  assert.match(source, /collectExternalResolvers\(\{ doi, pmid \}/);
});

test("PMID-only records query Europe PMC and Semantic Scholar for full text", async () => {
  const source = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");
  const context = {
    DOIEnhancer: null,
    DOIEnhancerCore: require("../content/core.js"),
    DOIChromeVerifier: {},
    Services: {},
    Zotero: { debug() {}, logError() {} }
  };
  vm.runInNewContext(source, context);
  const enhancer = context.DOIEnhancer;
  enhancer.pref = name => ["useEuropePMC", "useSemanticScholar"].includes(name);
  const requested = [];
  enhancer.getJSON = async url => {
    requested.push(url);
    if (url.includes("europepmc")) {
      return { resultList: { result: [{ pmcid: "PMC123456" }] } };
    }
    return {
      url: "https://www.semanticscholar.org/paper/test",
      openAccessPdf: { url: "https://example.org/pmid.pdf" }
    };
  };

  const resolvers = await enhancer.collectExternalResolvers({ doi: "", pmid: "39995155" }, null);
  assert.equal(requested.some(url => url.includes("EXT_ID%3A39995155")), true);
  assert.equal(requested.some(url => url.includes("PMID:39995155")), true);
  assert.equal(resolvers.some(resolver => resolver.url === "https://example.org/pmid.pdf"), true);
  assert.equal(
    resolvers.some(resolver => resolver.url === "https://pmc.ncbi.nlm.nih.gov/articles/PMC123456/pdf/"),
    true
  );
});

test("manual context-menu processing and the full preference pane remain available", () => {
  const source = fs.readFileSync(path.join(root, "content", "doi-enhancer.js"), "utf8");
  const pane = fs.readFileSync(path.join(root, "content", "preferences.xhtml"), "utf8");
  const controller = fs.readFileSync(path.join(root, "content", "preferences.js"), "utf8");
  const bootstrap = fs.readFileSync(path.join(root, "bootstrap.js"), "utf8");

  assert.match(source, /id = "doi-enhancer-item-menu"/);
  assert.match(source, /匹配标识符、完善信息并查找 PDF/);
  assert.match(source, /this\.runForSelection\(window\)/);
  assert.match(source, /id = "doi-enhancer-tools-menu"/);
  assert.match(bootstrap, /Zotero\.PreferencePanes\.register/);
  assert.match(bootstrap, /rootURI \+ "preferences\.xhtml"/);

  const expectedControls = [
    "doi-enhancer-auto-process",
    "doi-enhancer-overwrite",
    "doi-enhancer-title-lookup",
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
    }],
    [13, {
      deleted: false,
      isRegularItem: () => true,
      getField: field => field === "title" ? "A sufficiently specific title without a DOI" : ""
    }]
  ]);
  const context = {
    DOIEnhancer: null,
    DOIEnhancerCore: {
      normalizeDOI: value => String(value || "").toLowerCase(),
      normalizePMID: value => String(value || "").replace(/\D/g, ""),
      normalizeTitle: value => String(value || "").trim().toLowerCase()
    },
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
  observer.notify("add", "item", [11, 12, 13]);
  assert.equal(scheduled, 1);
  assert.deepEqual(Array.from(enhancer.autoQueue), [11, 12, 13]);

  const processed = [];
  enhancer.processItem = async item => {
    processed.push(item.getField("DOI"));
    return { metadataUpdated: true, pdfAdded: false, message: "ok" };
  };
  await enhancer.processAutoQueue();
  assert.deepEqual(processed, ["10.1000/auto", ""]);
  assert.equal(enhancer.running, false);

  enhancer.shutdown();
  assert.equal(unregisteredID, 77);
});
