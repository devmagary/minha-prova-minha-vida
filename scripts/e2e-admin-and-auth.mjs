import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const WEB_DIR = path.join(ROOT, "apps", "web");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout aguardando ${url}`);
}

async function connectChromeCdp(port) {
  await waitForHttp(`http://127.0.0.1:${port}/json/version`, 25000);
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  let page = pages.find((p) => p.type === "page");
  if (!page) {
    page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`)).json();
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let seq = 0;
  const pending = new Map();
  const consoleErrors = [];
  const pageExceptions = [];

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      const txt = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
      consoleErrors.push(txt);
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageExceptions.push(msg.params?.exceptionDetails?.text || "JS exception");
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");

  const evalJs = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(`Erro JS no navegador: ${r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)}`);
    }
    return r.result?.value;
  };

  const navigate = async (url) => {
    await send("Page.navigate", { url });
    const start = Date.now();
    while (Date.now() - start < 20000) {
      const ready = await evalJs(`document.readyState`);
      if (ready === "complete") break;
      await new Promise((r) => setTimeout(r, 150));
    }
    await new Promise((r) => setTimeout(r, 450));
  };

  const waitFor = async (predicateJs, timeoutMs = 15000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await evalJs(`Boolean(${predicateJs})`);
      if (ok) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Timeout aguardando condição no DOM: ${predicateJs}`);
  };

  const setViewport = async (width, height, mobile = false) => {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
    await new Promise((r) => setTimeout(r, 250));
  };

  const setInputValue = async (selector, value) => {
    await evalJs(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error("Elemento não encontrado: " + ${JSON.stringify(selector)});
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  };

  const clickButtonByText = async (substring) => {
    await evalJs(`(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      let target = buttons.find((el) => (el.textContent || "").trim().includes(${JSON.stringify(substring)}));
      if (!target) {
        const links = Array.from(document.querySelectorAll("a"));
        target = links.find((el) => (el.textContent || "").trim().includes(${JSON.stringify(substring)}));
      }
      if (!target) throw new Error("Botão não encontrado: " + ${JSON.stringify(substring)});
      target.click();
    })()`);
  };

  return { ws, evalJs, navigate, waitFor, setViewport, setInputValue, clickButtonByText, consoleErrors, pageExceptions };
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome/Edge não encontrado.");
}

function killProc(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" });
    } else {
      proc.kill("SIGKILL");
    }
  } catch {
    // ignore
  }
}

async function main() {
  const webPort = await getFreePort();
  const cdpPort = await getFreePort();
  const oauthMockPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${webPort}`;
  const oauthMockUrl = `http://127.0.0.1:${oauthMockPort}`;

  let lastCodeChallenge = "";
  let nextMockEmail = "google.prof@enova.educacao.ba.gov.br";
  const oauthServer = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/token") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const params = new URLSearchParams(body);
        const verifier = params.get("code_verifier") || "";
        const computedChallenge = crypto.createHash("sha256").update(verifier).digest("base64url");
        if (lastCodeChallenge && computedChallenge !== lastCodeChallenge) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ access_token: `tok-${nextMockEmail}`, token_type: "Bearer" }));
      });
      return;
    }
    if (req.method === "GET" && req.url === "/userinfo") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          sub: "google-sub-123",
          email: nextMockEmail,
          email_verified: true,
          name: "Prof. Google Direto",
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => oauthServer.listen(oauthMockPort, "127.0.0.1", resolve));

  const localDataFile = path.join(WEB_DIR, ".local-storage", "mpmv-data.json");
  const hadBackup = fs.existsSync(localDataFile);
  const backupContent = hadBackup ? fs.readFileSync(localDataFile, "utf-8") : null;
  if (hadBackup) fs.rmSync(localDataFile, { force: true });

  const userDataDir = path.join(os.tmpdir(), `mpmv-chrome-admin-${Date.now()}`);
  let webProc;
  let chromeProc;
  let chrome;
  const passed = [];
  const check = (label) => {
    passed.push(label);
    console.log(`[PASS] ${label}`);
  };

  try {
    const nextBin = path.join(WEB_DIR, "node_modules", "next", "dist", "bin", "next");
    webProc = spawn(process.execPath, [nextBin, "start", "-p", String(webPort), "-H", "127.0.0.1"], {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        NODE_ENV: "production",
        LOCAL_DEV_MODE: "true",
        FORCE_LOCAL_JSON: "true",
        ENFORCE_EMAIL_ALLOWLIST: "true",
        ADMIN_EMAILS: "adm.e2e@gmail.com",
        ALLOWED_EMAIL_DOMAINS: "enova.educacao.ba.gov.br",
        SESSION_SECRET: "e2e-admin-session-secret-0123456789abcdef",
        QR_HMAC_SECRET: "e2e-admin-qr-secret-0123456789abcdef0123456789abcdef",
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
        GOOGLE_CLIENT_ID: "e2e-google-client-id.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-google-client-secret",
        GOOGLE_TOKEN_ENDPOINT: `${oauthMockUrl}/token`,
        GOOGLE_USERINFO_ENDPOINT: `${oauthMockUrl}/userinfo`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForHttp(`${baseUrl}/login`, 35000);

    const chromeBin = findChromeExecutable();
    chromeProc = spawn(
      chromeBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    chrome = await connectChromeCdp(cdpPort);

    // 1. Endpoint inseguro /api/auth/reset-password foi removido (404)
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "adm.e2e@gmail.com", newPassword: "hacked123" }),
    });
    assert.equal(resetRes.status, 404, "Endpoint /api/auth/reset-password não deve mais existir");
    check("Segurança: /api/auth/reset-password removido (retorna 404)");

    // 2. E-mail não autorizado fora de @enova.educacao.ba.gov.br bloqueado com 403
    const deniedReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "convidado.e2e@gmail.com",
        password: "Password123!",
        displayName: "Prof. Convidado",
      }),
    });
    assert.equal(deniedReg.status, 403, "E-mail @gmail.com sem exceção deve receber 403");
    check("Allowlist: e-mail fora de @enova.educacao.ba.gov.br bloqueado com 403");

    // 3. E-mail institucional @enova.educacao.ba.gov.br entra normalmente (isAdmin: false)
    const instReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "prof.inst@enova.educacao.ba.gov.br",
        password: "Password123!",
        displayName: "Prof. Institucional",
      }),
    });
    assert.equal(instReg.status, 201);
    const { token: instToken } = await instReg.json();
    const instAuth = { "Content-Type": "application/json", Authorization: `Bearer ${instToken}` };

    const instMe = await (await fetch(`${baseUrl}/api/auth/me`, { headers: instAuth })).json();
    assert.equal(instMe.user.isAdmin, false);

    // Professor comum NÃO pode acessar /api/admin/** (403)
    const instAdminOverview = await fetch(`${baseUrl}/api/admin/overview`, { headers: instAuth });
    assert.equal(instAdminOverview.status, 403);
    const instAddExc = await fetch(`${baseUrl}/api/admin/exceptions`, {
      method: "POST",
      headers: instAuth,
      body: JSON.stringify({ email: "convidado.e2e@gmail.com" }),
    });
    assert.equal(instAddExc.status, 403);
    check("Allowlist e RBAC: @enova.educacao.ba.gov.br entra (isAdmin=false) e recebe 403 em /api/admin/**");

    // Professor institucional cria uma avaliação
    const instExamRes = await fetch(`${baseUrl}/api/exams`, {
      method: "POST",
      headers: instAuth,
      body: JSON.stringify({ title: "Prova Institucional de História", preset: "standard_2col" }),
    });
    assert.equal(instExamRes.status, 201);
    const { exam: instExam } = await instExamRes.json();

    // 4. ADM (adm.e2e@gmail.com definido em ADMIN_EMAILS) consegue registrar e entrar
    const admReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "adm.e2e@gmail.com",
        password: "AdminPassword123!",
        displayName: "Administrador",
      }),
    });
    assert.equal(admReg.status, 201);
    const { token: admToken } = await admReg.json();
    const admMe = await (
      await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${admToken}` } })
    ).json();
    assert.equal(admMe.user.isAdmin, true);
    check("Perfil ADM: adm.e2e@gmail.com autenticado com isAdmin=true");

    // 5. Login real do ADM no Chrome + verificação da tela /login sem aba "Recuperar"
    await chrome.setViewport(1280, 800, false);
    await chrome.navigate(`${baseUrl}/login`);
    const loginText = await chrome.evalJs(`document.body.innerText`);
    assert.equal(loginText.includes("Recuperar"), false, "Aba Recuperar não deve existir em /login");
    await chrome.setInputValue('input[type="email"]', "adm.e2e@gmail.com");
    await chrome.setInputValue('input[type="password"]', "AdminPassword123!");
    await chrome.evalJs(`document.querySelector('form button[type="submit"]').click()`);
    await chrome.waitFor(`window.location.pathname.includes("/avaliacoes")`);
    await chrome.waitFor(`(document.body.innerText || "").includes("Administração")`, 10000);
    check("UI /login sem aba Recuperar e menu do ADM exibindo 'Administração'");

    // 6. ADM navega para /admin, libera e-mail de exceção e testa acesso liberado -> revogado
    await chrome.navigate(`${baseUrl}/admin`);
    await chrome.waitFor(`(document.body.innerText || "").includes("@enova.educacao.ba.gov.br")`);
    await chrome.setInputValue('input[type="email"]', "convidado.e2e@gmail.com");
    await chrome.setInputValue('input[placeholder*="substituto"]', "Professor substituto");
    await chrome.clickButtonByText("Liberar E-mail");
    await chrome.waitFor(`(document.body.innerText || "").includes("convidado.e2e@gmail.com")`);

    const allowedGuestReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "convidado.e2e@gmail.com",
        password: "Password123!",
        displayName: "Prof. Convidado",
      }),
    });
    assert.equal(allowedGuestReg.status, 201, "Convidado liberado pelo ADM deve conseguir acessar");

    await chrome.clickButtonByText("Revogar");
    await chrome.waitFor(`(document.body.innerText || "").includes("Liberação revogada")`);
    const revokedGuestLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "convidado.e2e@gmail.com", password: "Password123!" }),
    });
    assert.equal(revokedGuestLogin.status, 403, "Após revogar exceção, login deve voltar a ser bloqueado (403)");
    check("Painel /admin: liberação e revogação de e-mail de exceção funcionam de ponta a ponta");

    // 7. ADM visualiza e exclui avaliação de outro professor em /admin
    await chrome.clickButtonByText("Avaliações (");
    await chrome.waitFor(`(document.body.innerText || "").includes("Prova Institucional de História")`);
    await chrome.clickButtonByText("Visualizar");
    await chrome.waitFor(`Boolean(document.querySelector('button[aria-label="Fechar"]'))`);
    await chrome.waitFor(`(document.body.innerText || "").includes("prof.inst@enova.educacao.ba.gov.br")`);
    await chrome.evalJs(`document.querySelector('button[aria-label="Fechar"]').click()`);
    await chrome.clickButtonByText("Excluir");
    await chrome.waitFor(`(document.body.innerText || "").includes("Excluir avaliação (ADM)")`);
    await chrome.clickButtonByText("Excluir só o modelo da prova");
    await chrome.waitFor(`(document.body.innerText || "").includes('excluída.')`);

    const verifyDeleted = await fetch(`${baseUrl}/api/exams/${instExam.id}`, { headers: instAuth });
    assert.equal(verifyDeleted.status, 404, "Avaliação excluída pelo ADM deve retornar 404");
    check("Painel /admin: ADM visualiza e exclui avaliação de outro professor com sucesso");

    // 8. Google OAuth direto PKCE (/api/auth/google -> /auth/callback)
    const startGoogleRes = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
    assert.equal(startGoogleRes.status, 307);
    const googleLocation = startGoogleRes.headers.get("location") || "";
    const parsedGoogleUrl = new URL(googleLocation);
    assert.equal(parsedGoogleUrl.origin, "https://accounts.google.com");
    assert.equal(parsedGoogleUrl.searchParams.get("redirect_uri"), `${baseUrl}/auth/callback`);
    assert.equal(parsedGoogleUrl.searchParams.get("code_challenge_method"), "S256");
    lastCodeChallenge = parsedGoogleUrl.searchParams.get("code_challenge") || "";
    const oauthState = parsedGoogleUrl.searchParams.get("state") || "";
    const stateCookieRaw = startGoogleRes.headers.get("set-cookie") || "";
    const stateCookiePair = stateCookieRaw.split(";")[0];
    assert.ok(stateCookiePair.startsWith("mpmv_google_oauth="), "Cookie mpmv_google_oauth deve ser definido");

    // 8a. State adulterado deve falhar com oauth_state
    const badStateRes = await fetch(`${baseUrl}/auth/callback?code=fake&state=wrong-state`, {
      headers: { Cookie: stateCookiePair },
      redirect: "manual",
    });
    assert.equal(badStateRes.status, 307);
    assert.ok((badStateRes.headers.get("location") || "").includes("error=oauth_state"));

    // 8b. E-mail não autorizado (@gmail.com sem exceção) deve ser bloqueado no callback
    nextMockEmail = "invasor.google@gmail.com";
    const deniedCbRes = await fetch(
      `${baseUrl}/auth/callback?code=authcode-1&state=${encodeURIComponent(oauthState)}`,
      { headers: { Cookie: stateCookiePair }, redirect: "manual" },
    );
    assert.equal(deniedCbRes.status, 307);
    assert.ok((deniedCbRes.headers.get("location") || "").includes("error=unauthorized_email"));

    // 8c. E-mail institucional @enova.educacao.ba.gov.br completa PKCE, recebe mpmv_session e acessa /api/auth/me
    nextMockEmail = "google.prof@enova.educacao.ba.gov.br";
    const okCbRes = await fetch(
      `${baseUrl}/auth/callback?code=authcode-2&state=${encodeURIComponent(oauthState)}`,
      { headers: { Cookie: stateCookiePair }, redirect: "manual" },
    );
    assert.equal(okCbRes.status, 307);
    assert.equal(okCbRes.headers.get("location"), `${baseUrl}/avaliacoes`);
    const cbSetCookies = okCbRes.headers.getSetCookie ? okCbRes.headers.getSetCookie() : [okCbRes.headers.get("set-cookie") || ""];
    const sessionCookie = cbSetCookies.map((c) => c.split(";")[0]).find((c) => c.startsWith("mpmv_session="));
    assert.ok(sessionCookie, "Cookie mpmv_session deve ser criado após callback Google PKCE");
    const meGoogleRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: sessionCookie } });
    assert.equal(meGoogleRes.status, 200);
    const meGoogleData = await meGoogleRes.json();
    assert.equal(meGoogleData.user.email, "google.prof@enova.educacao.ba.gov.br");
    check("Google OAuth direto PKCE: redirect_uri próprio, validação state/PKCE, bloqueio não autorizado e sessão OK");

    // 9. Responsividade mobile 375x667 e 0 erros de console
    await chrome.setViewport(375, 667, true);
    for (const route of ["/admin", "/login"]) {
      await chrome.navigate(`${baseUrl}${route}`);
      const overflow = await chrome.evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
      assert.ok(overflow <= 1, `Overflow horizontal em ${route} (375x667): ${overflow}px`);
    }
    assert.equal(chrome.consoleErrors.length, 0, `Erros no console: ${chrome.consoleErrors.join(" | ")}`);
    assert.equal(chrome.pageExceptions.length, 0, `Exceções JS: ${chrome.pageExceptions.join(" | ")}`);
    check("Responsividade mobile 375x667 (0 overflow) e 0 erros de console em /admin e /login");

    console.log(`\n=== SUCESSO TOTAL E2E AUTH + ADMIN (${passed.length} verificações reais sem bypass) ===`);
  } finally {
    oauthServer.close();
    if (chrome?.ws) {
      try {
        chrome.ws.close();
      } catch {
        // ignore
      }
    }
    killProc(chromeProc);
    killProc(webProc);
    if (hadBackup && backupContent !== null) {
      fs.writeFileSync(localDataFile, backupContent, "utf-8");
    } else if (!hadBackup && fs.existsSync(localDataFile)) {
      fs.rmSync(localDataFile, { force: true });
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error("E2E AUTH + ADMIN FALHOU:", err);
  process.exit(1);
});
