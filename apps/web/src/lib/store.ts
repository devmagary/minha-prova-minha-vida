import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { createLayoutFromPreset } from "@mpmv/core";
import { getAllowedTeacherEmail } from "./auth";
import type {
  ClassDTO,
  ExamDTO,
  ExamQuestionItemDTO,
  GradingSubmissionDTO,
  PrintJobDTO,
  PrintVariationDTO,
  QuestionDTO,
  StudentDTO,
} from "./types";

interface LocalDatabaseState {
  questions: QuestionDTO[];
  classes: ClassDTO[];
  students: StudentDTO[];
  exams: ExamDTO[];
  printJobs: PrintJobDTO[];
  printVariations: PrintVariationDTO[];
  submissions: GradingSubmissionDTO[];
  quotas?: Record<string, { pdfCount: number; omrCount: number }>;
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
  if (!fs.existsSync(DATA_FILE)) {
    const seed = createInitialSeed();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), "utf8");
    return seed;
  }
  const raw = fs.readFileSync(DATA_FILE, "utf8");
  return JSON.parse(raw) as LocalDatabaseState;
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

export async function listQuestions(filter?: {
  q?: string;
  type?: string;
  level?: string;
  subject?: string;
}): Promise<QuestionDTO[]> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const clauses: string[] = [];
    const params: unknown[] = [];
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
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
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
  return state.questions.filter((item) => {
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

export async function updateQuestion(id: string, patch: Partial<QuestionDTO>): Promise<QuestionDTO | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const existing = (await listQuestions()).find((q) => q.id === id);
    if (!existing) return null;
    const merged: QuestionDTO = { ...existing, ...patch, id, updatedAt: new Date().toISOString() };
    await pool.query(
      `UPDATE public.questions SET type=$2, language=$3, level=$4, author=$5, year=$6, courses=$7, subjects=$8, stem_text=$9, stem_doc=$10, options=$11, discursive_lines=$12, drawing_box_lines=$13, tf_scoring_default=$14, updated_at=now() WHERE id=$1`,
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
      ],
    );
    return merged;
  }

  const state = readLocalState();
  const idx = state.questions.findIndex((q) => q.id === id);
  if (idx < 0) return null;
  const current = state.questions[idx]!;
  const updated: QuestionDTO = { ...current, ...patch, id, updatedAt: new Date().toISOString() };
  state.questions[idx] = updated;
  writeLocalState(state);
  return updated;
}

export async function deleteQuestion(id: string): Promise<boolean> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(`DELETE FROM public.questions WHERE id=$1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }
  const state = readLocalState();
  const prevLen = state.questions.length;
  state.questions = state.questions.filter((q) => q.id !== id);
  writeLocalState(state);
  return state.questions.length < prevLen;
}

export async function listClasses(): Promise<Array<ClassDTO & { studentCount: number }>> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT c.*, (SELECT count(*) FROM public.students s WHERE s.class_id = c.id AND NOT s.archived)::int AS student_count
       FROM public.classes c ORDER BY c.created_at DESC`,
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
  return state.classes.map((c) => ({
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

export async function listStudentsByClass(classId: string): Promise<StudentDTO[]> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT * FROM public.students WHERE class_id=$1 AND NOT archived ORDER BY full_name ASC`,
      [classId],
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
  return state.students.filter((s) => s.classId === classId && !s.archived);
}

export async function listAllStudents(): Promise<StudentDTO[]> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT * FROM public.students WHERE NOT archived ORDER BY full_name ASC`);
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
  return readLocalState().students.filter((s) => !s.archived);
}

export async function upsertStudentsBulk(
  classId: string,
  entries: Array<{ enrollmentCode: string; fullName: string; lookupPin?: string | null }>,
): Promise<StudentDTO[]> {
  const now = new Date().toISOString();
  const pool = await getPgPoolIfReachable();
  if (pool) {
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

export async function listExams(): Promise<ExamDTO[]> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT * FROM public.exams ORDER BY created_at DESC`);
    const exams: ExamDTO[] = [];
    for (const r of rows) {
      const full = await getExamById(r.id);
      if (full) exams.push(full);
    }
    return exams;
  }
  const state = readLocalState();
  const qMap = new Map(state.questions.map((q) => [q.id, q]));
  return state.exams.map((e) => ({
    ...e,
    items: e.items.map((it) => ({ ...it, question: qMap.get(it.questionId) })),
  }));
}

export async function getExamById(id: string): Promise<ExamDTO | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT * FROM public.exams WHERE id=$1`, [id]);
    const r = rows[0];
    if (!r) return null;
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
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      items: itemRows.map((ir) => ({
        id: ir.id,
        examId: ir.exam_id,
        questionId: ir.question_id,
        position: ir.position,
        points: Number(ir.points),
        pointsLocked: ir.points_locked,
        discursiveLines: ir.discursive_lines,
        drawingBoxLines: ir.drawing_box_lines,
        question: {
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
        },
      })),
    };
  }

  const state = readLocalState();
  const exam = state.exams.find((e) => e.id === id);
  if (!exam) return null;
  const qMap = new Map(state.questions.map((q) => [q.id, q]));
  return {
    ...exam,
    items: exam.items.map((it) => ({ ...it, question: qMap.get(it.questionId) })),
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

export async function updateExam(id: string, patch: Partial<ExamDTO>): Promise<ExamDTO | null> {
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
    const current = await getExamById(id);
    if (!current) return null;
    const merged: ExamDTO = {
      ...current,
      ...patch,
      id,
      items: cleanItems ?? current.items,
      updatedAt: new Date().toISOString(),
    };
    await pool.query(
      `UPDATE public.exams SET title=$2, grading_mode=$3, target_total_score=$4, tf_scoring_mode=$5, header_config=$6, layout_config=$7, release_level=$8, release_at=$9, updated_at=now() WHERE id=$1`,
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
      ],
    );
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
    return getExamById(id);
  }

  const state = readLocalState();
  const idx = state.exams.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const current = state.exams[idx]!;
  const updated: ExamDTO = {
    ...current,
    ...patch,
    id,
    items: cleanItems ?? current.items,
    updatedAt: new Date().toISOString(),
  };
  state.exams[idx] = updated;
  writeLocalState(state);
  return getExamById(id);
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

export async function listPrintJobs(): Promise<Array<PrintJobDTO & { submissionCount: number }>> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT pj.*, (SELECT count(*) FROM public.grading_submissions gs JOIN public.print_variations pv ON pv.id = gs.variation_id WHERE pv.print_job_id = pj.id)::int AS sub_count
       FROM public.print_jobs pj ORDER BY pj.created_at DESC`,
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
    }));
  }
  const state = readLocalState();
  return state.printJobs.map((j) => {
    const varIds = new Set(state.printVariations.filter((v) => v.printJobId === j.id).map((v) => v.id));
    const submissionCount = state.submissions.filter((s) => varIds.has(s.variationId)).length;
    return { ...j, submissionCount };
  });
}

export async function getPrintJobDetails(jobIdOrCode: string): Promise<{
  job: PrintJobDTO;
  variations: PrintVariationDTO[];
  submissions: GradingSubmissionDTO[];
} | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `SELECT * FROM public.print_jobs WHERE id::text = $1 OR lower(public_job_code) = lower($1) LIMIT 1`,
      [jobIdOrCode],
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
    (j) => j.id === jobIdOrCode || j.publicJobCode.toLowerCase() === jobIdOrCode.toLowerCase(),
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
  releaseLevel: PrintJobDTO["releaseLevel"],
  releaseAt: string | null,
): Promise<PrintJobDTO | null> {
  const details = await getPrintJobDetails(jobIdOrCode);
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

export async function updateSubmissionManual(
  submissionId: string,
  patch: {
    studentId?: string | null;
    discursiveScore?: number;
    status?: "pending_review" | "confirmed";
    manualOverrides?: Record<string, unknown>;
  },
): Promise<GradingSubmissionDTO | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(`SELECT * FROM public.grading_submissions WHERE id=$1`, [submissionId]);
    const r = rows[0];
    if (!r) return null;
    const disc = patch.discursiveScore !== undefined ? patch.discursiveScore : Number(r.discursive_score);
    const obj = Number(r.objective_score);
    const finalScore = Number((obj + disc).toFixed(2));
    const stId = patch.studentId !== undefined ? patch.studentId : r.student_id;
    const status = patch.status ?? r.status;
    await pool.query(
      `UPDATE public.grading_submissions SET student_id=$2, discursive_score=$3, final_score=$4, status=$5 WHERE id=$1`,
      [submissionId, stId, disc, finalScore, status],
    );
    return {
      id: r.id,
      ownerEmail: r.owner_email,
      printJobId: "",
      variationId: r.variation_id,
      variationCode: "",
      studentId: stId,
      detectedAnswers: r.detected_answers,
      manualOverrides: r.manual_overrides,
      objectiveScore: obj,
      discursiveScore: disc,
      finalScore,
      maxScore: Number(r.max_score),
      scanImageBase64: r.scan_image_path,
      status,
      gradedAt: new Date(r.graded_at).toISOString(),
    };
  }

  const state = readLocalState();
  const idx = state.submissions.findIndex((s) => s.id === submissionId);
  if (idx < 0) return null;
  const prev = state.submissions[idx]!;
  const disc = patch.discursiveScore !== undefined ? patch.discursiveScore : prev.discursiveScore;
  const finalScore = Number((prev.objectiveScore + disc).toFixed(2));
  const studentId = patch.studentId !== undefined ? patch.studentId : prev.studentId;
  const st = studentId ? state.students.find((s) => s.id === studentId) : undefined;
  const updated: GradingSubmissionDTO = {
    ...prev,
    studentId,
    studentName: st?.fullName ?? prev.studentName,
    enrollmentCode: st?.enrollmentCode ?? prev.enrollmentCode,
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
      `SELECT pv.print_job_id FROM public.print_variations pv WHERE lower(pv.variation_code) = $1 LIMIT 1`,
      [norm],
    );
    const jobId = rows[0]?.print_job_id as string | undefined;
    if (!jobId) return null;
    const details = await getPrintJobDetails(jobId);
    if (!details) return null;
    const variation = details.variations.find((v) => v.variationCode.toLowerCase() === norm);
    if (!variation) return null;
    const submission = details.submissions.find((s) => s.variationId === variation.id) ?? null;
    const effStudentId = submission?.studentId || variation.studentId;
    const students = await listAllStudents();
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

export async function deleteExam(id: string): Promise<boolean> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(`DELETE FROM public.exams WHERE id=$1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }
  const state = readLocalState();
  const prevLen = state.exams.length;
  state.exams = state.exams.filter((e) => e.id !== id);
  // Preserva lotes ja gerados desvinculando apenas examId
  state.printJobs = state.printJobs.map((pj) =>
    pj.examId === id ? { ...pj, examId: null } : pj,
  );
  writeLocalState(state);
  return state.exams.length < prevLen;
}

export async function updateClass(
  id: string,
  patch: { name?: string; period?: string; institution?: string },
): Promise<ClassDTO | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const { rows } = await pool.query(
      `UPDATE public.classes
       SET name = coalesce($2, name),
           period = coalesce($3, period),
           institution = coalesce($4, institution),
           updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, patch.name ?? null, patch.period ?? null, patch.institution ?? null],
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
  const idx = state.classes.findIndex((c) => c.id === id);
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

export async function deleteClass(id: string): Promise<boolean> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
    const res = await pool.query(`DELETE FROM public.classes WHERE id=$1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }
  const state = readLocalState();
  const prevLen = state.classes.length;
  state.classes = state.classes.filter((c) => c.id !== id);
  state.students = state.students.filter((s) => s.classId !== id);
  writeLocalState(state);
  return state.classes.length < prevLen;
}

export async function updateStudent(
  classId: string,
  studentId: string,
  patch: { enrollmentCode?: string; fullName?: string; lookupPin?: string | null },
): Promise<StudentDTO | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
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
): Promise<{ mode: "deleted" | "archived" } | null> {
  const pool = await getPgPoolIfReachable();
  if (pool) {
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
  const now = new Date();
  const hourKey = `${params.ownerEmail.toLowerCase()}:h:${now.toISOString().slice(0, 13)}`;
  const dayKey = `${params.ownerEmail.toLowerCase()}:d:${now.toISOString().slice(0, 10)}`;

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
