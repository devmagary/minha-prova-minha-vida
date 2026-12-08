import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { createLayoutFromPreset } from "@mpmv/core";
import {
  getAllowedTeacherEmail,
  hashPasswordScrypt,
  isEmailAdmin,
  verifyLocalCredentials,
  verifyPasswordScrypt,
} from "./auth";
import type {
  AdminTeacherSummaryDTO,
  AllowedTeacherExceptionDTO,
  ClassDTO,
  ExamDTO,
  ExamGroupDTO,
  ExamQuestionItemDTO,
  GradingSubmissionDTO,
  PrintJobDTO,
  PrintVariationDTO,
  QuestionDTO,
  StudentDTO,
} from "./types";

export interface LocalUserRecord {
  email: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
}

interface LocalDatabaseState {
  questions: QuestionDTO[];
  classes: ClassDTO[];
  students: StudentDTO[];
  exams: ExamDTO[];
  printJobs: PrintJobDTO[];
  printVariations: PrintVariationDTO[];
  submissions: GradingSubmissionDTO[];
  quotas?: Record<string, { pdfCount: number; omrCount: number }>;
  users?: LocalUserRecord[];
  examGroups?: ExamGroupDTO[];
  allowedExceptions?: AllowedTeacherExceptionDTO[];
}

const DATA_DIR = path.join(process.cwd(), ".local-storage");
const DATA_FILE = path.join(DATA_DIR, "mpmv-data.json");

let pgPool: Pool | null = null;
let pgAvailableChecked: boolean | null = null;

async function getPgPoolIfReachable(): Promise<Pool | null> {
  if (process.env.FORCE_LOCAL_JSON === "true") return null;
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) return null;

  if (pgAvailableChecked === false) return null;

  if (!pgPool) {
    pgPool = new Pool({
      connectionString: dbUrl,
      connectionTimeoutMillis: 700,
      max: 5,
    });
  }

  if (pgAvailableChecked === null) {
    try {
      await pgPool.query("SELECT 1 FROM public.questions LIMIT 1");
      pgAvailableChecked = true;
    } catch {
      pgAvailableChecked = false;
      return null;
    }
  }
  return pgPool;
}

function createInitialSeed(): LocalDatabaseState {
  const now = new Date().toISOString();
  const owner = getAllowedTeacherEmail();
  const q1Id = crypto.randomUUID();
  const q2Id = crypto.randomUUID();
  const q3Id = crypto.randomUUID();
  const classId = crypto.randomUUID();
  const examId = crypto.randomUUID();

  const questions: QuestionDTO[] = [
    {
      id: q1Id,
      shortCode: "MAT001",
      ownerEmail: owner,
      type: "mc",
      language: "pt-BR",
      level: "medio",
      author: "Prof. Magary",
      year: 2026,
      courses: ["Ensino Médio"],
      subjects: ["Matemática", "Álgebra"],
      stemText: "Resolva a equação do 2º grau $x^2 - 5x + 6 = 0$ e indique a soma das raízes reais.",
      stemDoc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Resolva a equação do 2º grau $x^2 - 5x + 6 = 0$ e indique a soma das raízes reais.",
              },
            ],
          },
        ],
      },
      options: [
        { id: crypto.randomUUID(), text: "1", isCorrect: false },
        { id: crypto.randomUUID(), text: "3", isCorrect: false },
        { id: crypto.randomUUID(), text: "5", isCorrect: true },
        { id: crypto.randomUUID(), text: "6", isCorrect: false },
        { id: crypto.randomUUID(), text: "-5", isCorrect: false },
      ],
      discursiveLines: 0,
      drawingBoxLines: 0,
      tfScoringDefault: "proportional",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: q2Id,
      shortCode: "FIS002",
      ownerEmail: owner,
      type: "tf",
      language: "pt-BR",
      level: "medio",
      author: "Prof. Magary",
      year: 2026,
      courses: ["Ensino Médio"],
      subjects: ["Física", "Cinemática"],
      stemText: "Julgue as afirmações sobre Movimento Retilíneo Uniformemente Variado (MRUV):",
      stemDoc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Julgue as afirmações sobre Movimento Retilíneo Uniformemente Variado (MRUV):",
              },
            ],
          },
        ],
      },
      options: [
        { id: crypto.randomUUID(), text: "A aceleração escalar instantânea é constante e diferente de zero.", isCorrect: true },
        { id: crypto.randomUUID(), text: "A velocidade escalar permanece constante ao longo do tempo.", isCorrect: false },
        { id: crypto.randomUUID(), text: "O gráfico da posição em função do tempo é um arco de parábola.", isCorrect: true },
      ],
      discursiveLines: 0,
      drawingBoxLines: 0,
      tfScoringDefault: "proportional",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: q3Id,
      shortCode: "MAT003",
      ownerEmail: owner,
      type: "open",
      language: "pt-BR",
      level: "medio",
      author: "Prof. Magary",
      year: 2026,
      courses: ["Ensino Médio"],
      subjects: ["Matemática", "Geometria"],
      stemText: "Demonstre geometricamente o Teorema de Pitágoras para um triângulo retângulo de catetos $a$ e $b$.",
      stemDoc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Demonstre geometricamente o Teorema de Pitágoras para um triângulo retângulo de catetos $a$ e $b$.",
              },
            ],
          },
        ],
      },
      options: [],
      discursiveLines: 4,
      drawingBoxLines: 5,
      tfScoringDefault: "proportional",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const classes: ClassDTO[] = [
    {
      id: classId,
      ownerEmail: owner,
      name: "3º Ano A — 2026",
      period: "2026.1",
      institution: "Colégio Modelo",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const students: StudentDTO[] = [
    {
      id: crypto.randomUUID(),
      classId,
      enrollmentCode: "2026001",
      fullName: "Ana Beatriz Costa",
      lookupPin: "1234",
      archived: false,
      createdAt: now,
    },
    {
      id: crypto.randomUUID(),
      classId,
      enrollmentCode: "2026002",
      fullName: "Bruno Henrique Silva",
      lookupPin: "5678",
      archived: false,
      createdAt: now,
    },
  ];

  const examItems: ExamQuestionItemDTO[] = [
    {
      id: crypto.randomUUID(),
      examId,
      questionId: q1Id,
      position: 1,
      points: 3,
      pointsLocked: false,
      discursiveLines: 0,
      drawingBoxLines: 0,
    },
    {
      id: crypto.randomUUID(),
      examId,
      questionId: q2Id,
      position: 2,
      points: 3,
      pointsLocked: false,
      discursiveLines: 0,
      drawingBoxLines: 0,
    },
    {
      id: crypto.randomUUID(),
      examId,
      questionId: q3Id,
      position: 3,
      points: 4,
      pointsLocked: true,
      discursiveLines: 4,
      drawingBoxLines: 5,
    },
  ];

  const exams: ExamDTO[] = [
    {
      id: examId,
      ownerEmail: owner,
      title: "Avaliação Bimestral — Matemática e Física",
      deliveryMode: "printed",
      gradingMode: "target_auto",
      targetTotalScore: 10,
      tfScoringMode: "proportional",
      headerConfig: {
        institution: "Colégio Modelo",
        department: "Ciências Exatas",
        course: "Ensino Médio",
        discipline: "Matemática & Física",
        professor: "Prof. Magary",
        className: "3º Ano A",
        dateLabel: "",
        instructions: "Leia com atenção antes de preencher o cartão-resposta.",
      },
      layoutConfig: createLayoutFromPreset("ultra_compact", { duplex: false }),
      releaseLevel: "private",
      releaseAt: null,
      items: examItems,
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    questions,
    classes,
    students,
    exams,
    printJobs: [],
    printVariations: [],
    submissions: [],
  };
}

function readLocalState(): LocalDatabaseState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  let state: LocalDatabaseState;
  if (!fs.existsSync(DATA_FILE)) {
    state = createInitialSeed();
  } else {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    state = JSON.parse(raw) as LocalDatabaseState;
  }

  let mutated = false;
  if (!Array.isArray(state.examGroups)) {
    state.examGroups = [];
    mutated = true;
  }
  if (!Array.isArray(state.users)) {
    state.users = [];
    mutated = true;
  }
  const defaultEmail = getAllowedTeacherEmail();
  if (!state.users.some((u) => u.email.toLowerCase() === defaultEmail)) {
    const defaultPass = (process.env.LOCAL_TEACHER_PASSWORD || "dev-local-123").trim();
    state.users.push({
      email: defaultEmail,
      displayName: "Professor Principal",
      passwordHash: hashPasswordScrypt(defaultPass),
      createdAt: new Date().toISOString(),
    });
    mutated = true;
  }
  if (!fs.existsSync(DATA_FILE) || mutated) {
    writeLocalState(state);
  }
  return state;
}

export async function registerLocalUser(input: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ email: string; displayName: string }> {
  const email = input.email.trim().toLowerCase();
  const displayName = (input.displayName || email.split("@")[0] || "Professor").trim();
  const state = readLocalState();
  const users = state.users ?? [];
  if (users.some((u) => u.email.toLowerCase() === email)) {
    throw new Error("Este e-mail já está cadastrado.");
  }
  const passwordHash = hashPasswordScrypt(input.password);
  users.push({
    email,
    displayName,
    passwordHash,
    createdAt: new Date().toISOString(),
  });
  state.users = users;
  writeLocalState(state);

  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.teacher_profiles (email, display_name, is_verified)
       VALUES ($1, $2, false)
       ON CONFLICT (email) DO NOTHING`,
      [email, displayName],
    );
  }
  return { email, displayName };
}

export function authenticateLocalUser(email: string, password: string): boolean {
  const normalized = email.trim().toLowerCase();
  const state = readLocalState();
  const user = (state.users ?? []).find((u) => u.email.toLowerCase() === normalized);
  if (user) {
    return verifyPasswordScrypt(password, user.passwordHash);
  }
  return verifyLocalCredentials(normalized, password);
}

export async function upsertTeacherProfile(
  email: string,
  displayName?: string,
  isVerified = true,
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return;
  const cleanName = (displayName || normalized.split("@")[0] || "Professor").trim();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.teacher_profiles (email, display_name, is_verified)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE
       SET display_name = CASE
             WHEN coalesce(trim(public.teacher_profiles.display_name), '') = '' THEN EXCLUDED.display_name
             ELSE public.teacher_profiles.display_name
           END,
           is_verified = public.teacher_profiles.is_verified OR EXCLUDED.is_verified`,
      [normalized, cleanName, isVerified],
    );
    return;
  }
  const state = readLocalState();
  const users = state.users ?? [];
  if (!users.some((u) => u.email.toLowerCase() === normalized)) {
    users.push({
      email: normalized,
      displayName: cleanName,
      passwordHash: "",
      createdAt: new Date().toISOString(),
    });
    state.users = users;
    writeLocalState(state);
  }
}

export async function listAllowedTeacherExceptions(): Promise<AllowedTeacherExceptionDTO[]> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    try {
      const { rows } = await pool.query(
        `SELECT email, note, added_by, created_at
         FROM public.allowed_teacher_exceptions
         ORDER BY created_at DESC`,
      );
      return rows.map((r) => ({
        email: String(r.email).toLowerCase(),
        note: String(r.note || ""),
        addedBy: String(r.added_by || ""),
        createdAt: new Date(r.created_at).toISOString(),
      }));
    } catch {
      return [];
    }
  }
  const state = readLocalState();
  return [...(state.allowedExceptions ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function addAllowedTeacherException(input: {
  email: string;
  addedBy: string;
  note?: string;
}): Promise<AllowedTeacherExceptionDTO> {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("Informe um e-mail válido.");
  }
  const note = (input.note || "").trim().slice(0, 200);
  const addedBy = input.addedBy.trim().toLowerCase();
  const now = new Date().toISOString();

  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `INSERT INTO public.allowed_teacher_exceptions (email, note, added_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE
       SET note = EXCLUDED.note, added_by = EXCLUDED.added_by
       RETURNING email, note, added_by, created_at`,
      [email, note, addedBy],
    );
    const r = rows[0]!;
    return {
      email: String(r.email).toLowerCase(),
      note: String(r.note || ""),
      addedBy: String(r.added_by || ""),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  const state = readLocalState();
  const list = state.allowedExceptions ?? [];
  const next: AllowedTeacherExceptionDTO = { email, note, addedBy, createdAt: now };
  const idx = list.findIndex((item) => item.email.toLowerCase() === email);
  if (idx >= 0) {
    list[idx] = next;
  } else {
    list.unshift(next);
  }
  state.allowedExceptions = list;
  writeLocalState(state);
  return next;
}

export async function removeAllowedTeacherException(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(
      `DELETE FROM public.allowed_teacher_exceptions WHERE lower(email) = $1`,
      [normalized],
    );
    return (res.rowCount ?? 0) > 0;
  }
  const state = readLocalState();
  const prev = state.allowedExceptions ?? [];
  const next = prev.filter((item) => item.email.toLowerCase() !== normalized);
  if (next.length === prev.length) return false;
  state.allowedExceptions = next;
  writeLocalState(state);
  return true;
}

export async function adminListAllTeachers(): Promise<AdminTeacherSummaryDTO[]> {
  const exceptions = await listAllowedTeacherExceptions();
  const excSet = new Set(exceptions.map((e) => e.email.toLowerCase()));
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`
      WITH all_emails AS (
        SELECT lower(email) AS email, display_name FROM public.teacher_profiles
        UNION
        SELECT DISTINCT lower(owner_email) AS email, '' AS display_name FROM public.exams WHERE owner_email <> ''
        UNION
        SELECT DISTINCT lower(owner_email) AS email, '' AS display_name FROM public.print_jobs WHERE owner_email <> ''
      ),
      dedup AS (
        SELECT email, max(display_name) AS display_name
        FROM all_emails
        GROUP BY email
      )
      SELECT d.email,
             d.display_name,
             (SELECT count(*) FROM public.exams e WHERE lower(e.owner_email) = d.email)::int AS exam_count,
             (SELECT count(*) FROM public.print_jobs pj WHERE lower(pj.owner_email) = d.email)::int AS job_count
      FROM dedup d
      ORDER BY d.email ASC
    `);
    return rows.map((r) => {
      const email = String(r.email).toLowerCase();
      return {
        email,
        displayName: String(r.display_name || email.split("@")[0] || "Professor"),
        isAdmin: isEmailAdmin(email),
        isException: excSet.has(email),
        examCount: Number(r.exam_count ?? 0),
        jobCount: Number(r.job_count ?? 0),
      };
    });
  }

  const state = readLocalState();
  const map = new Map<string, { displayName: string; examCount: number; jobCount: number }>();
  for (const u of state.users ?? []) {
    const em = u.email.toLowerCase();
    map.set(em, { displayName: u.displayName || em.split("@")[0] || "Professor", examCount: 0, jobCount: 0 });
  }
  for (const e of state.exams) {
    const em = e.ownerEmail.toLowerCase();
    const cur = map.get(em) ?? { displayName: em.split("@")[0] || "Professor", examCount: 0, jobCount: 0 };
    cur.examCount += 1;
    map.set(em, cur);
  }
  for (const pj of state.printJobs) {
    const em = pj.ownerEmail.toLowerCase();
    const cur = map.get(em) ?? { displayName: em.split("@")[0] || "Professor", examCount: 0, jobCount: 0 };
    cur.jobCount += 1;
    map.set(em, cur);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([email, info]) => ({
      email,
      displayName: info.displayName,
      isAdmin: isEmailAdmin(email),
      isException: excSet.has(email),
      examCount: info.examCount,
      jobCount: info.jobCount,
    }));
}

export async function adminListAllExams(): Promise<
  Array<{
    id: string;
    ownerEmail: string;
    title: string;
    itemsCount: number;
    targetTotalScore: number;
    paperSize: string;
    preset: string;
    printJobCount: number;
    createdAt: string;
    updatedAt: string;
  }>
> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`
      SELECT e.id, e.owner_email, e.title, e.target_total_score, e.layout_config, e.created_at, e.updated_at,
             (SELECT count(*) FROM public.exam_questions eq WHERE eq.exam_id = e.id)::int AS items_count,
             (SELECT count(*) FROM public.print_jobs pj WHERE pj.exam_id = e.id)::int AS print_job_count
      FROM public.exams e
      ORDER BY e.updated_at DESC
    `);
    return rows.map((r) => ({
      id: r.id,
      ownerEmail: String(r.owner_email || "").toLowerCase(),
      title: String(r.title || "Sem título"),
      itemsCount: Number(r.items_count ?? 0),
      targetTotalScore: Number(r.target_total_score ?? 0),
      paperSize: String(r.layout_config?.paperSize || "a4"),
      preset: String(r.layout_config?.preset || "standard_2col"),
      printJobCount: Number(r.print_job_count ?? 0),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  const state = readLocalState();
  return [...state.exams]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((e) => ({
      id: e.id,
      ownerEmail: e.ownerEmail.toLowerCase(),
      title: e.title,
      itemsCount: e.items.length,
      targetTotalScore: e.targetTotalScore,
      paperSize: e.layoutConfig?.paperSize || "a4",
      preset: e.layoutConfig?.preset || "standard_2col",
      printJobCount: state.printJobs.filter((pj) => pj.examId === e.id).length,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    }));
}

export async function adminListAllPrintJobs(): Promise<
  Array<PrintJobDTO & { submissionCount: number; pendingReviewCount: number }>
> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`
      SELECT pj.*,
             (SELECT count(*) FROM public.grading_submissions gs JOIN public.print_variations pv ON pv.id = gs.variation_id WHERE pv.print_job_id = pj.id)::int AS sub_count,
             (SELECT count(*) FROM public.grading_submissions gs JOIN public.print_variations pv ON pv.id = gs.variation_id WHERE pv.print_job_id = pj.id AND gs.status = 'pending_review')::int AS pending_count
      FROM public.print_jobs pj
      ORDER BY pj.created_at DESC
    `);
    return rows.map((r) => ({
      id: r.id,
      ownerEmail: String(r.owner_email || "").toLowerCase(),
      publicJobCode: r.public_job_code,
      examId: r.exam_id,
      classId: r.class_id,
      title: r.title,
      isAnswerSheetOnly: r.is_answer_sheet_only,
      randomizationMode: r.randomization_mode,
      tfScoringMode: r.tf_scoring_mode,
      totalVariations: r.total_variations,
      frozenLayout: r.frozen_layout,
      frozenAnswerSheetSpec: r.frozen_answer_sheet_spec,
      releaseLevel: r.release_level,
      releaseAt: r.release_at ? new Date(r.release_at).toISOString() : null,
      pdfStoragePath: r.pdf_storage_path,
      createdAt: new Date(r.created_at).toISOString(),
      submissionCount: Number(r.sub_count ?? 0),
      pendingReviewCount: Number(r.pending_count ?? 0),
    }));
  }

  const state = readLocalState();
  return [...state.printJobs]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((j) => {
      const varIds = new Set(state.printVariations.filter((v) => v.printJobId === j.id).map((v) => v.id));
      const jobSubs = state.submissions.filter((s) => varIds.has(s.variationId));
      return {
        ...j,
        ownerEmail: j.ownerEmail.toLowerCase(),
        submissionCount: jobSubs.length,
        pendingReviewCount: jobSubs.filter((s) => s.status === "pending_review").length,
      };
    });
}

export async function adminGetExamById(id: string): Promise<ExamDTO | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT owner_email FROM public.exams WHERE id=$1 LIMIT 1`, [id]);
    const owner = rows[0]?.owner_email;
    if (!owner) return null;
    return getExamById(id, String(owner), { internalUnmasked: true });
  }
  const state = readLocalState();
  const found = state.exams.find((e) => e.id === id);
  if (!found) return null;
  return getExamById(id, found.ownerEmail, { internalUnmasked: true });
}

export async function adminGetPrintJobDetails(jobIdOrCode: string) {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT owner_email FROM public.print_jobs WHERE id::text=$1 OR lower(public_job_code)=lower($1) LIMIT 1`,
      [jobIdOrCode],
    );
    const owner = rows[0]?.owner_email;
    if (!owner) return null;
    return getPrintJobDetails(jobIdOrCode, String(owner));
  }
  const state = readLocalState();
  const found = state.printJobs.find(
    (j) => j.id === jobIdOrCode || j.publicJobCode.toLowerCase() === jobIdOrCode.toLowerCase(),
  );
  if (!found) return null;
  return getPrintJobDetails(jobIdOrCode, found.ownerEmail);
}

export async function adminDeleteExam(
  id: string,
  options?: { deleteJobs?: boolean },
): Promise<{ deleted: boolean; deletedJobIds: string[] }> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT owner_email FROM public.exams WHERE id=$1 LIMIT 1`, [id]);
    const owner = rows[0]?.owner_email;
    if (!owner) return { deleted: false, deletedJobIds: [] };
    return deleteExam(id, String(owner), options);
  }
  const state = readLocalState();
  const found = state.exams.find((e) => e.id === id);
  if (!found) return { deleted: false, deletedJobIds: [] };
  return deleteExam(id, found.ownerEmail, options);
}

export async function adminDeletePrintJob(jobIdOrCode: string): Promise<boolean> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT owner_email FROM public.print_jobs WHERE id::text=$1 OR lower(public_job_code)=lower($1) LIMIT 1`,
      [jobIdOrCode],
    );
    const owner = rows[0]?.owner_email;
    if (!owner) return false;
    return deletePrintJob(jobIdOrCode, String(owner));
  }
  const state = readLocalState();
  const found = state.printJobs.find(
    (j) => j.id === jobIdOrCode || j.publicJobCode.toLowerCase() === jobIdOrCode.toLowerCase(),
  );
  if (!found) return false;
  return deletePrintJob(jobIdOrCode, found.ownerEmail);
}

function writeLocalState(state: LocalDatabaseState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmpFile, DATA_FILE);
}

function makeShortCode(): string {
  return `Q${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function listQuestions(
  ownerEmail: string,
  filter?: {
    q?: string;
    type?: string;
    level?: string;
    subject?: string;
    scope?: "mine" | "group" | "all";
  },
): Promise<QuestionDTO[]> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const scope = filter?.scope || "mine";
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const clauses: string[] = [];
    const params: unknown[] = [normalizedOwner];
    if (scope === "mine") {
      clauses.push(`lower(owner_email) = $1`);
    } else if (scope === "group") {
      clauses.push(
        `lower(owner_email) <> $1 AND EXISTS (
          SELECT 1 FROM public.exam_questions eq
          JOIN public.exam_groups eg ON eg.exam_id = eq.exam_id
          JOIN public.exam_group_members egm ON egm.group_id = eg.id
          WHERE eq.question_id = public.questions.id
            AND eg.share_questions_visible = true
            AND lower(egm.member_email) = $1
        )`,
      );
    } else {
      clauses.push(
        `(lower(owner_email) = $1 OR EXISTS (
          SELECT 1 FROM public.exam_questions eq
          JOIN public.exam_groups eg ON eg.exam_id = eq.exam_id
          JOIN public.exam_group_members egm ON egm.group_id = eg.id
          WHERE eq.question_id = public.questions.id
            AND eg.share_questions_visible = true
            AND lower(egm.member_email) = $1
        ))`,
      );
    }
    if (filter?.type) {
      params.push(filter.type);
      clauses.push(`type = $${params.length}`);
    }
    if (filter?.level) {
      params.push(filter.level);
      clauses.push(`level = $${params.length}`);
    }
    if (filter?.subject) {
      params.push(filter.subject);
      clauses.push(`$${params.length} = ANY(subjects)`);
    }
    if (filter?.q) {
      params.push(`%${filter.q}%`);
      clauses.push(`(stem_text ILIKE $${params.length} OR short_code ILIKE $${params.length})`);
    }
    const whereSql = `WHERE ${clauses.join(" AND ")}`;
    const { rows } = await pool.query(
      `SELECT id, short_code, owner_email, type, language, level, author, year, courses, subjects, stem_text, stem_doc, options, discursive_lines, drawing_box_lines, tf_scoring_default, created_at, updated_at
       FROM public.questions ${whereSql} ORDER BY created_at DESC LIMIT 300`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      shortCode: r.short_code,
      ownerEmail: r.owner_email,
      type: r.type,
      language: r.language,
      level: r.level,
      author: r.author,
      year: r.year,
      courses: r.courses ?? [],
      subjects: r.subjects ?? [],
      stemText: r.stem_text,
      stemDoc: r.stem_doc,
      options: r.options ?? [],
      discursiveLines: r.discursive_lines,
      drawingBoxLines: r.drawing_box_lines,
      tfScoringDefault: r.tf_scoring_default,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  const state = readLocalState();
  const visibleSharedQuestionIds = new Set<string>();
  if (scope !== "mine") {
    const groups = (state.examGroups ?? []).filter(
      (g) => g.shareQuestionsVisible && g.members.some((m) => m.toLowerCase() === normalizedOwner),
    );
    for (const g of groups) {
      const ex = state.exams.find((e) => e.id === g.examId);
      if (ex) {
        for (const it of ex.items) visibleSharedQuestionIds.add(it.questionId);
      }
    }
  }

  return state.questions.filter((item) => {
    const isOwn = item.ownerEmail.toLowerCase() === normalizedOwner;
    const isShared = visibleSharedQuestionIds.has(item.id) && !isOwn;
    if (scope === "mine" && !isOwn) return false;
    if (scope === "group" && !isShared) return false;
    if (scope === "all" && !isOwn && !isShared) return false;

    if (filter?.type && item.type !== filter.type) return false;
    if (filter?.level && item.level !== filter.level) return false;
    if (filter?.subject && !item.subjects.some((s) => s.toLowerCase().includes(filter.subject!.toLowerCase()))) {
      return false;
    }
    if (filter?.q) {
      const term = filter.q.toLowerCase();
      const hay = `${item.shortCode} ${item.stemText} ${item.subjects.join(" ")} ${item.courses.join(" ")}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

export async function createQuestion(
  input: Omit<QuestionDTO, "id" | "shortCode" | "ownerEmail" | "createdAt" | "updatedAt"> & {
    ownerEmail: string;
    shortCode?: string;
  },
): Promise<QuestionDTO> {
  const now = new Date().toISOString();
  const record: QuestionDTO = {
    ...input,
    id: crypto.randomUUID(),
    shortCode: input.shortCode || makeShortCode(),
    createdAt: now,
    updatedAt: now,
  };

  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.questions (id, short_code, owner_email, type, language, level, author, year, courses, subjects, stem_text, stem_doc, options, discursive_lines, drawing_box_lines, tf_scoring_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        record.id,
        record.shortCode,
        record.ownerEmail,
        record.type,
        record.language,
        record.level,
        record.author,
        record.year,
        record.courses,
        record.subjects,
        record.stemText,
        JSON.stringify(record.stemDoc),
        JSON.stringify(record.options),
        record.discursiveLines,
        record.drawingBoxLines,
        record.tfScoringDefault,
      ],
    );
    return record;
  }

  const state = readLocalState();
  state.questions.unshift(record);
  writeLocalState(state);
  return record;
}

export async function updateQuestion(
  id: string,
  ownerEmail: string,
  patch: Partial<QuestionDTO>,
): Promise<QuestionDTO | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const existing = (await listQuestions(normalizedOwner, { scope: "mine" })).find((q) => q.id === id);
    if (!existing) return null;
    const merged: QuestionDTO = { ...existing, ...patch, id, ownerEmail: existing.ownerEmail, updatedAt: new Date().toISOString() };
    await pool.query(
      `UPDATE public.questions SET type=$2, language=$3, level=$4, author=$5, year=$6, courses=$7, subjects=$8, stem_text=$9, stem_doc=$10, options=$11, discursive_lines=$12, drawing_box_lines=$13, tf_scoring_default=$14, updated_at=now() WHERE id=$1 AND lower(owner_email)=$15`,
      [
        id,
        merged.type,
        merged.language,
        merged.level,
        merged.author,
        merged.year,
        merged.courses,
        merged.subjects,
        merged.stemText,
        JSON.stringify(merged.stemDoc),
        JSON.stringify(merged.options),
        merged.discursiveLines,
        merged.drawingBoxLines,
        merged.tfScoringDefault,
        normalizedOwner,
      ],
    );
    return merged;
  }

  const state = readLocalState();
  const idx = state.questions.findIndex((q) => q.id === id && q.ownerEmail.toLowerCase() === normalizedOwner);
  if (idx < 0) return null;
  const current = state.questions[idx]!;
  const updated: QuestionDTO = { ...current, ...patch, id, ownerEmail: current.ownerEmail, updatedAt: new Date().toISOString() };
  state.questions[idx] = updated;
  writeLocalState(state);
  return updated;
}

export async function deleteQuestion(id: string, ownerEmail: string): Promise<boolean> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(`DELETE FROM public.questions WHERE id=$1 AND lower(owner_email)=$2`, [
      id,
      normalizedOwner,
    ]);
    return (res.rowCount ?? 0) > 0;
  }
  const state = readLocalState();
  const prevLen = state.questions.length;
  state.questions = state.questions.filter(
    (q) => !(q.id === id && q.ownerEmail.toLowerCase() === normalizedOwner),
  );
  writeLocalState(state);
  return state.questions.length < prevLen;
}

export async function listClasses(ownerEmail: string): Promise<Array<ClassDTO & { studentCount: number }>> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT c.*, (SELECT count(*) FROM public.students s WHERE s.class_id = c.id AND NOT s.archived)::int AS student_count
       FROM public.classes c WHERE lower(c.owner_email) = $1 ORDER BY c.created_at DESC`,
      [normalizedOwner],
    );
    return rows.map((r) => ({
      id: r.id,
      ownerEmail: r.owner_email,
      name: r.name,
      period: r.period,
      institution: r.institution,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      studentCount: r.student_count ?? 0,
    }));
  }

  const state = readLocalState();
  return state.classes
    .filter((c) => c.ownerEmail.toLowerCase() === normalizedOwner)
    .map((c) => ({
      ...c,
      studentCount: state.students.filter((s) => s.classId === c.id && !s.archived).length,
    }));
}

export async function createClass(input: {
  ownerEmail: string;
  name: string;
  period: string;
  institution: string;
}): Promise<ClassDTO> {
  const now = new Date().toISOString();
  const record: ClassDTO = {
    id: crypto.randomUUID(),
    ownerEmail: input.ownerEmail,
    name: input.name,
    period: input.period,
    institution: input.institution,
    createdAt: now,
    updatedAt: now,
  };
  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.classes (id, owner_email, name, period, institution) VALUES ($1,$2,$3,$4,$5)`,
      [record.id, record.ownerEmail, record.name, record.period, record.institution],
    );
    return record;
  }
  const state = readLocalState();
  state.classes.unshift(record);
  writeLocalState(state);
  return record;
}

export async function listStudentsByClass(classId: string, ownerEmail: string): Promise<StudentDTO[]> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT s.* FROM public.students s
       JOIN public.classes c ON c.id = s.class_id
       WHERE s.class_id=$1 AND lower(c.owner_email)=$2 AND NOT s.archived ORDER BY s.full_name ASC`,
      [classId, normalizedOwner],
    );
    return rows.map((r) => ({
      id: r.id,
      classId: r.class_id,
      enrollmentCode: r.enrollment_code,
      fullName: r.full_name,
      lookupPin: r.lookup_pin,
      archived: r.archived,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }
  const state = readLocalState();
  const cls = state.classes.find((c) => c.id === classId && c.ownerEmail.toLowerCase() === normalizedOwner);
  if (!cls) return [];
  return state.students.filter((s) => s.classId === classId && !s.archived);
}

export async function listAllStudents(ownerEmail: string): Promise<StudentDTO[]> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT s.* FROM public.students s
       JOIN public.classes c ON c.id = s.class_id
       WHERE lower(c.owner_email)=$1 AND NOT s.archived ORDER BY s.full_name ASC`,
      [normalizedOwner],
    );
    return rows.map((r) => ({
      id: r.id,
      classId: r.class_id,
      enrollmentCode: r.enrollment_code,
      fullName: r.full_name,
      lookupPin: r.lookup_pin,
      archived: r.archived,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }
  const state = readLocalState();
  const ownClassIds = new Set(
    state.classes.filter((c) => c.ownerEmail.toLowerCase() === normalizedOwner).map((c) => c.id),
  );
  return state.students.filter((s) => ownClassIds.has(s.classId) && !s.archived);
}

export async function upsertStudentsBulk(
  classId: string,
  ownerEmail: string,
  entries: Array<{ enrollmentCode: string; fullName: string; lookupPin?: string | null }>,
): Promise<StudentDTO[]> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const now = new Date().toISOString();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows: clsRows } = await pool.query(
      `SELECT id FROM public.classes WHERE id=$1 AND lower(owner_email)=$2`,
      [classId, normalizedOwner],
    );
    if (!clsRows[0]) throw new Error("Turma não encontrada para este professor.");
    const results: StudentDTO[] = [];
    for (const item of entries) {
      const id = crypto.randomUUID();
      const { rows } = await pool.query(
        `INSERT INTO public.students (id, class_id, enrollment_code, full_name, lookup_pin)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (class_id, enrollment_code)
         DO UPDATE SET full_name = EXCLUDED.full_name, lookup_pin = coalesce(EXCLUDED.lookup_pin, public.students.lookup_pin)
         RETURNING *`,
        [id, classId, item.enrollmentCode.trim(), item.fullName.trim(), item.lookupPin?.trim() || null],
      );
      const r = rows[0];
      results.push({
        id: r.id,
        classId: r.class_id,
        enrollmentCode: r.enrollment_code,
        fullName: r.full_name,
        lookupPin: r.lookup_pin,
        archived: r.archived,
        createdAt: new Date(r.created_at).toISOString(),
      });
    }
    return results;
  }

  const state = readLocalState();
  const cls = state.classes.find((c) => c.id === classId && c.ownerEmail.toLowerCase() === normalizedOwner);
  if (!cls) throw new Error("Turma não encontrada para este professor.");
  const addedOrUpdated: StudentDTO[] = [];
  for (const item of entries) {
    const code = item.enrollmentCode.trim();
    const name = item.fullName.trim();
    if (!code || !name) continue;
    const idx = state.students.findIndex(
      (s) => s.classId === classId && s.enrollmentCode.toLowerCase() === code.toLowerCase(),
    );
    if (idx >= 0) {
      const existing = state.students[idx]!;
      const next: StudentDTO = {
        ...existing,
        fullName: name,
        lookupPin: item.lookupPin?.trim() || existing.lookupPin,
      };
      state.students[idx] = next;
      addedOrUpdated.push(next);
    } else {
      const created: StudentDTO = {
        id: crypto.randomUUID(),
        classId,
        enrollmentCode: code,
        fullName: name,
        lookupPin: item.lookupPin?.trim() || null,
        archived: false,
        createdAt: now,
      };
      state.students.push(created);
      addedOrUpdated.push(created);
    }
  }
  writeLocalState(state);
  return addedOrUpdated;
}

function maskQuestionIfColleagueHidden(
  question: QuestionDTO | undefined,
  requesterEmail: string,
  shareQuestionsVisible: boolean,
  internalUnmasked = false,
): QuestionDTO | undefined {
  if (!question) return undefined;
  if (internalUnmasked) return question;
  if (question.ownerEmail.toLowerCase() === requesterEmail.toLowerCase()) return question;
  if (shareQuestionsVisible) return question;
  return {
    ...question,
    stemText: "Questão privada do colega (visualização oculta por padrão)",
    stemDoc: { type: "doc", content: [] },
    options: [],
  };
}

export async function listExams(
  ownerEmail: string,
  scope: "all" | "mine" | "group" = "all",
): Promise<ExamDTO[]> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    let querySql = `
      SELECT DISTINCT e.id, e.created_at FROM public.exams e
      LEFT JOIN public.exam_groups eg ON eg.exam_id = e.id
      LEFT JOIN public.exam_group_members egm ON egm.group_id = eg.id
      WHERE `;
    if (scope === "mine") {
      querySql += `lower(e.owner_email) = $1`;
    } else if (scope === "group") {
      querySql += `eg.id IS NOT NULL AND (lower(e.owner_email) = $1 OR lower(egm.member_email) = $1)`;
    } else {
      querySql += `lower(e.owner_email) = $1 OR lower(egm.member_email) = $1`;
    }
    querySql += ` ORDER BY e.created_at DESC`;
    const { rows } = await pool.query(querySql, [normalizedOwner]);
    const exams: ExamDTO[] = [];
    for (const r of rows) {
      const full = await getExamById(r.id, normalizedOwner);
      if (full) exams.push(full);
    }
    return exams;
  }

  const state = readLocalState();
  const qMap = new Map(state.questions.map((q) => [q.id, q]));
  const groupsByExam = new Map((state.examGroups ?? []).map((g) => [g.examId, g]));

  return state.exams
    .filter((e) => {
      const isOwner = e.ownerEmail.toLowerCase() === normalizedOwner;
      const group = groupsByExam.get(e.id);
      const isMember = Boolean(group?.members.some((m) => m.toLowerCase() === normalizedOwner));
      if (scope === "mine") return isOwner;
      if (scope === "group") return Boolean(group) && (isOwner || isMember);
      return isOwner || isMember;
    })
    .map((e) => {
      const group = groupsByExam.get(e.id);
      const canView = group ? group.shareQuestionsVisible || e.ownerEmail.toLowerCase() === normalizedOwner : true;
      const printJobCount = state.printJobs.filter(
        (pj) => pj.examId === e.id && pj.ownerEmail.toLowerCase() === normalizedOwner,
      ).length;
      return {
        ...e,
        printJobCount,
        isSharedGroup: Boolean(group),
        canViewColleagueQuestions: canView,
        items: e.items.map((it) => ({
          ...it,
          question: maskQuestionIfColleagueHidden(
            qMap.get(it.questionId),
            normalizedOwner,
            group?.shareQuestionsVisible ?? false,
          ),
        })),
      };
    });
}

export async function getExamById(
  id: string,
  ownerEmail: string,
  options?: { internalUnmasked?: boolean },
): Promise<ExamDTO | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT e.*, eg.id AS group_id, eg.share_questions_visible,
              (SELECT count(*) FROM public.print_jobs pj WHERE pj.exam_id = e.id AND lower(pj.owner_email) = $2)::int AS print_job_count,
              EXISTS(
                SELECT 1 FROM public.exam_group_members egm
                WHERE egm.group_id = eg.id AND lower(egm.member_email) = $2
              ) AS is_member
       FROM public.exams e
       LEFT JOIN public.exam_groups eg ON eg.exam_id = e.id
       WHERE e.id=$1`,
      [id, normalizedOwner],
    );
    const r = rows[0];
    if (!r) return null;
    const isOwner = String(r.owner_email || "").toLowerCase() === normalizedOwner;
    if (!isOwner && !r.is_member) return null;

    const shareVisible = Boolean(r.share_questions_visible);
    const { rows: itemRows } = await pool.query(
      `SELECT eq.*, q.short_code, q.owner_email as q_owner, q.type, q.language, q.level, q.author, q.year, q.courses, q.subjects, q.stem_text, q.stem_doc, q.options, q.discursive_lines as q_disc, q.drawing_box_lines as q_draw, q.tf_scoring_default, q.created_at as q_ca, q.updated_at as q_ua
       FROM public.exam_questions eq JOIN public.questions q ON q.id = eq.question_id WHERE eq.exam_id=$1 ORDER BY eq.position ASC`,
      [id],
    );
    return {
      id: r.id,
      ownerEmail: r.owner_email,
      title: r.title,
      deliveryMode: r.delivery_mode,
      gradingMode: r.grading_mode,
      targetTotalScore: Number(r.target_total_score),
      tfScoringMode: r.tf_scoring_mode,
      headerConfig: r.header_config,
      layoutConfig: r.layout_config,
      releaseLevel: r.release_level,
      releaseAt: r.release_at ? new Date(r.release_at).toISOString() : null,
      printJobCount: Number(r.print_job_count ?? 0),
      isSharedGroup: Boolean(r.group_id),
      canViewColleagueQuestions: r.group_id ? shareVisible || isOwner : true,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      items: itemRows.map((ir) => {
        const rawQ: QuestionDTO = {
          id: ir.question_id,
          shortCode: ir.short_code,
          ownerEmail: ir.q_owner,
          type: ir.type,
          language: ir.language,
          level: ir.level,
          author: ir.author,
          year: ir.year,
          courses: ir.courses ?? [],
          subjects: ir.subjects ?? [],
          stemText: ir.stem_text,
          stemDoc: ir.stem_doc,
          options: ir.options ?? [],
          discursiveLines: ir.q_disc,
          drawingBoxLines: ir.q_draw,
          tfScoringDefault: ir.tf_scoring_default,
          createdAt: new Date(ir.q_ca).toISOString(),
          updatedAt: new Date(ir.q_ua).toISOString(),
        };
        return {
          id: ir.id,
          examId: ir.exam_id,
          questionId: ir.question_id,
          position: ir.position,
          points: Number(ir.points),
          pointsLocked: ir.points_locked,
          discursiveLines: ir.discursive_lines,
          drawingBoxLines: ir.drawing_box_lines,
          question: maskQuestionIfColleagueHidden(
            rawQ,
            normalizedOwner,
            shareVisible,
            Boolean(options?.internalUnmasked && isOwner),
          ),
        };
      }),
    };
  }

  const state = readLocalState();
  const exam = state.exams.find((e) => e.id === id);
  if (!exam) return null;
  const group = (state.examGroups ?? []).find((g) => g.examId === exam.id);
  const isOwner = exam.ownerEmail.toLowerCase() === normalizedOwner;
  const isMember = Boolean(group?.members.some((m) => m.toLowerCase() === normalizedOwner));
  if (!isOwner && !isMember) return null;

  const qMap = new Map(state.questions.map((q) => [q.id, q]));
  const shareVisible = group?.shareQuestionsVisible ?? false;
  const printJobCount = state.printJobs.filter(
    (pj) => pj.examId === exam.id && pj.ownerEmail.toLowerCase() === normalizedOwner,
  ).length;
  return {
    ...exam,
    printJobCount,
    isSharedGroup: Boolean(group),
    canViewColleagueQuestions: group ? shareVisible || isOwner : true,
    items: exam.items.map((it) => ({
      ...it,
      question: maskQuestionIfColleagueHidden(
        qMap.get(it.questionId),
        normalizedOwner,
        shareVisible,
        Boolean(options?.internalUnmasked && isOwner),
      ),
    })),
  };
}

export async function createExam(input: {
  ownerEmail: string;
  title: string;
  preset?: "standard_2col" | "standard_1col" | "economic" | "ultra_compact" | "accessibility";
}): Promise<ExamDTO> {
  const now = new Date().toISOString();
  const exam: ExamDTO = {
    id: crypto.randomUUID(),
    ownerEmail: input.ownerEmail,
    title: input.title,
    deliveryMode: "printed",
    gradingMode: "target_auto",
    targetTotalScore: 10,
    tfScoringMode: "proportional",
    headerConfig: {
      institution: "Minha Instituição",
      department: "",
      course: "",
      discipline: "",
      professor: "Prof. Magary",
      className: "",
      dateLabel: "",
      instructions: "Marque com caneta azul ou preta.",
    },
    layoutConfig: createLayoutFromPreset(input.preset || "standard_2col"),
    releaseLevel: "private",
    releaseAt: null,
    items: [],
    createdAt: now,
    updatedAt: now,
  };

  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.exams (id, owner_email, title, delivery_mode, grading_mode, target_total_score, tf_scoring_mode, header_config, layout_config, release_level)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        exam.id,
        exam.ownerEmail,
        exam.title,
        exam.deliveryMode,
        exam.gradingMode,
        exam.targetTotalScore,
        exam.tfScoringMode,
        JSON.stringify(exam.headerConfig),
        JSON.stringify(exam.layoutConfig),
        exam.releaseLevel,
      ],
    );
    return exam;
  }

  const state = readLocalState();
  state.exams.unshift(exam);
  writeLocalState(state);
  return exam;
}

export async function updateExam(
  id: string,
  ownerEmail: string,
  patch: Partial<ExamDTO>,
): Promise<ExamDTO | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const cleanItems = patch.items?.map((it, idx) => ({
    id: it.id || crypto.randomUUID(),
    examId: id,
    questionId: it.questionId,
    position: idx + 1,
    points: Number(it.points),
    pointsLocked: Boolean(it.pointsLocked),
    discursiveLines: Number(it.discursiveLines ?? 0),
    drawingBoxLines: Number(it.drawingBoxLines ?? 0),
  }));

  const pool = await getPgPoolIfReachable();
  if (pool) {
    const current = await getExamById(id, normalizedOwner);
    if (!current) return null;
    const isOwner = current.ownerEmail.toLowerCase() === normalizedOwner;
    if (!isOwner && !current.isSharedGroup) return null;
    const merged: ExamDTO = {
      ...current,
      ...(isOwner ? patch : { items: patch.items }),
      id,
      ownerEmail: current.ownerEmail,
      items: cleanItems ?? current.items,
      updatedAt: new Date().toISOString(),
    };
    if (isOwner) {
      await pool.query(
        `UPDATE public.exams SET title=$2, grading_mode=$3, target_total_score=$4, tf_scoring_mode=$5, header_config=$6, layout_config=$7, release_level=$8, release_at=$9, updated_at=now() WHERE id=$1 AND lower(owner_email)=$10`,
        [
          id,
          merged.title,
          merged.gradingMode,
          merged.targetTotalScore,
          merged.tfScoringMode,
          JSON.stringify(merged.headerConfig),
          JSON.stringify(merged.layoutConfig),
          merged.releaseLevel,
          merged.releaseAt,
          normalizedOwner,
        ],
      );
    }
    if (cleanItems) {
      await pool.query(`DELETE FROM public.exam_questions WHERE exam_id=$1`, [id]);
      for (const it of cleanItems) {
        await pool.query(
          `INSERT INTO public.exam_questions (id, exam_id, question_id, position, points, points_locked, discursive_lines, drawing_box_lines)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [it.id, id, it.questionId, it.position, it.points, it.pointsLocked, it.discursiveLines, it.drawingBoxLines],
        );
      }
    }
    return getExamById(id, normalizedOwner);
  }

  const state = readLocalState();
  const idx = state.exams.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const current = state.exams[idx]!;
  const group = (state.examGroups ?? []).find((g) => g.examId === id);
  const isOwner = current.ownerEmail.toLowerCase() === normalizedOwner;
  const isMember = Boolean(group?.members.some((m) => m.toLowerCase() === normalizedOwner));
  if (!isOwner && !isMember) return null;

  const updated: ExamDTO = {
    ...current,
    ...(isOwner ? patch : { items: patch.items }),
    id,
    ownerEmail: current.ownerEmail,
    items: cleanItems ?? current.items,
    updatedAt: new Date().toISOString(),
  };
  state.exams[idx] = updated;
  writeLocalState(state);
  return getExamById(id, normalizedOwner);
}

export async function savePrintJobWithVariations(
  job: PrintJobDTO,
  variations: PrintVariationDTO[],
): Promise<void> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.print_jobs (id, owner_email, public_job_code, exam_id, class_id, title, is_answer_sheet_only, randomization_mode, tf_scoring_mode, total_variations, frozen_layout, frozen_answer_sheet_spec, release_level, release_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        job.id,
        job.ownerEmail,
        job.publicJobCode,
        job.examId,
        job.classId,
        job.title,
        job.isAnswerSheetOnly,
        job.randomizationMode,
        job.tfScoringMode,
        job.totalVariations,
        JSON.stringify(job.frozenLayout),
        job.frozenAnswerSheetSpec ? JSON.stringify(job.frozenAnswerSheetSpec) : null,
        job.releaseLevel,
        job.releaseAt,
      ],
    );
    for (const v of variations) {
      await pool.query(
        `INSERT INTO public.print_variations (id, print_job_id, variation_index, variation_code, variation_pin, student_id, question_order, answer_key, qr_hmac_signature)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          v.id,
          job.id,
          v.variationIndex,
          v.variationCode,
          v.variationPin ?? null,
          v.studentId,
          JSON.stringify(v.questionOrder),
          JSON.stringify(v.answerKey),
          v.qrPayload,
        ],
      );
    }
    return;
  }

  const state = readLocalState();
  state.printJobs.unshift(job);
  state.printVariations.push(...variations);
  writeLocalState(state);
}

export async function listPrintJobs(
  ownerEmail: string,
): Promise<Array<PrintJobDTO & { submissionCount: number; pendingReviewCount: number }>> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT pj.*,
              (SELECT count(*) FROM public.grading_submissions gs JOIN public.print_variations pv ON pv.id = gs.variation_id WHERE pv.print_job_id = pj.id)::int AS sub_count,
              (SELECT count(*) FROM public.grading_submissions gs JOIN public.print_variations pv ON pv.id = gs.variation_id WHERE pv.print_job_id = pj.id AND gs.status = 'pending_review')::int AS pending_count
       FROM public.print_jobs pj WHERE lower(pj.owner_email) = $1 ORDER BY pj.created_at DESC`,
      [normalizedOwner],
    );
    return rows.map((r) => ({
      id: r.id,
      ownerEmail: r.owner_email,
      publicJobCode: r.public_job_code,
      examId: r.exam_id,
      classId: r.class_id,
      title: r.title,
      isAnswerSheetOnly: r.is_answer_sheet_only,
      randomizationMode: r.randomization_mode,
      tfScoringMode: r.tf_scoring_mode,
      totalVariations: r.total_variations,
      frozenLayout: r.frozen_layout,
      frozenAnswerSheetSpec: r.frozen_answer_sheet_spec,
      releaseLevel: r.release_level,
      releaseAt: r.release_at ? new Date(r.release_at).toISOString() : null,
      pdfStoragePath: r.pdf_storage_path,
      createdAt: new Date(r.created_at).toISOString(),
      submissionCount: r.sub_count ?? 0,
      pendingReviewCount: r.pending_count ?? 0,
    }));
  }
  const state = readLocalState();
  return state.printJobs
    .filter((j) => j.ownerEmail.toLowerCase() === normalizedOwner)
    .map((j) => {
      const varIds = new Set(state.printVariations.filter((v) => v.printJobId === j.id).map((v) => v.id));
      const jobSubs = state.submissions.filter((s) => varIds.has(s.variationId));
      const submissionCount = jobSubs.length;
      const pendingReviewCount = jobSubs.filter((s) => s.status === "pending_review").length;
      return { ...j, submissionCount, pendingReviewCount };
    });
}

export async function deletePrintJob(jobIdOrCode: string, ownerEmail: string): Promise<boolean> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(
      `DELETE FROM public.print_jobs
       WHERE (id::text = $1 OR lower(public_job_code) = lower($1))
         AND lower(owner_email) = $2`,
      [jobIdOrCode, normalizedOwner],
    );
    return (res.rowCount ?? 0) > 0;
  }

  const state = readLocalState();
  const target = state.printJobs.find(
    (j) =>
      j.ownerEmail.toLowerCase() === normalizedOwner &&
      (j.id === jobIdOrCode || j.publicJobCode.toLowerCase() === jobIdOrCode.toLowerCase()),
  );
  if (!target) return false;
  const varIds = new Set(
    state.printVariations.filter((v) => v.printJobId === target.id).map((v) => v.id),
  );
  state.printJobs = state.printJobs.filter((j) => j.id !== target.id);
  state.printVariations = state.printVariations.filter((v) => v.printJobId !== target.id);
  state.submissions = state.submissions.filter((s) => !varIds.has(s.variationId));
  writeLocalState(state);
  return true;
}

export async function getPrintJobDetails(
  jobIdOrCode: string,
  ownerEmail: string,
): Promise<{
  job: PrintJobDTO;
  variations: PrintVariationDTO[];
  submissions: GradingSubmissionDTO[];
} | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT * FROM public.print_jobs WHERE (id::text = $1 OR lower(public_job_code) = lower($1)) AND lower(owner_email) = $2 LIMIT 1`,
      [jobIdOrCode, normalizedOwner],
    );
    const r = rows[0];
    if (!r) return null;
    const job: PrintJobDTO = {
      id: r.id,
      ownerEmail: r.owner_email,
      publicJobCode: r.public_job_code,
      examId: r.exam_id,
      classId: r.class_id,
      title: r.title,
      isAnswerSheetOnly: r.is_answer_sheet_only,
      randomizationMode: r.randomization_mode,
      tfScoringMode: r.tf_scoring_mode,
      totalVariations: r.total_variations,
      frozenLayout: r.frozen_layout,
      frozenAnswerSheetSpec: r.frozen_answer_sheet_spec,
      releaseLevel: r.release_level,
      releaseAt: r.release_at ? new Date(r.release_at).toISOString() : null,
      pdfStoragePath: r.pdf_storage_path,
      createdAt: new Date(r.created_at).toISOString(),
    };
    const { rows: vRows } = await pool.query(
      `SELECT * FROM public.print_variations WHERE print_job_id=$1 ORDER BY variation_index ASC`,
      [job.id],
    );
    const variations: PrintVariationDTO[] = vRows.map((vr) => ({
      id: vr.id,
      printJobId: vr.print_job_id,
      variationIndex: vr.variation_index,
      variationCode: vr.variation_code,
      variationPin: vr.variation_pin ?? null,
      studentId: vr.student_id,
      questionOrder: vr.question_order,
      answerKey: vr.answer_key,
      qrPayload: vr.qr_hmac_signature,
    }));
    const { rows: sRows } = await pool.query(
      `SELECT gs.*, pv.variation_code, st.full_name, st.enrollment_code
       FROM public.grading_submissions gs
       JOIN public.print_variations pv ON pv.id = gs.variation_id
       LEFT JOIN public.students st ON st.id = coalesce(gs.student_id, pv.student_id)
       WHERE pv.print_job_id=$1 ORDER BY gs.graded_at DESC`,
      [job.id],
    );
    const submissions: GradingSubmissionDTO[] = sRows.map((sr) => ({
      id: sr.id,
      ownerEmail: sr.owner_email,
      printJobId: job.id,
      variationId: sr.variation_id,
      variationCode: sr.variation_code,
      studentId: sr.student_id,
      studentName: sr.full_name,
      enrollmentCode: sr.enrollment_code,
      detectedAnswers: sr.detected_answers,
      manualOverrides: sr.manual_overrides,
      objectiveScore: Number(sr.objective_score),
      discursiveScore: Number(sr.discursive_score),
      finalScore: Number(sr.final_score),
      maxScore: Number(sr.max_score),
      scanImageBase64: sr.scan_image_path,
      status: sr.status,
      gradedAt: new Date(sr.graded_at).toISOString(),
    }));
    return { job, variations, submissions };
  }

  const state = readLocalState();
  const job = state.printJobs.find(
    (j) =>
      j.ownerEmail.toLowerCase() === normalizedOwner &&
      (j.id === jobIdOrCode || j.publicJobCode.toLowerCase() === jobIdOrCode.toLowerCase()),
  );
  if (!job) return null;
  const variations = state.printVariations.filter((v) => v.printJobId === job.id);
  const varIds = new Set(variations.map((v) => v.id));
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const varMap = new Map(variations.map((v) => [v.id, v]));
  const submissions = state.submissions
    .filter((s) => varIds.has(s.variationId))
    .map((s) => {
      const v = varMap.get(s.variationId);
      const effectiveStudentId = s.studentId || v?.studentId || null;
      const st = effectiveStudentId ? studentMap.get(effectiveStudentId) : undefined;
      return {
        ...s,
        studentName: st?.fullName ?? s.studentName ?? null,
        enrollmentCode: st?.enrollmentCode ?? s.enrollmentCode ?? null,
      };
    });
  return { job, variations, submissions };
}

export async function updateJobReleasePolicy(
  jobIdOrCode: string,
  ownerEmail: string,
  releaseLevel: PrintJobDTO["releaseLevel"],
  releaseAt: string | null,
): Promise<PrintJobDTO | null> {
  const details = await getPrintJobDetails(jobIdOrCode, ownerEmail);
  if (!details) return null;

  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `UPDATE public.print_jobs SET release_level=$2, release_at=$3 WHERE id=$1`,
      [details.job.id, releaseLevel, releaseAt],
    );
    return { ...details.job, releaseLevel, releaseAt };
  }

  const state = readLocalState();
  const idx = state.printJobs.findIndex((j) => j.id === details.job.id);
  if (idx < 0) return null;
  const updated = { ...state.printJobs[idx]!, releaseLevel, releaseAt };
  state.printJobs[idx] = updated;
  writeLocalState(state);
  return updated;
}

export async function persistJobRegrade(params: {
  jobId: string;
  ownerEmail: string;
  updatedVariations: Array<{ id: string; answerKey: PrintVariationDTO["answerKey"] }>;
  updatedSubmissions: Array<{
    id: string;
    detectedAnswers: unknown[];
    objectiveScore: number;
    discursiveScore: number;
    finalScore: number;
    maxScore: number;
    manualOverrides: Record<string, unknown>;
  }>;
}): Promise<void> {
  const normalizedOwner = params.ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const v of params.updatedVariations) {
        await client.query(
          `UPDATE public.print_variations SET answer_key=$2 WHERE id=$1 AND print_job_id=$3`,
          [v.id, JSON.stringify(v.answerKey), params.jobId],
        );
      }
      for (const s of params.updatedSubmissions) {
        await client.query(
          `UPDATE public.grading_submissions
           SET detected_answers=$2,
               objective_score=$3,
               discursive_score=$4,
               final_score=$5,
               max_score=$6,
               manual_overrides=$7
           WHERE id=$1 AND lower(owner_email)=$8`,
          [
            s.id,
            JSON.stringify(s.detectedAnswers),
            s.objectiveScore,
            s.discursiveScore,
            s.finalScore,
            s.maxScore,
            JSON.stringify(s.manualOverrides),
            normalizedOwner,
          ],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    return;
  }

  const state = readLocalState();
  const varUpdates = new Map(params.updatedVariations.map((v) => [v.id, v.answerKey]));
  const subUpdates = new Map(params.updatedSubmissions.map((s) => [s.id, s]));

  state.printVariations = state.printVariations.map((v) => {
    const nextKey = varUpdates.get(v.id);
    return nextKey && v.printJobId === params.jobId ? { ...v, answerKey: nextKey } : v;
  });

  state.submissions = state.submissions.map((s) => {
    const upd = subUpdates.get(s.id);
    if (!upd || s.ownerEmail.toLowerCase() !== normalizedOwner) return s;
    return {
      ...s,
      detectedAnswers: upd.detectedAnswers,
      objectiveScore: upd.objectiveScore,
      discursiveScore: upd.discursiveScore,
      finalScore: upd.finalScore,
      maxScore: upd.maxScore,
      manualOverrides: upd.manualOverrides,
    };
  });

  writeLocalState(state);
}

export async function upsertGradingSubmission(
  sub: Omit<GradingSubmissionDTO, "id" | "gradedAt">,
): Promise<GradingSubmissionDTO> {
  const now = new Date().toISOString();
  const record: GradingSubmissionDTO = {
    ...sub,
    id: crypto.randomUUID(),
    gradedAt: now,
  };

  const pool = await getPgPoolIfReachable();
  if (pool) {
    await pool.query(
      `INSERT INTO public.grading_submissions (id, owner_email, variation_id, student_id, detected_answers, manual_overrides, objective_score, discursive_score, final_score, max_score, scan_image_path, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        record.id,
        record.ownerEmail,
        record.variationId,
        record.studentId,
        JSON.stringify(record.detectedAnswers),
        JSON.stringify(record.manualOverrides),
        record.objectiveScore,
        record.discursiveScore,
        record.finalScore,
        record.maxScore,
        record.scanImageBase64,
        record.status,
      ],
    );
    return record;
  }

  const state = readLocalState();
  const existingIdx = state.submissions.findIndex((s) => s.variationId === sub.variationId);
  if (existingIdx >= 0) {
    const prev = state.submissions[existingIdx]!;
    const merged: GradingSubmissionDTO = { ...prev, ...record, id: prev.id };
    state.submissions[existingIdx] = merged;
    writeLocalState(state);
    return merged;
  }
  state.submissions.unshift(record);
  writeLocalState(state);
  return record;
}

export async function getSubmissionWithContext(
  submissionId: string,
  ownerEmail: string,
): Promise<{
  submission: GradingSubmissionDTO;
  variation: PrintVariationDTO;
  job: PrintJobDTO;
} | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  let jobId: string | null = null;
  if (pool) {
    const { rows } = await pool.query(
      `SELECT pv.print_job_id
       FROM public.grading_submissions gs
       JOIN public.print_variations pv ON pv.id = gs.variation_id
       WHERE gs.id=$1 AND lower(gs.owner_email)=$2
       LIMIT 1`,
      [submissionId, normalizedOwner],
    );
    jobId = (rows[0]?.print_job_id as string | undefined) ?? null;
  } else {
    const state = readLocalState();
    const sub = state.submissions.find(
      (s) => s.id === submissionId && s.ownerEmail.toLowerCase() === normalizedOwner,
    );
    if (sub) {
      const variation = state.printVariations.find((v) => v.id === sub.variationId);
      jobId = variation?.printJobId ?? null;
    }
  }
  if (!jobId) return null;
  const details = await getPrintJobDetails(jobId, normalizedOwner);
  if (!details) return null;
  const submission = details.submissions.find((s) => s.id === submissionId);
  if (!submission) return null;
  const variation = details.variations.find((v) => v.id === submission.variationId);
  if (!variation) return null;
  return { submission, variation, job: details.job };
}

export async function updateSubmissionManual(
  submissionId: string,
  ownerEmail: string,
  patch: {
    studentId?: string | null;
    discursiveScore?: number;
    objectiveScore?: number;
    detectedAnswers?: unknown[];
    status?: "pending_review" | "confirmed";
    manualOverrides?: Record<string, unknown>;
  },
): Promise<GradingSubmissionDTO | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT * FROM public.grading_submissions WHERE id=$1 AND lower(owner_email)=$2`,
      [submissionId, normalizedOwner],
    );
    const r = rows[0];
    if (!r) return null;
    const obj =
      patch.objectiveScore !== undefined
        ? Number(patch.objectiveScore.toFixed(2))
        : Number(r.objective_score);
    const maxScore = Number(r.max_score);
    const maxDiscursive = Math.max(0, Number((maxScore - obj).toFixed(2)));
    const rawDisc = patch.discursiveScore !== undefined ? patch.discursiveScore : Number(r.discursive_score);
    const disc = Math.max(0, Math.min(rawDisc, maxDiscursive));
    const finalScore = Number((obj + disc).toFixed(2));
    const stId = patch.studentId !== undefined ? patch.studentId : r.student_id;
    const status = patch.status ?? r.status;
    const detectedAnswers =
      patch.detectedAnswers !== undefined ? patch.detectedAnswers : r.detected_answers;
    const manualOverrides =
      patch.manualOverrides !== undefined ? patch.manualOverrides : r.manual_overrides;
    await pool.query(
      `UPDATE public.grading_submissions
       SET student_id=$2,
           detected_answers=$3,
           manual_overrides=$4,
           objective_score=$5,
           discursive_score=$6,
           final_score=$7,
           status=$8
       WHERE id=$1 AND lower(owner_email)=$9`,
      [
        submissionId,
        stId,
        JSON.stringify(detectedAnswers),
        JSON.stringify(manualOverrides),
        obj,
        disc,
        finalScore,
        status,
        normalizedOwner,
      ],
    );
    return {
      id: r.id,
      ownerEmail: r.owner_email,
      printJobId: "",
      variationId: r.variation_id,
      variationCode: "",
      studentId: stId,
      detectedAnswers,
      manualOverrides,
      objectiveScore: obj,
      discursiveScore: disc,
      finalScore,
      maxScore,
      scanImageBase64: r.scan_image_path,
      status,
      gradedAt: new Date(r.graded_at).toISOString(),
    };
  }

  const state = readLocalState();
  const idx = state.submissions.findIndex(
    (s) => s.id === submissionId && s.ownerEmail.toLowerCase() === normalizedOwner,
  );
  if (idx < 0) return null;
  const prev = state.submissions[idx]!;
  const obj =
    patch.objectiveScore !== undefined
      ? Number(patch.objectiveScore.toFixed(2))
      : prev.objectiveScore;
  const maxDiscursive = Math.max(0, Number((prev.maxScore - obj).toFixed(2)));
  const rawDisc = patch.discursiveScore !== undefined ? patch.discursiveScore : prev.discursiveScore;
  const disc = Math.max(0, Math.min(rawDisc, maxDiscursive));
  const finalScore = Number((obj + disc).toFixed(2));
  const studentId = patch.studentId !== undefined ? patch.studentId : prev.studentId;
  const st = studentId ? state.students.find((s) => s.id === studentId) : undefined;
  const updated: GradingSubmissionDTO = {
    ...prev,
    studentId,
    studentName: st?.fullName ?? (studentId === null ? null : prev.studentName),
    enrollmentCode: st?.enrollmentCode ?? (studentId === null ? null : prev.enrollmentCode),
    detectedAnswers: patch.detectedAnswers ?? prev.detectedAnswers,
    objectiveScore: obj,
    discursiveScore: disc,
    finalScore,
    status: patch.status ?? prev.status,
    manualOverrides: patch.manualOverrides ?? prev.manualOverrides,
  };
  state.submissions[idx] = updated;
  writeLocalState(state);
  return updated;
}

export async function lookupVariationForStudentPortal(variationCode: string): Promise<{
  job: PrintJobDTO;
  variation: PrintVariationDTO;
  submission: GradingSubmissionDTO | null;
  student: StudentDTO | null;
} | null> {
  const norm = variationCode.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT pv.print_job_id, pj.owner_email
       FROM public.print_variations pv
       JOIN public.print_jobs pj ON pj.id = pv.print_job_id
       WHERE lower(pv.variation_code) = $1 LIMIT 1`,
      [norm],
    );
    const jobId = rows[0]?.print_job_id as string | undefined;
    const jobOwnerEmail = rows[0]?.owner_email as string | undefined;
    if (!jobId || !jobOwnerEmail) return null;
    const details = await getPrintJobDetails(jobId, jobOwnerEmail);
    if (!details) return null;
    const variation = details.variations.find((v) => v.variationCode.toLowerCase() === norm);
    if (!variation) return null;
    const submission = details.submissions.find((s) => s.variationId === variation.id) ?? null;
    const effStudentId = submission?.studentId || variation.studentId;
    const students = await listAllStudents(jobOwnerEmail);
    const student = effStudentId ? students.find((s) => s.id === effStudentId) ?? null : null;
    return { job: details.job, variation, submission, student };
  }

  const state = readLocalState();
  const variation = state.printVariations.find((v) => v.variationCode.toLowerCase() === norm);
  if (!variation) return null;
  const job = state.printJobs.find((j) => j.id === variation.printJobId);
  if (!job) return null;
  const submission = state.submissions.find((s) => s.variationId === variation.id) ?? null;
  const effStudentId = submission?.studentId || variation.studentId;
  const student = effStudentId ? state.students.find((s) => s.id === effStudentId) ?? null : null;
  return { job, variation, submission, student };
}

export async function deleteExam(
  id: string,
  ownerEmail: string,
  options?: { deleteJobs?: boolean },
): Promise<{ deleted: boolean; deletedJobIds: string[] }> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const deleteJobs = Boolean(options?.deleteJobs);
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const deletedJobIds: string[] = [];
      if (deleteJobs) {
        const jobsRes = await client.query(
          `SELECT id FROM public.print_jobs WHERE exam_id=$1 AND lower(owner_email)=$2`,
          [id, normalizedOwner],
        );
        for (const row of jobsRes.rows) {
          if (row.id) deletedJobIds.push(String(row.id));
        }
      }
      const res = await client.query(
        `DELETE FROM public.exams WHERE id=$1 AND lower(owner_email)=$2`,
        [id, normalizedOwner],
      );
      const deleted = (res.rowCount ?? 0) > 0;
      if (!deleted) {
        await client.query("ROLLBACK");
        return { deleted: false, deletedJobIds: [] };
      }
      if (deleteJobs && deletedJobIds.length > 0) {
        await client.query(
          `DELETE FROM public.print_jobs WHERE id = ANY($1::uuid[]) AND lower(owner_email)=$2`,
          [deletedJobIds, normalizedOwner],
        );
      }
      await client.query("COMMIT");
      return { deleted: true, deletedJobIds };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
  const state = readLocalState();
  const prevLen = state.exams.length;
  state.exams = state.exams.filter((e) => !(e.id === id && e.ownerEmail.toLowerCase() === normalizedOwner));
  const deletedJobIds: string[] = [];
  if (state.exams.length < prevLen) {
    state.examGroups = (state.examGroups ?? []).filter((g) => g.examId !== id);
    if (deleteJobs) {
      const targetJobIds = new Set(
        state.printJobs
          .filter((pj) => pj.examId === id && pj.ownerEmail.toLowerCase() === normalizedOwner)
          .map((pj) => pj.id),
      );
      deletedJobIds.push(...targetJobIds);
      const targetVarIds = new Set(
        state.printVariations.filter((v) => targetJobIds.has(v.printJobId)).map((v) => v.id),
      );
      state.printJobs = state.printJobs.filter((pj) => !targetJobIds.has(pj.id));
      state.printVariations = state.printVariations.filter((v) => !targetJobIds.has(v.printJobId));
      state.submissions = state.submissions.filter((s) => !targetVarIds.has(s.variationId));
    } else {
      // Preserva lotes ja gerados desvinculando apenas examId
      state.printJobs = state.printJobs.map((pj) =>
        pj.examId === id ? { ...pj, examId: null } : pj,
      );
    }
    writeLocalState(state);
  }
  return { deleted: state.exams.length < prevLen, deletedJobIds };
}

export async function updateClass(
  id: string,
  ownerEmail: string,
  patch: { name?: string; period?: string; institution?: string },
): Promise<ClassDTO | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `UPDATE public.classes
       SET name = coalesce($3, name),
           period = coalesce($4, period),
           institution = coalesce($5, institution),
           updated_at = now()
       WHERE id = $1 AND lower(owner_email) = $2 RETURNING *`,
      [id, normalizedOwner, patch.name ?? null, patch.period ?? null, patch.institution ?? null],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      ownerEmail: r.owner_email,
      name: r.name,
      period: r.period,
      institution: r.institution,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  const state = readLocalState();
  const idx = state.classes.findIndex((c) => c.id === id && c.ownerEmail.toLowerCase() === normalizedOwner);
  if (idx < 0) return null;
  const cur = state.classes[idx]!;
  const updated: ClassDTO = {
    ...cur,
    name: patch.name !== undefined ? patch.name : cur.name,
    period: patch.period !== undefined ? patch.period : cur.period,
    institution: patch.institution !== undefined ? patch.institution : cur.institution,
    updatedAt: new Date().toISOString(),
  };
  state.classes[idx] = updated;
  writeLocalState(state);
  return updated;
}

export async function deleteClass(id: string, ownerEmail: string): Promise<boolean> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(`DELETE FROM public.classes WHERE id=$1 AND lower(owner_email)=$2`, [
      id,
      normalizedOwner,
    ]);
    return (res.rowCount ?? 0) > 0;
  }
  const state = readLocalState();
  const prevLen = state.classes.length;
  state.classes = state.classes.filter((c) => !(c.id === id && c.ownerEmail.toLowerCase() === normalizedOwner));
  if (state.classes.length < prevLen) {
    state.students = state.students.filter((s) => s.classId !== id);
    writeLocalState(state);
  }
  return state.classes.length < prevLen;
}

export async function updateStudent(
  classId: string,
  studentId: string,
  ownerEmail: string,
  patch: { enrollmentCode?: string; fullName?: string; lookupPin?: string | null },
): Promise<StudentDTO | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows: clsRows } = await pool.query(
      `SELECT id FROM public.classes WHERE id=$1 AND lower(owner_email)=$2`,
      [classId, normalizedOwner],
    );
    if (!clsRows[0]) return null;
    const { rows } = await pool.query(
      `UPDATE public.students
       SET enrollment_code = coalesce($3, enrollment_code),
           full_name = coalesce($4, full_name),
           lookup_pin = CASE WHEN $5::boolean THEN $6 ELSE lookup_pin END
       WHERE class_id = $1 AND id = $2 RETURNING *`,
      [
        classId,
        studentId,
        patch.enrollmentCode?.trim() || null,
        patch.fullName?.trim() || null,
        patch.lookupPin !== undefined,
        patch.lookupPin ?? null,
      ],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      classId: r.class_id,
      enrollmentCode: r.enrollment_code,
      fullName: r.full_name,
      lookupPin: r.lookup_pin,
      archived: r.archived,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  const state = readLocalState();
  const cls = state.classes.find((c) => c.id === classId && c.ownerEmail.toLowerCase() === normalizedOwner);
  if (!cls) return null;
  const idx = state.students.findIndex((s) => s.classId === classId && s.id === studentId);
  if (idx < 0) return null;
  const cur = state.students[idx]!;
  const nextCode = patch.enrollmentCode?.trim() || cur.enrollmentCode;
  const duplicate = state.students.some(
    (s) =>
      s.classId === classId &&
      s.id !== studentId &&
      !s.archived &&
      s.enrollmentCode.toLowerCase() === nextCode.toLowerCase(),
  );
  if (duplicate) {
    throw new Error(`Matrícula '${nextCode}' já cadastrada nesta turma.`);
  }
  const updated: StudentDTO = {
    ...cur,
    enrollmentCode: nextCode,
    fullName: patch.fullName?.trim() || cur.fullName,
    lookupPin: patch.lookupPin !== undefined ? patch.lookupPin : cur.lookupPin,
  };
  state.students[idx] = updated;
  writeLocalState(state);
  return updated;
}

export async function deleteOrArchiveStudent(
  classId: string,
  studentId: string,
  ownerEmail: string,
): Promise<{ mode: "deleted" | "archived" } | null> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows: clsRows } = await pool.query(
      `SELECT id FROM public.classes WHERE id=$1 AND lower(owner_email)=$2`,
      [classId, normalizedOwner],
    );
    if (!clsRows[0]) return null;
    const { rows: refRows } = await pool.query(
      `SELECT exists(
         SELECT 1 FROM public.grading_submissions WHERE student_id=$1
         UNION ALL
         SELECT 1 FROM public.print_variations WHERE student_id=$1
       ) AS has_refs`,
      [studentId],
    );
    if (refRows[0]?.has_refs) {
      await pool.query(`UPDATE public.students SET archived = true WHERE class_id=$1 AND id=$2`, [
        classId,
        studentId,
      ]);
      return { mode: "archived" };
    }
    const res = await pool.query(`DELETE FROM public.students WHERE class_id=$1 AND id=$2`, [
      classId,
      studentId,
    ]);
    return (res.rowCount ?? 0) > 0 ? { mode: "deleted" } : null;
  }

  const state = readLocalState();
  const cls = state.classes.find((c) => c.id === classId && c.ownerEmail.toLowerCase() === normalizedOwner);
  if (!cls) return null;
  const idx = state.students.findIndex((s) => s.classId === classId && s.id === studentId);
  if (idx < 0) return null;
  const hasRefs =
    state.submissions.some((sub) => sub.studentId === studentId) ||
    state.printVariations.some((v) => v.studentId === studentId);
  if (hasRefs) {
    state.students[idx] = { ...state.students[idx]!, archived: true };
    writeLocalState(state);
    return { mode: "archived" };
  }
  state.students = state.students.filter((s) => s.id !== studentId);
  writeLocalState(state);
  return { mode: "deleted" };
}

export async function checkAndIncrementQuota(params: {
  ownerEmail: string;
  kind: "pdf" | "omr";
  hourlyLimit: number;
  dailyLimit: number;
}): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number; message: string }> {
  const normalizedOwner = params.ownerEmail.trim().toLowerCase();
  const now = new Date();
  const hourWindow = `h:${now.toISOString().slice(0, 13)}`;
  const dayWindow = `d:${now.toISOString().slice(0, 10)}`;

  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT window_key, pdf_count, omr_count FROM public.usage_quotas
       WHERE lower(owner_email) = $1 AND window_key IN ($2, $3)`,
      [normalizedOwner, hourWindow, dayWindow],
    );
    const hRow = rows.find((r) => r.window_key === hourWindow);
    const dRow = rows.find((r) => r.window_key === dayWindow);
    const curHour = params.kind === "pdf" ? Number(hRow?.pdf_count ?? 0) : Number(hRow?.omr_count ?? 0);
    const curDay = params.kind === "pdf" ? Number(dRow?.pdf_count ?? 0) : Number(dRow?.omr_count ?? 0);

    if (curHour >= params.hourlyLimit) {
      return {
        allowed: false,
        retryAfterSeconds: 3600,
        message: `Limite gratuito por hora atingido (${params.hourlyLimit} operações/${params.kind.toUpperCase()}). Aguarde a próxima janela horária.`,
      };
    }
    if (curDay >= params.dailyLimit) {
      return {
        allowed: false,
        retryAfterSeconds: 86400,
        message: `Limite diário gratuito atingido (${params.dailyLimit} operações/${params.kind.toUpperCase()}).`,
      };
    }

    const col = params.kind === "pdf" ? "pdf_count" : "omr_count";
    for (const wk of [hourWindow, dayWindow]) {
      await pool.query(
        `INSERT INTO public.usage_quotas (owner_email, window_key, ${col})
         VALUES ($1, $2, 1)
         ON CONFLICT (owner_email, window_key)
         DO UPDATE SET ${col} = public.usage_quotas.${col} + 1, updated_at = now()`,
        [normalizedOwner, wk],
      );
    }
    return { allowed: true };
  }

  const hourKey = `${normalizedOwner}:${hourWindow}`;
  const dayKey = `${normalizedOwner}:${dayWindow}`;
  const state = readLocalState();
  const quotas = state.quotas ?? {};
  const hEntry = quotas[hourKey] ?? { pdfCount: 0, omrCount: 0 };
  const dEntry = quotas[dayKey] ?? { pdfCount: 0, omrCount: 0 };

  const currentHour = params.kind === "pdf" ? hEntry.pdfCount : hEntry.omrCount;
  const currentDay = params.kind === "pdf" ? dEntry.pdfCount : dEntry.omrCount;

  if (currentHour >= params.hourlyLimit) {
    return {
      allowed: false,
      retryAfterSeconds: 3600,
      message: `Limite gratuito por hora atingido (${params.hourlyLimit} operações/${params.kind.toUpperCase()}). Aguarde a próxima janela horária.`,
    };
  }
  if (currentDay >= params.dailyLimit) {
    return {
      allowed: false,
      retryAfterSeconds: 86400,
      message: `Limite diário gratuito atingido (${params.dailyLimit} operações/${params.kind.toUpperCase()}).`,
    };
  }

  if (params.kind === "pdf") {
    quotas[hourKey] = { ...hEntry, pdfCount: hEntry.pdfCount + 1 };
    quotas[dayKey] = { ...dEntry, pdfCount: dEntry.pdfCount + 1 };
  } else {
    quotas[hourKey] = { ...hEntry, omrCount: hEntry.omrCount + 1 };
    quotas[dayKey] = { ...dEntry, omrCount: dEntry.omrCount + 1 };
  }
  state.quotas = quotas;
  writeLocalState(state);
  return { allowed: true };
}

function makeGroupInviteCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "GRP-";
  for (let i = 0; i < 6; i++) {
    out += alphabet[crypto.randomInt(0, alphabet.length)]!;
  }
  return out;
}

export async function getExamGroup(examId: string, requesterEmail: string): Promise<ExamGroupDTO | null> {
  const normalized = requesterEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT * FROM public.exam_groups WHERE exam_id=$1 LIMIT 1`, [examId]);
    const g = rows[0];
    if (!g) return null;
    const { rows: mRows } = await pool.query(
      `SELECT member_email FROM public.exam_group_members WHERE group_id=$1 ORDER BY joined_at ASC`,
      [g.id],
    );
    const members = mRows.map((m) => String(m.member_email).toLowerCase());
    if (String(g.owner_email).toLowerCase() !== normalized && !members.includes(normalized)) {
      return null;
    }
    return {
      id: g.id,
      examId: g.exam_id,
      ownerEmail: g.owner_email,
      inviteCode: g.invite_code,
      shareQuestionsVisible: Boolean(g.share_questions_visible),
      members,
      createdAt: new Date(g.created_at).toISOString(),
    };
  }

  const state = readLocalState();
  const group = (state.examGroups ?? []).find((g) => g.examId === examId);
  if (!group) return null;
  if (
    group.ownerEmail.toLowerCase() !== normalized &&
    !group.members.some((m) => m.toLowerCase() === normalized)
  ) {
    return null;
  }
  return group;
}

export async function createOrGetExamGroup(examId: string, ownerEmail: string): Promise<ExamGroupDTO | null> {
  const normalized = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows: exRows } = await pool.query(
      `SELECT id FROM public.exams WHERE id=$1 AND lower(owner_email)=$2`,
      [examId, normalized],
    );
    if (!exRows[0]) return null;
    const existing = await getExamGroup(examId, normalized);
    if (existing) return existing;

    const id = crypto.randomUUID();
    const inviteCode = makeGroupInviteCode();
    await pool.query(
      `INSERT INTO public.exam_groups (id, exam_id, owner_email, invite_code, share_questions_visible)
       VALUES ($1,$2,$3,$4,false)`,
      [id, examId, normalized, inviteCode],
    );
    await pool.query(
      `INSERT INTO public.exam_group_members (group_id, member_email, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`,
      [id, normalized],
    );
    return getExamGroup(examId, normalized);
  }

  const state = readLocalState();
  const exam = state.exams.find((e) => e.id === examId && e.ownerEmail.toLowerCase() === normalized);
  if (!exam) return null;
  const groups = state.examGroups ?? [];
  const existing = groups.find((g) => g.examId === examId);
  if (existing) return existing;

  const created: ExamGroupDTO = {
    id: crypto.randomUUID(),
    examId,
    ownerEmail: normalized,
    inviteCode: makeGroupInviteCode(),
    shareQuestionsVisible: false,
    members: [normalized],
    createdAt: new Date().toISOString(),
  };
  groups.push(created);
  state.examGroups = groups;
  writeLocalState(state);
  return created;
}

export async function setExamGroupVisibility(
  examId: string,
  ownerEmail: string,
  shareQuestionsVisible: boolean,
): Promise<ExamGroupDTO | null> {
  const normalized = ownerEmail.trim().toLowerCase();
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(
      `UPDATE public.exam_groups SET share_questions_visible=$3 WHERE exam_id=$1 AND lower(owner_email)=$2`,
      [examId, normalized, shareQuestionsVisible],
    );
    if ((res.rowCount ?? 0) === 0) return null;
    return getExamGroup(examId, normalized);
  }

  const state = readLocalState();
  const groups = state.examGroups ?? [];
  const idx = groups.findIndex((g) => g.examId === examId && g.ownerEmail.toLowerCase() === normalized);
  if (idx < 0) return null;
  groups[idx] = { ...groups[idx]!, shareQuestionsVisible };
  state.examGroups = groups;
  writeLocalState(state);
  return groups[idx]!;
}

export async function joinExamGroup(inviteCode: string, memberEmail: string): Promise<ExamGroupDTO | null> {
  const normalized = memberEmail.trim().toLowerCase();
  const code = inviteCode.trim().toUpperCase();
  if (!code) return null;

  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT * FROM public.exam_groups WHERE upper(invite_code)=$1 LIMIT 1`,
      [code],
    );
    const g = rows[0];
    if (!g) return null;
    await pool.query(
      `INSERT INTO public.exam_group_members (group_id, member_email, role) VALUES ($1,$2,'collaborator') ON CONFLICT (group_id, member_email) DO NOTHING`,
      [g.id, normalized],
    );
    return getExamGroup(g.exam_id, normalized);
  }

  const state = readLocalState();
  const groups = state.examGroups ?? [];
  const idx = groups.findIndex((g) => g.inviteCode.toUpperCase() === code);
  if (idx < 0) return null;
  const g = groups[idx]!;
  if (!g.members.some((m) => m.toLowerCase() === normalized)) {
    g.members = [...g.members, normalized];
    groups[idx] = g;
    state.examGroups = groups;
    writeLocalState(state);
  }
  return g;
}
