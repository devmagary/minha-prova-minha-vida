import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const rootDir = process.cwd();
const webDir = path.join(rootDir, "apps", "web");
const localDataDir = path.join(webDir, ".local-storage");
const localDataFile = path.join(localDataDir, "mpmv-data.json");
const engineBin = path.join(
  rootDir,
  "services",
  "exam-engine",
  "target",
  "release",
  process.platform === "win32" ? "exam-engine.exe" : "exam-engine",
);
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const userDataDir = path.join(os.tmpdir(), `mpmv-chrome-e2e-${Date.now()}`);

const QR_SECRET = "e2e-qr-secret-real-abcd";
const SESSION_SECRET = "e2e-session-secret-real-abcd";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      s.close(() => resolve(addr.port));
    });
    s.on("error", reject);
  });
}

async function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // ignore until timeout
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timeout aguardando ${url}`);
}

async function connectChromeCdp(debugPort) {
  await waitForHttp(`http://127.0.0.1:${debugPort}/json/version`, 20000);
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  let pageTarget = targets.find((t) => t.type === "page");
  if (!pageTarget) {
    pageTarget = await (
      await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" })
    ).json();
  }
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("Alvo CDP do Chrome indisponível.");
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const pageExceptions = [];
  const loadWaiters = [];

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled") {
      if (msg.params?.type === "error") {
        consoleErrors.push(JSON.stringify(msg.params.args));
      }
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageExceptions.push(JSON.stringify(msg.params.exceptionDetails));
    } else if (msg.method === "Page.loadEventFired") {
      while (loadWaiters.length > 0) loadWaiters.shift()();
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }

  function waitLoad() {
    return new Promise((resolve) => loadWaiters.push(resolve));
  }

  async function navigate(url) {
    const loaded = waitLoad();
    await send("Page.navigate", { url });
    await loaded;
    await new Promise((r) => setTimeout(r, 700));
  }

  async function evalJs(expression) {
    const res = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async function waitFor(predicateJs, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await evalJs(predicateJs);
      if (ok) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Timeout aguardando condição no DOM: ${predicateJs}`);
  }

  async function setViewport(width, height, isMobile) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: isMobile ? 2 : 1,
      mobile: isMobile,
    });
  }

  async function setInputValue(selector, value) {
    const ok = await evalJs(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    assert.equal(ok, true, `Input não encontrado: ${selector}`);
  }

  async function clickButtonByText(textSubstring) {
    const clicked = await evalJs(`(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      let target = buttons.find((b) => (b.textContent || "").includes(${JSON.stringify(textSubstring)}));
      if (!target) {
        const links = Array.from(document.querySelectorAll("a"));
        target = links.find((a) => (a.textContent || "").includes(${JSON.stringify(textSubstring)}));
      }
      if (!target) return null;
      target.click();
      return (target.textContent || "").trim();
    })()`);
    assert.ok(clicked, `Botão/link não encontrado com texto: ${textSubstring}`);
    return clicked;
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");

  return {
    ws,
    navigate,
    evalJs,
    waitFor,
    setViewport,
    setInputValue,
    clickButtonByText,
    consoleErrors,
    pageExceptions,
  };
}

function killProc(proc) {
  if (!proc || !proc.pid || proc.killed) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" });
    } else {
      proc.kill();
    }
  } catch {
    try {
      proc.kill();
    } catch {
      // ignore
    }
  }
}

async function main() {
  assert.equal(fs.existsSync(engineBin), true, `exam-engine ausente em ${engineBin}`);
  assert.equal(fs.existsSync(chromePath), true, `Chrome ausente em ${chromePath}`);

  fs.mkdirSync(localDataDir, { recursive: true });
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });

  const hadBackup = fs.existsSync(localDataFile);
  const backupContent = hadBackup ? fs.readFileSync(localDataFile, "utf-8") : null;
  // Inicia com estado limpo vazio para garantir zero contaminação de dados anteriores
  fs.writeFileSync(
    localDataFile,
    JSON.stringify(
      {
        questions: [],
        classes: [],
        students: [],
        exams: [],
        printJobs: [],
        printVariations: [],
        submissions: [],
        quotas: {},
        users: [],
        examGroups: [],
      },
      null,
      2,
    ),
    "utf-8",
  );

  const enginePort = await getFreePort();
  const webPort = await getFreePort();
  const debugPort = await getFreePort();
  const engineUrl = `http://127.0.0.1:${enginePort}`;
  const baseUrl = `http://127.0.0.1:${webPort}`;

  const engineProc = spawn(engineBin, [], {
    cwd: path.dirname(engineBin),
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(enginePort),
    },
  });
  engineProc.stderr.on("data", (d) => process.stderr.write(`[engine-err] ${d}`));

  const nextBinJs = path.join(webDir, "node_modules", "next", "dist", "bin", "next");
  const webProc = spawn(process.execPath, [nextBinJs, "start", "-p", String(webPort), "-H", "127.0.0.1"], {
    cwd: webDir,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      FORCE_LOCAL_JSON: "true",
      LOCAL_DEV_MODE: "true",
      DATABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      QR_HMAC_SECRET: QR_SECRET,
      SESSION_SECRET: SESSION_SECRET,
      EXAM_ENGINE_URL: engineUrl,
      NEXT_PUBLIC_APP_URL: baseUrl,
    },
  });
  webProc.stderr.on("data", (d) => process.stderr.write(`[next-err] ${d}`));

  const chromeProc = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let chrome = null;
  const passedAssertions = [];
  const check = (name) => {
    passedAssertions.push(name);
    console.log(`[PASS] ${name}`);
  };

  try {
    await waitForHttp(`${engineUrl}/health`, 25000);
    await waitForHttp(`${baseUrl}/login`, 30000);
    chrome = await connectChromeCdp(debugPort);

    // 1. Segurança básica (rotas privadas bloqueadas sem token)
    const unauthJobs = await fetch(`${baseUrl}/api/jobs`);
    assert.equal(unauthJobs.status, 401);
    check("Auth: GET /api/jobs sem sessão retorna 401");

    // 2. Registro real de Professor A e Professor B (sem bypass)
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "profa.e2e@escola.local",
        password: "Password123!",
        displayName: "Prof. Ana E2E",
      }),
    });
    assert.equal(regA.status, 201);
    const { token: tokenA } = await regA.json();
    const authA = { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` };

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "profb.e2e@escola.local",
        password: "Password123!",
        displayName: "Prof. Bruno E2E",
      }),
    });
    assert.equal(regB.status, 201);
    const { token: tokenB } = await regB.json();
    const authB = { "Content-Type": "application/json", Authorization: `Bearer ${tokenB}` };
    check("Auth: Professor A e Professor B registrados via POST /api/auth/register");

    // 3. Criar turma e 2 alunos reais
    const clsRes = await fetch(`${baseUrl}/api/classes`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({ name: "3º Ano E2E", period: "2026.1", institution: "Escola Modelo" }),
    });
    assert.equal(clsRes.status, 201);
    const { classGroup: createdClass } = await clsRes.json();

    const stuRes = await fetch(`${baseUrl}/api/classes/${createdClass.id}/students`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        students: [
          { enrollmentCode: "2026001", fullName: "Maria Silva", lookupPin: "1111" },
          { enrollmentCode: "2026002", fullName: "João Souza", lookupPin: "2222" },
        ],
      }),
    });
    assert.equal(stuRes.status, 201);
    const { students } = await stuRes.json();
    assert.equal(students.length, 2);
    check("Turma e 2 alunos criados via APIs reais");

    // 4. Criar questões e prova completa embaralhada (MC + MC + TF + Open) e compilar PDF real no Rust exam-engine
    const makeOpts5 = (correctIdx) =>
      [0, 1, 2, 3, 4].map((i) => ({
        id: `opt-${i}`,
        text: `Alternativa ${String.fromCharCode(65 + i)}`,
        isCorrect: i === correctIdx,
      }));
    const createQ = async (payload) => {
      const r = await fetch(`${baseUrl}/api/questions`, {
        method: "POST",
        headers: authA,
        body: JSON.stringify(payload),
      });
      assert.equal(r.status, 201, `Falha criando questão: ${await r.clone().text()}`);
      return (await r.json()).question;
    };

    const q1 = await createQ({
      type: "mc",
      stemText: "Qual o resultado de 2 + 2?",
      subjects: ["Matemática"],
      options: makeOpts5(1),
    });
    const q2 = await createQ({
      type: "mc",
      stemText: "Qual a capital do Brasil?",
      subjects: ["Geografia"],
      options: makeOpts5(2),
    });
    const q3 = await createQ({
      type: "tf",
      stemText: "Julgue as afirmações sobre números primos:",
      subjects: ["Matemática"],
      options: [
        { id: "tf0", text: "2 é primo.", isCorrect: true },
        { id: "tf1", text: "4 é primo.", isCorrect: false },
        { id: "tf2", text: "5 é primo.", isCorrect: true },
      ],
    });
    const q4 = await createQ({
      type: "open",
      stemText: "Explique a fórmula de Bhaskara.",
      subjects: ["Matemática"],
      discursiveLines: 4,
    });

    const exRes = await fetch(`${baseUrl}/api/exams`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({ title: "Prova Completa E2E", preset: "ultra_compact" }),
    });
    assert.equal(exRes.status, 201);
    const { exam: createdExam } = await exRes.json();

    const patchEx = await fetch(`${baseUrl}/api/exams/${createdExam.id}`, {
      method: "PATCH",
      headers: authA,
      body: JSON.stringify({
        gradingMode: "free_sum",
        targetTotalScore: 10,
        items: [
          { questionId: q1.id, points: 2.5, pointsLocked: false, discursiveLines: 0, drawingBoxLines: 0 },
          { questionId: q2.id, points: 2.5, pointsLocked: false, discursiveLines: 0, drawingBoxLines: 0 },
          { questionId: q3.id, points: 3, pointsLocked: false, discursiveLines: 0, drawingBoxLines: 0 },
          { questionId: q4.id, points: 2, pointsLocked: false, discursiveLines: 4, drawingBoxLines: 0 },
        ],
      }),
    });
    assert.equal(patchEx.status, 200);

    const genExamRes = await fetch(`${baseUrl}/api/exams/${createdExam.id}/generate`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        action: "compile",
        classId: createdClass.id,
        randomizationMode: "questions_and_items",
      }),
    });
    assert.equal(genExamRes.status, 200, `Falha ao gerar PDF da prova: ${await genExamRes.clone().text()}`);
    const genExamData = await genExamRes.json();
    assert.equal(
      Buffer.from(genExamData.pdfBase64, "base64").slice(0, 5).toString("utf-8"),
      "%PDF-",
    );
    const fullJobId = genExamData.job.id;
    check("Prova Completa compilada em PDF real pelo Rust exam-engine (%PDF-)");

    // 5. Gerar 2 lotes Só Gabarito reais (1 principal nominal + 1 descartável)
    const sgQuestions = [0, 1, 2, 3, 4].map((i) => ({
      order: i + 1,
      type: "mc",
      points: 2,
      nItems: 5,
      correctIndex: (i + 1) % 5, // B, C, D, E, A
    }));
    const genSg1 = await fetch(`${baseUrl}/api/answer-sheets/generate`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        title: "Simulado Só Gabarito E2E",
        preset: "ultra_compact",
        cardsPerPage: 2,
        paperSize: "a4",
        classId: createdClass.id,
        questions: sgQuestions,
      }),
    });
    assert.equal(genSg1.status, 200);
    const sg1Data = await genSg1.json();
    assert.ok(sg1Data.job.publicJobCode.startsWith("SG-"));
    assert.equal(
      Buffer.from(sg1Data.pdfBase64, "base64").slice(0, 5).toString("utf-8"),
      "%PDF-",
    );
    const sgJobId = sg1Data.job.id;

    const genSgDisp = await fetch(`${baseUrl}/api/answer-sheets/generate`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        title: "Lote Teste Para Excluir",
        preset: "economic",
        cardsPerPage: 2,
        paperSize: "a4",
        copiesCount: 2,
        questions: sgQuestions,
      }),
    });
    assert.equal(genSgDisp.status, 200);
    const sgDispData = await genSgDisp.json();
    const sgDispJobId = sgDispData.job.id;
    check("Lotes Só Gabarito compilados em PDF real no exam-engine");

    // Buscar detalhes do lote SG para obter variationCode e QR assinado MPMV2 real
    const sgDetails = await (await fetch(`${baseUrl}/api/jobs/${sgJobId}`, { headers: authA })).json();
    const sgVar0 = sgDetails.variations[0];
    assert.ok(sgVar0.qrPayload.startsWith("MPMV2:"), "QR deve usar formato MPMV2:");

    // 6. BLOCO A — Enviar leitura simulando exatamente a captura do screenshot do usuário (A, B, D, Em branco, Dupla A+C)
    const gradeSg0 = await fetch(`${baseUrl}/api/jobs/${sgJobId}/grade-offline`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        clientSubmissionId: "e2e-sg-0",
        variationCode: sgVar0.variationCode,
        qrRaw: sgVar0.qrPayload,
        studentId: sgVar0.studentId,
        detectedAnswers: [
          { order: 1, type: "mc", status: "marked_single", selectedIndices: [0] }, // A (gab B -> errada)
          { order: 2, type: "mc", status: "marked_single", selectedIndices: [1] }, // B (gab C -> errada)
          { order: 3, type: "mc", status: "marked_single", selectedIndices: [3] }, // D (gab D -> certa! 2.00)
          { order: 4, type: "mc", status: "blank", selectedIndices: [] }, // Em branco
          { order: 5, type: "mc", status: "multiple_marked", selectedIndices: [0, 2] }, // Dupla A, C
        ],
      }),
    });
    assert.equal(gradeSg0.status, 200);
    const { submission: sgSub0 } = await gradeSg0.json();
    assert.equal(sgSub0.status, "pending_review");
    assert.equal(sgSub0.objectiveScore, 2);

    // Liberar como Nota + Gabarito
    const relRes = await fetch(`${baseUrl}/api/jobs/${sgJobId}`, {
      method: "PATCH",
      headers: authA,
      body: JSON.stringify({ releaseLevel: "score_and_key", releaseAt: null }),
    });
    assert.equal(relRes.status, 200);

    // Abrir /resultado no Chrome real (SEM cookie de professor!) e verificar renderização das alternativas
    await chrome.setViewport(1280, 800, false);
    await chrome.navigate(`${baseUrl}/resultado`);
    await chrome.setInputValue('input[placeholder*="Código"]', sgVar0.variationCode);
    await chrome.setInputValue('input[placeholder*="Matrícula"]', "2026001");
    await chrome.clickButtonByText("Consultar");
    await chrome.waitFor(`(document.body.innerText || "").includes("DESEMPENHO POR QUESTÃO") || (document.body.innerText || "").includes("Desempenho por Questão")`);

    const portalText = await chrome.evalJs(`document.body.innerText`);
    assert.ok(portalText.includes("Sua resp.: A"), `Esperava 'Sua resp.: A', obteve:\n${portalText}`);
    assert.ok(portalText.includes("Sua resp.: B"), `Esperava 'Sua resp.: B'`);
    assert.ok(portalText.includes("Sua resp.: D"), `Esperava 'Sua resp.: D'`);
    assert.ok(portalText.includes("Sua resp.: Em branco"), `Esperava 'Sua resp.: Em branco'`);
    assert.ok(portalText.includes("Sua resp.: A, C (dupla)"), `Esperava 'Sua resp.: A, C (dupla)'`);
    assert.equal(portalText.includes("Sua resp.: F"), false, "Regressão: MC mostrou 'F'!");
    assert.equal(portalText.includes("Sua resp.: V"), false, "Regressão: MC mostrou 'V'!");
    assert.equal(portalText.includes("Sua resp.: 3"), false, "Regressão: MC mostrou número '3'!");
    check("Bloco A: /resultado no Chrome exibe letras A/B/D, Em branco e A, C (dupla) corretamente");

    // Verificar também questão V/F no /api/public/result (não pode ignorar tfMarks quando selectedIndices é [])
    const fullDetails = await (await fetch(`${baseUrl}/api/jobs/${fullJobId}`, { headers: authA })).json();
    const fullVar0 = fullDetails.variations[0];
    const fullVar1 = fullDetails.variations[1];
    const tfKeyItem = fullVar0.answerKey.find((ak) => ak.type === "tf");
    const mcItemsVar0 = fullVar0.answerKey.filter((ak) => ak.type === "mc");
    const openItemVar0 = fullVar0.answerKey.find((ak) => ak.type === "open");

    const fullGrade0 = await fetch(`${baseUrl}/api/jobs/${fullJobId}/grade-offline`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        clientSubmissionId: "e2e-full-0",
        variationCode: fullVar0.variationCode,
        qrRaw: fullVar0.qrPayload,
        studentId: fullVar0.studentId,
        detectedAnswers: fullVar0.answerKey.map((ak) => {
          if (ak.type === "mc") {
            const wrongIdx = ((ak.correctIndex ?? 0) + 1) % 5;
            return { order: ak.order, type: "mc", status: "marked_single", selectedIndices: [wrongIdx] };
          }
          if (ak.type === "tf") {
            return { order: ak.order, type: "tf", status: "marked_single", tfMarks: ["T", "F", "blank"] };
          }
          return { order: ak.order, type: "open", status: "open" };
        }),
      }),
    });
    assert.equal(fullGrade0.status, 200);
    const { submission: fullSub0Before } = await fullGrade0.json();
    await fetch(`${baseUrl}/api/jobs/${fullJobId}`, {
      method: "PATCH",
      headers: authA,
      body: JSON.stringify({ releaseLevel: "score_and_key", releaseAt: null }),
    });
    const fullStu0 = students.find((s) => s.id === fullVar0.studentId);
    const tfPortalRes = await (
      await fetch(`${baseUrl}/api/public/result`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examCode: fullVar0.variationCode,
          enrollmentOrPin: fullStu0.enrollmentCode,
        }),
      })
    ).json();
    const tfPortalItem = tfPortalRes.answerKey.find((a) => a.order === tfKeyItem.order);
    assert.deepEqual(tfPortalItem.studentAnswer, ["T", "F", "blank"]);
    check("Bloco A: /api/public/result preserva tfMarks ['T','F','blank'] sem sobrescrever com []");

    // 7. Login REAL como Professor A no Chrome via formulário /login
    await chrome.navigate(`${baseUrl}/login`);
    await chrome.setInputValue('input[type="email"]', "profa.e2e@escola.local");
    await chrome.setInputValue('input[type="password"]', "Password123!");
    await chrome.evalJs(`document.querySelector('form button[type="submit"]').click()`);
    await chrome.waitFor(`window.location.pathname.includes("/avaliacoes")`);
    check("Login real do Professor A no Chrome via formulário /login");

    // 8. BLOCO A (UI) — Conferência interativa e edição manual de bolha em /correcoes/[sgJobId]
    await chrome.navigate(`${baseUrl}/correcoes/${sgJobId}`);
    await chrome.waitFor(`(document.body.innerText || "").includes(${JSON.stringify(sgVar0.variationCode)})`);
    const detailTextBefore = await chrome.evalJs(`document.body.innerText`);
    assert.ok(detailTextBefore.includes("Conferir"), "Selo Conferir deve aparecer");
    assert.ok(detailTextBefore.includes("em branco"), "Motivo 'em branco' deve aparecer");
    assert.ok(detailTextBefore.includes("dupla marcação"), "Motivo 'dupla marcação' deve aparecer");

    await chrome.evalJs(`(() => {
      const targetBtn = Array.from(document.querySelectorAll("button")).find((b) => {
        const txt = (b.textContent || "").trim();
        return txt === "Conferir" || txt.includes("Conferir Respostas");
      });
      if (!targetBtn) throw new Error("Botão Conferir da linha não encontrado");
      targetBtn.click();
    })()`);
    await chrome.waitFor(`(document.body.innerText || "").includes("Ajuste Manual de Bolhas")`);

    // Corrigir Q.4 (gab E -> idx 4) e Q.5 (gab A -> idx 0) dentro do modal interativo
    await chrome.evalJs(`(() => {
      const findQBlock = (label) =>
        Array.from(document.querySelectorAll("div")).find(
          (d) =>
            (d.querySelector(":scope > div span.font-mono")?.textContent || "").trim() === label &&
            d.querySelectorAll("button").length >= 5,
        );
      const q4Block = findQBlock("Q.4");
      const btnE = Array.from(q4Block.querySelectorAll("button")).find((b) => b.textContent.trim() === "E");
      btnE.click();

      const q5Block = findQBlock("Q.5");
      const btnA = Array.from(q5Block.querySelectorAll("button")).find((b) => b.textContent.trim() === "A");
      btnA.click();
    })()`);

    await chrome.clickButtonByText("Confirmar Conferência");
    await chrome.waitFor(`(document.body.innerText || "").includes("Conferida")`);

    const sgDetailsAfter = await (await fetch(`${baseUrl}/api/jobs/${sgJobId}`, { headers: authA })).json();
    assert.equal(sgDetailsAfter.submissions[0].status, "confirmed");
    assert.equal(sgDetailsAfter.submissions[0].objectiveScore, 6); // Q3 (2) + Q4 (2) + Q5 (2)
    assert.equal(sgDetailsAfter.submissions[0].finalScore, 6);

    // Isolamento multi-professor: Professor B recebe 404 ao tentar alterar submissão de A
    const profBSubPatch = await fetch(`${baseUrl}/api/submissions/${sgSub0.id}`, {
      method: "PATCH",
      headers: authB,
      body: JSON.stringify({ status: "pending_review" }),
    });
    assert.equal(profBSubPatch.status, 404);
    check("Bloco A: Edição manual de bolhas + Confirmar Conferência atualiza para 6.00 e selo Conferida (com isolamento 404)");

    // 9. BLOCO B — /so-gabarito Turbo + /avaliacoes filtro Só Gabarito
    await chrome.navigate(`${baseUrl}/so-gabarito`);
    await chrome.waitFor(`(document.body.innerText || "").includes("Colar gabarito rápido")`);
    await chrome.setInputValue(
      'input[placeholder*="letras seguidas"]',
      "Gabarito: 1-B 2-C 3-D 4-A 5-E 6-B 7-C 8-D 9-A 10-E",
    );
    await chrome.clickButtonByText("Aplicar gabarito");
    await chrome.waitFor(`(document.body.innerText || "").includes("Gabarito aplicado em 10 questões.")`);

    await chrome.clickButtonByText("Dividir igualmente");
    await chrome.waitFor(`(document.body.innerText || "").includes("Soma atual: 10.00 pts")`);

    await chrome.clickButtonByText("Gerar PDF Só Gabarito");
    await chrome.waitFor(`(document.body.innerText || "").includes("Ir para Correções deste Lote")`, 25000);
    check("Bloco B: /so-gabarito colagem rápida (10 questões), divisão automática (10.00 pts) e geração PDF real no Chrome");

    await chrome.navigate(`${baseUrl}/avaliacoes`);
    await chrome.waitFor(`(document.body.innerText || "").includes("Prova Completa E2E")`);
    await chrome.clickButtonByText("Só Gabarito");
    await chrome.waitFor(`(document.body.innerText || "").includes("Simulado Só Gabarito E2E")`);
    const avalSgText = await chrome.evalJs(`document.body.innerText`);
    assert.equal(avalSgText.includes("Prova Completa E2E"), false, "Filtro Só Gabarito não deve exibir prova completa");
    check("Bloco B: /avaliacoes exibe e filtra lotes Só Gabarito");

    // 10. BLOCO C — /correcoes (busca, progresso, exclusão em 2 cliques) + /correcoes/[jobId] (acordeão PINs + Faltam Corrigir)
    await chrome.navigate(`${baseUrl}/correcoes`);
    await chrome.waitFor(`(document.body.innerText || "").includes("Lote Teste Para Excluir")`);
    await chrome.setInputValue('input[placeholder*="Buscar por título"]', "Lote Teste Para Excluir");
    await chrome.waitFor(`!(document.body.innerText || "").includes("Simulado Só Gabarito E2E")`);

    // Excluir lote descartável em 2 cliques
    await chrome.clickButtonByText("Excluir");
    await chrome.clickButtonByText("Confirmar exclusão");
    await chrome.waitFor(`(document.body.innerText || "").includes("Nenhum lote encontrado")`);

    const checkDeleted = await fetch(`${baseUrl}/api/jobs/${sgDispJobId}`, { headers: authA });
    assert.equal(checkDeleted.status, 404);

    // Multi-professor: Professor B recebe 404 ao tentar excluir lote de A
    const profBDel = await fetch(`${baseUrl}/api/jobs/${sgJobId}`, {
      method: "DELETE",
      headers: authB,
    });
    assert.equal(profBDel.status, 404);
    check("Bloco C: /correcoes busca e exclui lote em 2 cliques com isolamento 404");

    // Verificar acordeão recolhido e Faltam Corrigir em /correcoes/[sgJobId]
    await chrome.navigate(`${baseUrl}/correcoes/${sgJobId}`);
    await chrome.waitFor(`(document.body.textContent || "").includes("Mostrar códigos e PINs")`);
    const collapsedText = await chrome.evalJs(`document.body.textContent`);
    assert.equal(
      collapsedText.includes(sgDetails.variations[1].variationPin),
      false,
      "PINs devem iniciar recolhidos no acordeão",
    );

    await chrome.clickButtonByText("Mostrar códigos e PINs");
    await chrome.waitFor(`(document.body.textContent || "").includes(${JSON.stringify(sgDetails.variations[1].variationPin)})`);

    await chrome.clickButtonByText("Faltam Corrigir (1)");
    await chrome.waitFor(`(document.body.textContent || "").includes("João Souza")`);
    check("Bloco C: Acordeão de PINs recolhido por padrão e filtro 'Faltam Corrigir (1)' lista João Souza");

    // 11. BLOCO D — Anular questão na UI + alterar gabarito em variações embaralhadas + pós-regrade
    await chrome.navigate(`${baseUrl}/correcoes/${fullJobId}`);
    await chrome.waitFor(`(document.body.innerText || "").includes("Anular / Ajustar Gabarito")`);

    // Verificar presença do botão Copiar Link do Portal (>= 44px)
    const portalBtnHeight = await chrome.evalJs(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) => (x.textContent || "").includes("Copiar Link do Portal"));
      return b ? b.getBoundingClientRect().height : 0;
    })()`);
    assert.ok(portalBtnHeight >= 44, `Botão Copiar Link do Portal altura=${portalBtnHeight}px`);

    // Abrir modal Anular / Ajustar Gabarito na UI para anular a primeira questão MC (ordem em var0)
    const firstMcVar0 = mcItemsVar0[0];
    await chrome.clickButtonByText("Anular / Ajustar Gabarito");
    await chrome.waitFor(`(document.body.innerText || "").includes("Anular Questão ou Ajustar Gabarito Oficial")`);
    await chrome.evalJs(`(() => {
      const sel = document.querySelector("div.fixed select");
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
      setter.call(sel, ${JSON.stringify(String(firstMcVar0.order))});
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await chrome.clickButtonByText("Aplicar e Recalcular Notas");
    await chrome.waitFor(`(document.body.innerText || "").includes("recalculada(s)")`);

    // Verificar no servidor: primeira questão MC anulada em var0 e var1 + submissão 0 recalculada (ganhou +2.50!)
    const fullAfterAnnul = await (await fetch(`${baseUrl}/api/jobs/${fullJobId}`, { headers: authA })).json();
    const annulledV0 = fullAfterAnnul.variations[0].answerKey.find((a) => a.questionId === firstMcVar0.questionId);
    const annulledV1 = fullAfterAnnul.variations[1].answerKey.find((a) => a.questionId === firstMcVar0.questionId);
    assert.equal(annulledV0.annulled, true);
    assert.equal(annulledV1.annulled, true);
    const expectedAfterAnnul = Number((fullSub0Before.objectiveScore + firstMcVar0.points).toFixed(2));
    assert.equal(fullAfterAnnul.submissions[0].objectiveScore, expectedAfterAnnul);

    // Verificar Portal do Aluno exibindo "Anulada" para a questão anulada
    const portalAfterAnnul = await (
      await fetch(`${baseUrl}/api/public/result`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examCode: fullVar0.variationCode,
          enrollmentOrPin: fullStu0.enrollmentCode,
        }),
      })
    ).json();
    const portalAnnulItem = portalAfterAnnul.answerKey.find((a) => a.order === firstMcVar0.order);
    assert.equal(portalAnnulItem.annulled, true);

    // Alterar gabarito oficial da segunda questão MC entre variações embaralhadas via API real /regrade
    const secondMcVar0 = mcItemsVar0[1];
    const newIdxInVar0 = ((secondMcVar0.correctIndex ?? 0) + 1) % 5;
    const baseQOrderEntry = fullVar0.questionOrder.find((q) => q.questionId === secondMcVar0.questionId);
    const canonicalNewIdx = baseQOrderEntry.optionOrder[newIdxInVar0];
    const v1QOrderEntry = fullVar1.questionOrder.find((q) => q.questionId === secondMcVar0.questionId);
    const expectedVar1Idx = v1QOrderEntry.optionOrder.indexOf(canonicalNewIdx);

    const changeKeyRes = await fetch(`${baseUrl}/api/jobs/${fullJobId}/regrade`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        questionOrder: secondMcVar0.order,
        action: "change_key",
        newCorrectIndex: newIdxInVar0,
      }),
    });
    assert.equal(changeKeyRes.status, 200);
    const fullAfterKeyChange = await (await fetch(`${baseUrl}/api/jobs/${fullJobId}`, { headers: authA })).json();
    const keyChangedV1 = fullAfterKeyChange.variations[1].answerKey.find((a) => a.questionId === secondMcVar0.questionId);
    assert.equal(keyChangedV1.correctIndex, expectedVar1Idx);
    // Na submissão 0, o aluno havia marcado exatamente ((correctIndex+1)%5) == newIdxInVar0, então agora passou a acertar (+2.50)!
    assert.equal(
      fullAfterKeyChange.submissions[0].objectiveScore,
      Number((expectedAfterAnnul + secondMcVar0.points).toFixed(2)),
    );

    // Testar correção PÓS-REGRADE (Audit Fix #3): enviar var1 com QR original impresso (pré-anulação) e resposta errada na MC anulada
    const postRegradeGrade1 = await fetch(`${baseUrl}/api/jobs/${fullJobId}/grade-offline`, {
      method: "POST",
      headers: authA,
      body: JSON.stringify({
        clientSubmissionId: "e2e-full-1-post-regrade",
        variationCode: fullVar1.variationCode,
        qrRaw: fullVar1.qrPayload,
        studentId: fullVar1.studentId,
        detectedAnswers: fullVar1.answerKey.map((ak) => {
          if (ak.type === "mc") {
            return { order: ak.order, type: "mc", status: "blank", selectedIndices: [] };
          }
          if (ak.type === "tf") {
            return { order: ak.order, type: "tf", status: "marked_single", tfMarks: ["blank", "blank", "blank"] };
          }
          return { order: ak.order, type: "open", status: "open" };
        }),
      }),
    });
    assert.equal(postRegradeGrade1.status, 200);
    const { submission: postSub1 } = await postRegradeGrade1.json();
    // Mesmo enviando todas em branco pós-impressão, a questão anulada garante 2.50!
    assert.equal(postSub1.objectiveScore, 2.5);

    // Multi-professor: Professor B recebe 404 em /regrade
    const profBRegrade = await fetch(`${baseUrl}/api/jobs/${fullJobId}/regrade`, {
      method: "POST",
      headers: authB,
      body: JSON.stringify({ questionOrder: 1, action: "annul" }),
    });
    assert.equal(profBRegrade.status, 404);
    check("Bloco D: Anulação na UI, mapeamento embaralhado change_key, pós-regrade e isolamento 404 OK");

    // 12. Responsividade Mobile (375x667) e 0 erros de console/exceção
    await chrome.setViewport(375, 667, true);
    for (const route of ["/resultado", "/so-gabarito", "/avaliacoes", "/correcoes", `/correcoes/${sgJobId}`]) {
      await chrome.navigate(`${baseUrl}${route}`);
      const overflow = await chrome.evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
      assert.ok(overflow <= 1, `Overflow horizontal em ${route} (375x667): ${overflow}px`);
    }
    assert.equal(chrome.consoleErrors.length, 0, `Erros no console: ${chrome.consoleErrors.join(" | ")}`);
    assert.equal(chrome.pageExceptions.length, 0, `Exceções JS: ${chrome.pageExceptions.join(" | ")}`);
    check("Responsividade mobile 375x667 (0 overflow) e 0 erros de console em todas as rotas");

    console.log(`\n=== SUCESSO TOTAL E2E (${passedAssertions.length} verificações reais sem bypass) ===`);
  } finally {
    if (chrome?.ws) {
      try {
        chrome.ws.close();
      } catch {
        // ignore
      }
    }
    killProc(chromeProc);
    killProc(webProc);
    killProc(engineProc);

    if (hadBackup && backupContent !== null) {
      fs.writeFileSync(localDataFile, backupContent, "utf-8");
    } else if (!hadBackup && fs.existsSync(localDataFile)) {
      fs.rmSync(localDataFile, { force: true });
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore lingering lock in OS temp
    }
  }
}

main().catch((err) => {
  console.error("E2E FALHOU:", err);
  process.exit(1);
});
