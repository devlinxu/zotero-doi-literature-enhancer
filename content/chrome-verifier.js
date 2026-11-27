/* global Zotero, ChromeUtils, Components */
"use strict";

var DOIChromeVerifier = {
  sessions: new Set(),
  process: null,
  port: 9231,

  async acquire({ url, doi = "paper", window, onStatus = () => {}, timeoutMS = 600000 }) {
    if (!window?.WebSocket) throw new Error("当前 Zotero 窗口不支持 WebSocket");
    const executable = await this.findBrowserExecutable();
    if (!executable) {
      throw new Error("未找到 Google Chrome 或 Microsoft Edge；无法打开真实浏览器验证窗口");
    }

    onStatus("正在启动专用 Chrome 验证窗口…");
    const endpoint = await this.ensureBrowser(executable);
    const target = await this.getTarget(endpoint);
    const client = this.createCDPClient(window, target.webSocketDebuggerUrl);
    const { IOUtils, PathUtils } = this.modules(window);

    let settled = false;
    let timer = null;
    let resolveResult;
    const resultPromise = new Promise(resolve => { resolveResult = resolve; });
    const finish = result => {
      if (settled) return;
      settled = true;
      resolveResult(result);
    };
    const session = { cancel: () => finish({ status: "cancelled" }) };
    this.sessions.add(session);

    client.setEventHandler(async message => {
      if (message.method !== "Fetch.requestPaused") return;
      const params = message.params || {};
      const headers = this.headersObject(params.responseHeaders || []);
      const contentType = String(headers["content-type"] || "").toLowerCase();
      const disposition = String(headers["content-disposition"] || "").toLowerCase();
      const responseURL = params.request?.url || url;
      const looksLikePDF = contentType.includes("application/pdf") ||
        /filename\s*=.*\.pdf/i.test(disposition) ||
        (/\.pdf(?:$|[?#])/i.test(responseURL) && !contentType.includes("text/html"));

      if (looksLikePDF) {
        onStatus("Chrome 已通过验证并收到 PDF，正在取回文件…");
        try {
          const payload = await client.send("Fetch.getResponseBody", { requestId: params.requestId });
          const bytes = this.decodeBody(window, payload.body || "", Boolean(payload.base64Encoded));
          if (!this.isPDF(bytes)) throw new Error("浏览器响应不是有效 PDF");
          const filename = "doi-" + String(doi).replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") + ".pdf";
          const path = PathUtils.join(PathUtils.tempDir, "doi-enhancer-" + Date.now() + "-" + filename);
          await IOUtils.write(path, bytes);
          try { await client.send("Fetch.continueRequest", { requestId: params.requestId }); }
          catch (_) {}
          finish({ status: "verified", path, url: responseURL });
          return;
        }
        catch (error) {
          Zotero.logError(error);
          onStatus("PDF 已加载，但读取响应失败；请在 Chrome 中重新加载 PDF…");
        }
      }
      else if ([403, 429, 503].includes(Number(params.responseStatusCode || 0)) ||
        String(headers.server || "").toLowerCase().includes("cloudflare") ||
        String(headers["cf-mitigated"] || "").toLowerCase() === "challenge") {
        onStatus("请在 Chrome 窗口中完成人机验证；PDF 加载后将自动保存…");
      }

      try { await client.send("Fetch.continueRequest", { requestId: params.requestId }); }
      catch (_) {}
    });

    try {
      await client.opened;
      client.onClosed(() => finish({ status: "cancelled" }));
      await client.send("Page.enable");
      await client.send("Network.enable");
      await client.send("Fetch.enable", {
        patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Response" }]
      });
      await client.send("Page.bringToFront");
      onStatus("Chrome 已打开；请手动完成验证，窗口可直接关闭…");
      await client.send("Page.navigate", { url });
      timer = window.setTimeout(() => finish({ status: "timeout" }), timeoutMS);
      return await resultPromise;
    }
    finally {
      if (timer) window.clearTimeout(timer);
      this.sessions.delete(session);
      try { await client.send("Page.close"); }
      catch (_) {}
      client.close();
    }
  },

  cancelAll() {
    for (const session of this.sessions) session.cancel();
    this.sessions.clear();
  },

  modules(window = null) {
    let mainWindow = window;
    if (!mainWindow) {
      try { mainWindow = Zotero.getMainWindow?.(); }
      catch (_) {}
    }
    const readAPI = (scope, name) => {
      try { return scope?.[name]; }
      catch (_) { return undefined; }
    };
    const IOUtilsAPI = readAPI(globalThis, "IOUtils") || readAPI(mainWindow, "IOUtils");
    const PathUtilsAPI = readAPI(globalThis, "PathUtils") || readAPI(mainWindow, "PathUtils");
    if (!IOUtilsAPI || !PathUtilsAPI) {
      throw new Error("当前 Zotero 环境未提供 IOUtils/PathUtils 全局 API");
    }
    return { IOUtils: IOUtilsAPI, PathUtils: PathUtilsAPI };
  },

  async findBrowserExecutable() {
    const { IOUtils, PathUtils } = this.modules();
    const env = Components.classes["@mozilla.org/process/environment;1"]
      .getService(Components.interfaces.nsIEnvironment);
    const join = (...parts) => PathUtils.join(...parts.filter(Boolean));
    const candidates = [];

    if (Zotero.isWin) {
      for (const root of [env.get("LOCALAPPDATA"), env.get("PROGRAMFILES"), env.get("PROGRAMFILES(X86)")]) {
        if (!root) continue;
        candidates.push(join(root, "Google", "Chrome", "Application", "chrome.exe"));
        candidates.push(join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
      }
    }
    else if (Zotero.isMac) {
      candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
      candidates.push("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
    }
    else {
      candidates.push("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser");
    }

    for (const path of candidates) {
      try {
        if (await IOUtils.exists(path)) return path;
      }
      catch (_) {}
    }
    return "";
  },

  async ensureBrowser(executable) {
    const endpoint = "http://127.0.0.1:" + this.port;
    if (await this.tryJSON(endpoint + "/json/version")) return endpoint;

    const { IOUtils, PathUtils } = this.modules();
    const profileDir = PathUtils.join(PathUtils.profileDir, "doi-literature-enhancer-chrome");
    await IOUtils.makeDirectory(profileDir, { ignoreExisting: true });
    const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
    const file = new FileUtils.File(executable);
    const process = Components.classes["@mozilla.org/process/util;1"]
      .createInstance(Components.interfaces.nsIProcess);
    process.init(file);
    const args = [
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=" + this.port,
      "--remote-allow-origins=*",
      "--user-data-dir=" + profileDir,
      "--no-first-run",
      "--no-default-browser-check",
      "--new-window",
      "about:blank"
    ];
    process.runwAsync(args, args.length, {
      observe: (_subject, topic) => {
        if (topic !== "process-finished") Zotero.logError(new Error("Chrome 验证进程异常退出"));
        this.process = null;
      }
    });
    this.process = process;

    for (let attempt = 0; attempt < 60; attempt++) {
      if (await this.tryJSON(endpoint + "/json/version")) return endpoint;
      await Zotero.Promise.delay(500);
    }
    throw new Error("Chrome 验证窗口启动超时");
  },

  async getTarget(endpoint) {
    const targets = await this.requestJSON("GET", endpoint + "/json/list");
    const blank = (targets || []).find(target => target.type === "page" && target.url === "about:blank");
    if (blank?.webSocketDebuggerUrl) return blank;
    return this.requestJSON("PUT", endpoint + "/json/new?" + encodeURIComponent("about:blank"));
  },

  async tryJSON(url) {
    try { return await this.requestJSON("GET", url, 1500); }
    catch (_) { return null; }
  },

  async requestJSON(method, url, timeout = 5000) {
    const xhr = await Zotero.HTTP.request(method, url, {
      responseType: "json",
      timeout,
      errorDelayMax: 0
    });
    if (xhr.response && typeof xhr.response === "object") return xhr.response;
    return JSON.parse(xhr.responseText || "null");
  },

  createCDPClient(window, url) {
    const socket = new window.WebSocket(url);
    let sequence = 0;
    let eventHandler = null;
    let closeHandler = null;
    const pending = new Map();
    let resolveOpen;
    let rejectOpen;
    const opened = new Promise((resolve, reject) => {
      resolveOpen = resolve;
      rejectOpen = reject;
    });

    socket.onopen = () => resolveOpen();
    socket.onerror = () => rejectOpen(new Error("无法连接 Chrome DevTools 会话"));
    socket.onmessage = event => {
      let message;
      try { message = JSON.parse(event.data); }
      catch (_) { return; }
      if (message.id) {
        const waiter = pending.get(message.id);
        if (!waiter) return;
        pending.delete(message.id);
        if (message.error) waiter.reject(new Error(message.error.message || "Chrome DevTools 命令失败"));
        else waiter.resolve(message.result || {});
        return;
      }
      if (eventHandler) Promise.resolve(eventHandler(message)).catch(error => Zotero.logError(error));
    };
    socket.onclose = () => {
      for (const waiter of pending.values()) waiter.reject(new Error("Chrome DevTools 会话已关闭"));
      pending.clear();
      if (closeHandler) closeHandler();
    };

    return {
      opened,
      setEventHandler(handler) { eventHandler = handler; },
      onClosed(handler) { closeHandler = handler; },
      send(method, params = {}) {
        if (socket.readyState !== window.WebSocket.OPEN) {
          return Promise.reject(new Error("Chrome DevTools 会话尚未连接"));
        }
        const id = ++sequence;
        return new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
      close() {
        try { socket.close(); }
        catch (_) {}
      }
    };
  },

  headersObject(headers) {
    const result = {};
    for (const header of headers || []) result[String(header.name || "").toLowerCase()] = header.value || "";
    return result;
  },

  decodeBody(window, body, base64Encoded) {
    if (base64Encoded) {
      const binary = window.atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
    return new window.TextEncoder().encode(body);
  },

  isPDF(bytes) {
    return bytes?.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 &&
      bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2D;
  }
};

if (typeof module !== "undefined" && module.exports) module.exports = DOIChromeVerifier;
