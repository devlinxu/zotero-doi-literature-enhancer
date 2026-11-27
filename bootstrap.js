var DOIEnhancer;
var DOIEnhancerCore;
var DOIChromeVerifier;

function log(message) {
  Zotero.debug("DOI 文献完善助手: " + message);
}

function install() {
  log("已安装");
}

async function startup({ id, version, rootURI }) {
  log("正在启动 " + version);

  Zotero.PreferencePanes.register({
    pluginID: id,
    src: rootURI + "preferences.xhtml",
    scripts: [rootURI + "preferences.js"]
  });

  // Keep runtime files at the XPI root. Some Windows-created ZIP archives can
  // be installed by Zotero while nested entries still fail to open through
  // the JAR protocol ("Error opening input stream"). Root entries are read
  // reliably by the same loader that loads bootstrap.js.
  Services.scriptloader.loadSubScript(rootURI + "core.js");
  Services.scriptloader.loadSubScript(rootURI + "chrome-verifier.js");
  Services.scriptloader.loadSubScript(rootURI + "doi-enhancer.js");
  DOIEnhancer.init({ id, version, rootURI });
  DOIEnhancer.addToAllWindows();
}

function onMainWindowLoad({ window }) {
  DOIEnhancer?.addToWindow(window);
}

function onMainWindowUnload({ window }) {
  DOIEnhancer?.removeFromWindow(window);
}

function shutdown() {
  log("正在关闭");
  DOIEnhancer?.shutdown();
  DOIChromeVerifier?.cancelAll();
  DOIEnhancer = undefined;
  DOIEnhancerCore = undefined;
  DOIChromeVerifier = undefined;
}

function uninstall() {
  log("已卸载");
}
