const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function chromePath() {
  const roots = [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]].filter(Boolean);
  for (const root of roots) {
    for (const parts of [
      ["Google", "Chrome", "Application", "chrome.exe"],
      ["Microsoft", "Edge", "Application", "msedge.exe"]
    ]) {
      const candidate = path.join(root, ...parts);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  throw new Error("Chrome/Edge executable not found");
}

async function pollJSON(url) {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    }
    catch (_) {}
    await delay(250);
  }
  throw new Error("Chrome DevTools endpoint did not start");
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "doi-enhancer-chrome-smoke-"));
  const debugPort = await freePort();
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  const server = http.createServer((request, response) => {
    if (request.url === "/paper.pdf") {
      response.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": pdf.length });
      response.end(pdf);
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const pdfURL = `http://127.0.0.1:${server.address().port}/paper.pdf`;
  const child = spawn(chromePath(), [
    "--headless=new",
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${debugPort}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank"
  ], { windowsHide: true, stdio: "ignore" });

  try {
    const targets = await pollJSON(`http://127.0.0.1:${debugPort}/json/list`);
    const target = targets.find(entry => entry.type === "page");
    assert.ok(target?.webSocketDebuggerUrl);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    let sequence = 0;
    const pending = new Map();
    const captured = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for PDF response")), 20000);
      socket.onmessage = async event => {
        const message = JSON.parse(event.data);
        if (message.id) {
          const waiter = pending.get(message.id);
          if (!waiter) return;
          pending.delete(message.id);
          if (message.error) waiter.reject(new Error(message.error.message));
          else waiter.resolve(message.result || {});
          return;
        }
        if (message.method !== "Fetch.requestPaused") return;
        const headers = Object.fromEntries((message.params.responseHeaders || []).map(header => [header.name.toLowerCase(), header.value]));
        if (String(headers["content-type"] || "").includes("application/pdf")) {
          const body = await send("Fetch.getResponseBody", { requestId: message.params.requestId });
          const bytes = Buffer.from(body.body, body.base64Encoded ? "base64" : "utf8");
          await send("Fetch.continueRequest", { requestId: message.params.requestId });
          clearTimeout(timer);
          resolve(bytes);
        }
        else {
          await send("Fetch.continueRequest", { requestId: message.params.requestId });
        }
      };
    });
    const send = (method, params = {}) => {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    };
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    await send("Page.enable");
    await send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Response" }] });
    await send("Page.navigate", { url: pdfURL });
    const bytes = await captured;
    assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-");
    socket.close();
    process.stdout.write(`Chrome CDP PDF capture OK (${bytes.length} bytes)\n`);
  }
  finally {
    child.kill();
    await new Promise(resolve => server.close(resolve));
    await delay(500);
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
