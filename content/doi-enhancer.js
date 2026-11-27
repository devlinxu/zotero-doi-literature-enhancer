/* global Zotero, Services, DOIEnhancerCore, DOIChromeVerifier */
"use strict";

DOIEnhancer = {
  id: null,
  version: null,
  rootURI: null,
  initialized: false,
  running: false,
  stopped: false,
  notifierID: null,
  autoQueue: new Set(),
  autoRetryCounts: new Map(),
  autoScheduleToken: 0,
  windowState: new Map(),
  elementIDs: [
    "doi-enhancer-item-menu",
    "doi-enhancer-tools-menu",
    "doi-enhancer-item-separator"
  ],
  prefPrefix: "extensions.doi-literature-enhancer.",

  init({ id, version, rootURI }) {
    if (this.initialized) return;
    this.id = id;
    this.version = version;
    this.rootURI = rootURI;
    this.stopped = false;
    this.notifierID = Zotero.Notifier.registerObserver(
      this,
      ["item"],
      "doi-literature-enhancer-auto"
    );
    this.initialized = true;
    this.log("已监听新导入的文献记录");
  },

  log(message) {
    Zotero.debug("DOI 文献完善助手: " + message);
  },

  pref(name) {
    return Zotero.Prefs.get(this.prefPrefix + name, true);
  },

  addToWindow(window) {
    const doc = window.document;
    if (doc.getElementById("doi-enhancer-item-menu")) return;

    const run = () => this.runForSelection(window).catch(error => {
      Zotero.logError(error);
      Services.prompt.alert(window, "DOI 文献完善助手", "处理失败：" + (error.message || error));
    });

    const itemMenu = doc.getElementById("zotero-itemmenu");
    if (itemMenu) {
      const separator = doc.createXULElement("menuseparator");
      separator.id = "doi-enhancer-item-separator";
      itemMenu.appendChild(separator);

      const menuitem = doc.createXULElement("menuitem");
      menuitem.id = "doi-enhancer-item-menu";
      menuitem.setAttribute("label", "匹配标识符、完善信息并查找 PDF");
      menuitem.addEventListener("command", run);
      itemMenu.appendChild(menuitem);

      const popupHandler = () => {
        const selection = window.ZoteroPane?.getSelectedItems?.() || [];
        menuitem.disabled = !selection.some(item => item?.isRegularItem?.());
      };
      itemMenu.addEventListener("popupshowing", popupHandler);
      this.windowState.set(window, { itemMenu, popupHandler });
    }

    const toolsMenu = doc.getElementById("menu_ToolsPopup") || doc.getElementById("menu_toolsPopup");
    if (toolsMenu) {
      const menuitem = doc.createXULElement("menuitem");
      menuitem.id = "doi-enhancer-tools-menu";
      menuitem.classList.add("menu-type-library");
      menuitem.setAttribute("label", "DOI 文献完善助手：匹配并处理选中文献");
      menuitem.addEventListener("command", run);
      toolsMenu.appendChild(menuitem);
    }
  },

  addToAllWindows() {
    for (const window of Zotero.getMainWindows()) {
      if (window.ZoteroPane) this.addToWindow(window);
    }
  },

  removeFromWindow(window) {
    const doc = window.document;
    const state = this.windowState.get(window);
    if (state) {
      state.itemMenu.removeEventListener("popupshowing", state.popupHandler);
      this.windowState.delete(window);
    }
    for (const id of this.elementIDs) doc.getElementById(id)?.remove();
  },

  removeFromAllWindows() {
    for (const window of Zotero.getMainWindows()) {
      if (window.ZoteroPane) this.removeFromWindow(window);
    }
  },

  shutdown() {
    this.stopped = true;
    this.autoScheduleToken++;
    this.autoQueue.clear();
    this.autoRetryCounts.clear();
    if (this.notifierID !== null) {
      Zotero.Notifier.unregisterObserver(this.notifierID);
      this.notifierID = null;
    }
    this.removeFromAllWindows();
  },

  notify(event, type, ids) {
    if (
      this.stopped ||
      event !== "add" ||
      type !== "item" ||
      !this.pref("autoProcessNewItems")
    ) {
      return;
    }

    for (const id of ids || []) {
      const numericID = Number(id);
      if (Number.isInteger(numericID) && numericID > 0) this.autoQueue.add(numericID);
    }
    if (this.autoQueue.size) this.scheduleAutoProcessing();
  },

  scheduleAutoProcessing(delay = 4000) {
    const token = ++this.autoScheduleToken;
    Zotero.Promise.delay(delay).then(() => {
      if (this.stopped || token !== this.autoScheduleToken) return;
      this.processAutoQueue().catch(error => Zotero.logError(error));
    });
  },

  async processAutoQueue() {
    if (this.stopped || !this.pref("autoProcessNewItems")) {
      this.autoQueue.clear();
      this.autoRetryCounts.clear();
      return;
    }
    if (this.running) {
      this.scheduleAutoProcessing(2000);
      return;
    }

    const ids = Array.from(this.autoQueue);
    this.autoQueue.clear();
    const items = [];
    let needsRetry = false;
    for (const id of ids) {
      const item = await Zotero.Items.getAsync(id);
      if (!item || !item.isRegularItem?.() || item.deleted) {
        this.autoRetryCounts.delete(id);
        continue;
      }
      const doi = this.getDOI(item);
      const pmid = this.getPMID(item);
      const title = this.safeGetField(item, "title");
      const canLookupByTitle = this.pref("lookupIdentifiersByTitle") !== false &&
        DOIEnhancerCore.normalizeTitle(title).length >= 12;
      if (!doi && !pmid && !canLookupByTitle) {
        const retries = this.autoRetryCounts.get(id) || 0;
        if (this.pref("lookupIdentifiersByTitle") !== false && retries < 3) {
          this.autoRetryCounts.set(id, retries + 1);
          this.autoQueue.add(id);
          needsRetry = true;
        }
        else {
          this.autoRetryCounts.delete(id);
        }
        continue;
      }
      this.autoRetryCounts.delete(id);
      items.push(item);
    }

    if (!items.length) {
      if (needsRetry && this.autoQueue.size) this.scheduleAutoProcessing(3000);
      return;
    }

    const window = Zotero.getMainWindow?.() || Zotero.getMainWindows().find(win => win.ZoteroPane) || null;
    this.running = true;
    try {
      const progress = window ? new Zotero.ProgressWindow({ closeOnClick: true, window }) : null;
      progress?.changeHeadline("正在自动完善新导入文献");
      progress?.addDescription(
        "检测到 " + items.length + " 条含 DOI、PMID 或可按标题匹配的新记录。" +
        "点击提示窗可随时关闭，后台处理会继续。"
      );
      progress?.show();

      const summary = { total: items.length, metadata: 0, pdf: 0, skipped: 0, failed: 0, errors: [] };
      for (let index = 0; index < items.length; index++) {
        const item = items[index];
        const title = item.getField("title") || "未命名文献";
        const line = progress
          ? new progress.ItemProgress(null, "[" + (index + 1) + "/" + items.length + "] " + title)
          : null;
        try {
          const result = await this.processItem(item, status => line?.setText(status), window);
          if (result.metadataUpdated) summary.metadata++;
          if (result.pdfAdded) summary.pdf++;
          if (!result.metadataUpdated && !result.pdfAdded) summary.skipped++;
          line?.setProgress(100);
          line?.setText(title + " — " + result.message);
        }
        catch (error) {
          summary.failed++;
          summary.errors.push(title + ": " + (error.message || error));
          line?.setError();
          line?.setText(title + " — 失败：" + (error.message || error));
          Zotero.logError(error);
        }
      }

      progress?.changeHeadline("自动处理完成");
      progress?.addDescription(
        "元数据已更新 " + summary.metadata + " 条；新增本地全文附件 " + summary.pdf +
        " 个；无变更 " + summary.skipped + " 条；失败 " + summary.failed + " 条。"
      );
      progress?.startCloseTimer(summary.failed ? 15000 : 8000);
      this.log("自动处理：" + JSON.stringify(summary));
    }
    finally {
      this.running = false;
      if (this.autoQueue.size) this.scheduleAutoProcessing(needsRetry ? 3000 : 1000);
    }
  },

  async runForSelection(window) {
    if (this.running) {
      Services.prompt.alert(window, "DOI 文献完善助手", "已有一批文献正在处理，请等待完成后再运行。");
      return;
    }
    this.running = true;
    try {
    const selected = window.ZoteroPane?.getSelectedItems?.() || [];
    const items = selected.filter(item => item?.isRegularItem?.());
    if (!items.length) {
      Services.prompt.alert(window, "DOI 文献完善助手", "请先选择至少一条普通文献记录。");
      return;
    }

    const progress = new Zotero.ProgressWindow({ closeOnClick: true, window });
    progress.changeHeadline("正在完善文献");
    progress.addDescription(
      "共 " + items.length + " 条；默认只补空字段。点击提示窗可随时关闭，后台处理会继续。"
    );
    progress.show();

    const summary = { total: items.length, metadata: 0, pdf: 0, skipped: 0, failed: 0, errors: [] };
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const title = item.getField("title") || "未命名文献";
      const line = new progress.ItemProgress(null, "[" + (index + 1) + "/" + items.length + "] " + title);
      try {
        const result = await this.processItem(item, status => line.setText(status), window);
        if (result.metadataUpdated) summary.metadata++;
        if (result.pdfAdded) summary.pdf++;
        if (!result.metadataUpdated && !result.pdfAdded) summary.skipped++;
        line.setProgress(100);
        line.setText(title + " — " + result.message);
      }
      catch (error) {
        summary.failed++;
        summary.errors.push(title + ": " + (error.message || error));
        line.setError();
        line.setText(title + " — 失败：" + (error.message || error));
        Zotero.logError(error);
      }
    }

    progress.changeHeadline("处理完成");
    progress.addDescription(
      "元数据已更新 " + summary.metadata + " 条；新增本地全文附件 " + summary.pdf +
      " 个；无变更 " + summary.skipped + " 条；失败 " + summary.failed + " 条。"
    );
    progress.startCloseTimer(summary.failed ? 15000 : 8000);
    this.log(JSON.stringify(summary));
    }
    finally {
      this.running = false;
    }
  },

  getDOI(item) {
    const fieldDOI = this.safeGetField(item, "DOI");
    const extra = this.safeGetField(item, "extra");
    const extraMatch = String(extra || "").match(/^\s*DOI\s*:\s*(.+)$/im);
    return DOIEnhancerCore.normalizeDOI(fieldDOI || extraMatch?.[1] || "");
  },

  getPMID(item) {
    const extra = this.safeGetField(item, "extra");
    const match = String(extra || "").match(/^\s*PMID\s*:\s*(.+)$/im);
    return DOIEnhancerCore.normalizePMID(match?.[1] || "");
  },

  async processItem(item, onStatus = () => {}, window = null) {
    let doi = this.getDOI(item);
    let pmid = this.getPMID(item);
    let metadataUpdated = false;
    let matchedRecord = null;

    if (!doi && this.pref("lookupIdentifiersByTitle") !== false) {
      onStatus("条目没有 DOI，正在依据标题严格匹配 DOI 和 PMID…");
      const match = await this.lookupIdentifiersByTitle(item);
      if (match) {
        metadataUpdated = await this.applyIdentifiers(item, match) || metadataUpdated;
        doi = this.getDOI(item) || match.doi;
        pmid = this.getPMID(item) || match.pmid;
        matchedRecord = match.record || null;
        onStatus("已匹配" + (doi ? " DOI " + doi : "") + (pmid ? "；PMID " + pmid : "") + "…");
      }
    }
    if (!doi && !pmid) {
      throw new Error("没有 DOI/PMID，且标题未匹配到足够可信的文献记录");
    }

    onStatus("正在查询 " + (doi || "PMID " + pmid) + " 的元数据…");
    let metadata = doi ? await this.fetchMetadata(doi) : null;
    if (!metadata && pmid) metadata = await this.fetchMetadataByPMID(pmid);
    if (!metadata && matchedRecord) metadata = matchedRecord;
    if (metadata?.doi || metadata?.pmid) {
      metadataUpdated = await this.applyIdentifiers(item, {
        doi: doi || metadata.doi,
        pmid: pmid || metadata.pmid
      }) || metadataUpdated;
      doi = this.getDOI(item) || doi || metadata.doi;
      pmid = this.getPMID(item) || pmid || metadata.pmid;
    }
    if (metadata) metadataUpdated = await this.applyMetadata(item, metadata) || metadataUpdated;

    if (this.pref("skipExistingPDF") && await this.hasExistingPDF(item)) {
      return {
        metadataUpdated,
        pdfAdded: false,
        message: metadataUpdated ? "元数据已补全；已有 PDF" : "已有 PDF，无需重复下载"
      };
    }

    onStatus("正在跨来源查找可访问 PDF…");
    const extraResolvers = await this.collectExternalResolvers({ doi, pmid }, metadata);
    const nativeResolvers = Zotero.Attachments.getFileResolvers
      ? Zotero.Attachments.getFileResolvers(item, ["doi", "url", "oa", "custom"])
      : [];
    const resolvers = DOIEnhancerCore.dedupeResolvers([...nativeResolvers, ...extraResolvers]);
    let attachment = false;
    let downloadError = null;
    let manualVerification = "";
    let manualErrorMessage = "";
    onStatus("正在下载、校验并保存本地附件…");
    if (resolvers.length && Zotero.Attachments.addFileFromURLs) {
      try {
        attachment = await Zotero.Attachments.addFileFromURLs(item, resolvers);
      }
      catch (error) {
        downloadError = error;
        this.log("常规全文下载失败，将检查反自动化验证：" + error);
      }
    }
    else if (Zotero.Attachments.addAvailableFile) {
      attachment = await Zotero.Attachments.addAvailableFile(item);
    }

    if (!attachment && this.pref("manualCloudflare") !== false && window) {
      onStatus("下载失败，正在检查是否遇到网站人工验证…");
      const challenge = await this.findCloudflareChallenge(resolvers);
      if (challenge) {
        onStatus("检测到网站人工验证，正在打开真实 Chrome；窗口可关闭…");
        let result;
        try {
          result = await DOIChromeVerifier.acquire({
            url: challenge.response?.url || challenge.resolver.url,
            doi: doi || "PMID-" + pmid,
            window,
            onStatus
          });
          manualVerification = result.status;
          if (result.status === "verified" && result.path) {
            onStatus("Chrome 已取回 PDF，正在导入 Zotero 本地附件…");
            try {
              attachment = await Zotero.Attachments.importFromFile({
                file: result.path,
                parentItemID: item.id,
                title: "Full Text PDF"
              });
              downloadError = null;
            }
            finally {
              const { IOUtils } = DOIChromeVerifier.modules();
              try { await IOUtils.remove(result.path, { ignoreAbsent: true }); }
              catch (_) {}
            }
          }
        }
        catch (error) {
          manualVerification = "failed";
          manualErrorMessage = error.message || String(error);
          downloadError = error;
          this.log("Chrome 人工验证失败：" + error);
        }
      }
    }

    if (attachment) await this.assertLocalStoredAttachment(attachment);

    if (!attachment && downloadError && !manualVerification) throw downloadError;

    const pdfAdded = Boolean(attachment);
    let message;
    if (metadataUpdated && pdfAdded) message = "元数据已补全，并已下载本地全文附件";
    else if (metadataUpdated) message = "元数据已补全；未找到可下载全文";
    else if (pdfAdded) message = "元数据无需修改，并已下载本地全文附件";
    else message = "元数据无需修改；未找到可下载全文";
    if (!pdfAdded && manualVerification === "cancelled") {
      message = (metadataUpdated ? "元数据已补全；" : "") + "Cloudflare 人工验证已取消";
    }
    else if (!pdfAdded && manualVerification === "timeout") {
      message = (metadataUpdated ? "元数据已补全；" : "") + "Cloudflare 人工验证已超时";
    }
    else if (!pdfAdded && manualVerification === "verified") {
      message = (metadataUpdated ? "元数据已补全；" : "") + "验证已完成，但 PDF 仍未能保存";
    }
    else if (!pdfAdded && manualVerification === "failed") {
      message = (metadataUpdated ? "元数据已补全；" : "") + "Chrome 验证失败：" + manualErrorMessage;
    }
    return { metadataUpdated, pdfAdded, message };
  },

  async findCloudflareChallenge(resolvers) {
    for (const resolver of DOIEnhancerCore.directURLResolvers(resolvers)) {
      const response = await this.probeDownloadURL(resolver.url);
      if (response && DOIEnhancerCore.isCloudflareChallenge(response)) {
        return { resolver, response };
      }
    }
    return null;
  },

  async probeDownloadURL(url) {
    let xhr;
    try {
      xhr = await Zotero.HTTP.request("HEAD", url, {
        timeout: 15000,
        followRedirects: true,
        successCodes: false,
        errorDelayMax: 0,
        headers: {
          Accept: "application/pdf,text/html;q=0.9,*/*;q=0.8"
        }
      });
    }
    catch (error) {
      xhr = error?.xmlhttp || error?.xhr || error?.response;
      if (!xhr) {
        this.log("无法探测 PDF 地址 " + url + "：" + error);
        return null;
      }
    }

    const header = name => {
      try {
        return xhr.getResponseHeader?.(name) || "";
      }
      catch (_) {
        return "";
      }
    };
    let response = {
      status: Number(xhr.status || 0),
      url: xhr.responseURL || url,
      body: xhr.responseText || "",
      headers: {
        server: header("server"),
        "cf-mitigated": header("cf-mitigated"),
        "cf-ray": header("cf-ray"),
        "content-type": header("content-type")
      }
    };
    if (response.status >= 200 && response.status < 400 &&
      /text\/html/i.test(response.headers["content-type"] || "")) {
      try {
        const getXHR = await Zotero.HTTP.request("GET", response.url, {
          responseType: "text",
          timeout: 15000,
          followRedirects: true,
          successCodes: false,
          errorDelayMax: 0,
          headers: {
            Accept: "application/pdf,text/html;q=0.9,*/*;q=0.8",
            Range: "bytes=0-8191"
          }
        });
        const getHeader = name => {
          try { return getXHR.getResponseHeader?.(name) || ""; }
          catch (_) { return ""; }
        };
        response = {
          status: Number(getXHR.status || 0),
          url: getXHR.responseURL || response.url,
          body: String(getXHR.responseText || "").slice(0, 32768),
          headers: {
            server: getHeader("server"),
            "cf-mitigated": getHeader("cf-mitigated"),
            "cf-ray": getHeader("cf-ray"),
            "content-type": getHeader("content-type")
          }
        };
      }
      catch (error) {
        this.log("验证页面 GET 探测失败，将保留 HEAD 结果：" + error);
      }
    }
    return response;
  },

  async fetchMetadata(doi) {
    const email = String(this.pref("email") || "").trim();
    const query = email ? "?mailto=" + encodeURIComponent(email) : "";
    const doiPath = this.encodeDOIPath(doi);
    try {
      const payload = await this.getJSON("https://api.crossref.org/works/" + doiPath + query);
      if (payload?.message) return DOIEnhancerCore.crossrefToRecord(payload.message);
    }
    catch (error) {
      this.log("Crossref 查询失败，将尝试 DataCite：" + error);
    }

    try {
      const payload = await this.getJSON("https://api.datacite.org/dois/" + doiPath);
      if (payload?.data) return DOIEnhancerCore.dataciteToRecord(payload);
    }
    catch (error) {
      this.log("DataCite 查询失败：" + error);
    }
    return null;
  },

  async fetchMetadataByPMID(pmid) {
    try {
      const data = await this.getJSON(
        "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=3&query=" +
        encodeURIComponent("EXT_ID:" + pmid + " AND SRC:MED")
      );
      const result = (data?.resultList?.result || []).find(entry =>
        DOIEnhancerCore.normalizePMID(entry.pmid || entry.id) === pmid
      );
      return result ? DOIEnhancerCore.europePMCToRecord(result) : null;
    }
    catch (error) {
      this.log("Europe PMC PMID 元数据查询失败：" + error);
      return null;
    }
  },

  async lookupIdentifiersByTitle(item) {
    const title = this.safeGetField(item, "title");
    const normalizedTitle = DOIEnhancerCore.normalizeTitle(title);
    if (!normalizedTitle || normalizedTitle.length < 12) return null;
    const expectedYear = DOIEnhancerCore.extractYear(this.safeGetField(item, "date"));
    const email = String(this.pref("email") || "").trim();
    const candidates = [];
    const crossrefURL = "https://api.crossref.org/works?query.bibliographic=" +
      encodeURIComponent(title) + "&rows=5" + (email ? "&mailto=" + encodeURIComponent(email) : "");
    const europePMCQuery = "TITLE:\"" + String(title).replace(/[\"\\]/g, " ") + "\"";
    const europePMCURL =
      "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=5&query=" +
      encodeURIComponent(europePMCQuery);

    await Promise.all([
      this.getJSON(crossrefURL).then(data => {
        candidates.push(...DOIEnhancerCore.crossrefIdentifierCandidates(data));
      }).catch(error => this.log("Crossref 标题匹配失败：" + error)),
      this.getJSON(europePMCURL).then(data => {
        candidates.push(...DOIEnhancerCore.europePMCIdentifierCandidates(data));
      }).catch(error => this.log("Europe PMC 标题匹配失败：" + error))
    ]);
    const match = DOIEnhancerCore.selectIdentifierMatch(title, candidates, expectedYear);
    if (!match) this.log("标题匹配没有得到足够可信的 DOI/PMID：" + title);
    return match;
  },

  async collectExternalResolvers({ doi, pmid }, metadata) {
    const resolvers = [];
    const doiPath = doi ? this.encodeDOIPath(doi) : "";
    for (const link of metadata?.links || []) {
      const isPDF = /pdf/i.test(link.contentType || "") || /\.pdf(?:$|[?#])/i.test(link.url || "");
      if (isPDF) {
        resolvers.push({ url: link.url, articleVersion: "publishedVersion", accessMethod: metadata.source });
      }
      else if (/^https?:/i.test(link.url || "")) {
        resolvers.push({ pageURL: link.url, articleVersion: "publishedVersion", accessMethod: metadata.source });
      }
    }

    const email = String(this.pref("email") || "").trim();
    if (doi && this.pref("useOpenAlex")) {
      try {
        const apiKey = String(this.pref("openAlexApiKey") || "").trim();
        const headers = apiKey ? { Authorization: "Bearer " + apiKey } : {};
        const data = await this.getJSON(
          "https://api.openalex.org/works/https://doi.org/" + doiPath,
          headers
        );
        resolvers.push(...DOIEnhancerCore.resolversFromOpenAlex(data));
      }
      catch (error) {
        this.log("OpenAlex 查询失败：" + error);
      }
    }

    if (doi && this.pref("useUnpaywall") && email) {
      try {
        const data = await this.getJSON(
          "https://api.unpaywall.org/v2/" + doiPath + "?email=" + encodeURIComponent(email)
        );
        resolvers.push(...DOIEnhancerCore.resolversFromUnpaywall(data));
      }
      catch (error) {
        this.log("Unpaywall 查询失败：" + error);
      }
    }

    if ((doi || pmid) && this.pref("useEuropePMC")) {
      try {
        const query = pmid ? "EXT_ID:" + pmid + " AND SRC:MED" : "DOI:" + doi;
        const data = await this.getJSON(
          "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=5&query=" +
          encodeURIComponent(query)
        );
        resolvers.push(...DOIEnhancerCore.resolversFromEuropePMC(data));
      }
      catch (error) {
        this.log("Europe PMC 查询失败：" + error);
      }
    }

    if (doi && this.pref("useDOAJ")) {
      resolvers.push({
        pageURL: "https://doaj.org/openurl?genre=article&doi=" + encodeURIComponent(doi),
        articleVersion: "publishedVersion",
        accessMethod: "DOAJ"
      });
    }

    if ((doi || pmid) && this.pref("useSemanticScholar")) {
      try {
        const identifier = doi ? "DOI:" + doiPath : "PMID:" + pmid;
        const data = await this.getJSON(
          "https://api.semanticscholar.org/graph/v1/paper/" +
          identifier + "?fields=url,openAccessPdf"
        );
        resolvers.push(...DOIEnhancerCore.resolversFromSemanticScholar(data));
      }
      catch (error) {
        this.log("Semantic Scholar 查询失败：" + error);
      }
    }
    return DOIEnhancerCore.dedupeResolvers(resolvers);
  },

  async getJSON(url, extraHeaders = {}) {
    const xhr = await Zotero.HTTP.request("GET", url, {
      responseType: "json",
      timeout: 20000,
      headers: { Accept: "application/json", ...extraHeaders }
    });
    if (xhr.status < 200 || xhr.status >= 300) throw new Error("HTTP " + xhr.status);
    if (xhr.response && typeof xhr.response === "object") return xhr.response;
    return JSON.parse(xhr.responseText || "null");
  },

  encodeDOIPath(doi) {
    return String(doi).split("/").map(part => encodeURIComponent(part)).join("/");
  },

  async assertLocalStoredAttachment(attachment) {
    if (!attachment?.isAttachment?.()) {
      throw new Error("全文解析器没有返回有效附件");
    }
    const importedModes = new Set([
      Zotero.Attachments.LINK_MODE_IMPORTED_FILE,
      Zotero.Attachments.LINK_MODE_IMPORTED_URL
    ]);
    if (!importedModes.has(attachment.attachmentLinkMode)) {
      throw new Error("找到的全文未保存为本地存储附件");
    }
    if (!(await attachment.fileExists())) {
      throw new Error("附件记录已创建，但本地全文文件不存在");
    }
    return true;
  },

  async applyIdentifiers(item, identifiers) {
    const overwrite = Boolean(this.pref("overwrite"));
    const doi = DOIEnhancerCore.normalizeDOI(identifiers?.doi);
    const pmid = DOIEnhancerCore.normalizePMID(identifiers?.pmid);
    let changed = false;
    let extra = this.safeGetField(item, "extra");

    if (doi) {
      if (this.fieldIsValid(item, "DOI")) {
        const current = this.safeGetField(item, "DOI");
        if ((!current || overwrite) && DOIEnhancerCore.normalizeDOI(current) !== doi) {
          item.setField("DOI", doi);
          changed = true;
        }
      }
      else {
        const updated = DOIEnhancerCore.upsertExtraLine(extra, "DOI", doi, overwrite);
        if (updated !== extra) {
          extra = updated;
          changed = true;
        }
      }
    }
    if (pmid) {
      const updated = DOIEnhancerCore.upsertExtraLine(extra, "PMID", pmid, overwrite);
      if (updated !== extra) {
        extra = updated;
        changed = true;
      }
    }
    if (extra !== this.safeGetField(item, "extra")) item.setField("extra", extra);
    if (changed) await this.saveItem(item);
    return changed;
  },

  async applyMetadata(item, record) {
    const overwrite = Boolean(this.pref("overwrite"));
    let changed = false;
    const mapping = {
      title: "title",
      shortTitle: "shortTitle",
      abstractNote: "abstractNote",
      publicationTitle: "publicationTitle",
      journalAbbreviation: "journalAbbreviation",
      volume: "volume",
      issue: "issue",
      pages: "pages",
      date: "date",
      publisher: "publisher",
      place: "place",
      language: "language",
      ISSN: "ISSN",
      ISBN: "ISBN",
      url: "url",
      rights: "rights",
      archiveLocation: "archiveLocation"
    };

    for (const [source, target] of Object.entries(mapping)) {
      const value = record[source];
      const targetField = this.resolveField(item, target);
      if (!value || !targetField) continue;
      const current = this.safeGetField(item, targetField);
      if (!current || overwrite) {
        if (String(current || "") !== String(value)) {
          item.setField(targetField, value);
          changed = true;
        }
      }
    }

    if (record.creators?.length && (!item.numCreators() || overwrite)) {
      const creators = record.creators.map(person => {
        let creatorType = person.creatorType || "author";
        try {
          const creatorTypeID = Zotero.CreatorTypes.getID(creatorType);
          if (!creatorTypeID || !Zotero.CreatorTypes.isValidForItemType(creatorTypeID, item.itemTypeID)) {
            const primaryID = Zotero.CreatorTypes.getPrimaryIDForType(item.itemTypeID);
            creatorType = Zotero.CreatorTypes.getName(primaryID) || "author";
          }
        }
        catch (_) {
          creatorType = "author";
        }
        return {
          firstName: person.firstName || "",
          lastName: person.lastName || "",
          creatorType,
          fieldMode: person.fieldMode || 0
        };
      });
      item.setCreators(creators);
      changed = true;
    }

    if (changed) await this.saveItem(item);
    return changed;
  },

  async saveItem(item) {
    const majorVersion = parseInt(String(Zotero.version || "0").split(".")[0], 10);
    const saveOptions = majorVersion >= 10
      ? { undoAction: "undo-action-edit-metadata", undoActionArgs: { count: 1 } }
      : undefined;
    await item.saveTx(saveOptions);
  },

  fieldIsValid(item, field) {
    try {
      const fieldID = Zotero.ItemFields.getID(field);
      return Boolean(fieldID && Zotero.ItemFields.isValidForType(fieldID, item.itemTypeID));
    }
    catch (_) {
      return false;
    }
  },

  resolveField(item, field) {
    try {
      const fieldID = Zotero.ItemFields.getID(field);
      if (!fieldID) return false;
      if (Zotero.ItemFields.isValidForType(fieldID, item.itemTypeID)) return fieldID;
      return Zotero.ItemFields.getFieldIDFromTypeAndBase(item.itemTypeID, fieldID) || false;
    }
    catch (_) {
      return false;
    }
  },

  safeGetField(item, field) {
    try {
      return item.getField(field) || "";
    }
    catch (_) {
      return "";
    }
  },

  async hasExistingPDF(item) {
    for (const id of item.getAttachments()) {
      const attachment = await Zotero.Items.getAsync(id);
      if (!attachment || attachment.attachmentContentType !== "application/pdf") continue;
      try {
        if (await attachment.fileExists()) return true;
      }
      catch (_) {
        const path = attachment.getFilePath?.();
        if (path) return true;
      }
    }
    return false;
  }
};
