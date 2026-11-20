import { z } from "zod";
import { EXAM_LANGUAGES } from "./layout";

export const QUESTION_TYPES = ["mc", "tf", "open"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const TF_SCORING_MODES = ["proportional", "all_or_nothing"] as const;
export type TFScoringMode = (typeof TF_SCORING_MODES)[number];

export const QUESTION_LEVELS = [
  "fundamental",
  "medio",
  "tecnico",
  "superior",
] as const;
export type QuestionLevel = (typeof QUESTION_LEVELS)[number];

export const RichTextDocSchema = z.object({
  type: z.literal("doc"),
  content: z.array(z.record(z.unknown())).default([]),
});

export type RichTextDoc = z.infer<typeof RichTextDocSchema>;

export const QuestionOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().default(""),
  doc: RichTextDocSchema.optional(),
  isCorrect: z.boolean().default(false),
});

export type QuestionOption = z.infer<typeof QuestionOptionSchema>;

export const QuestionBaseSchema = z.object({
  id: z.string().uuid().optional(),
  shortCode: z.string().min(3).max(16).optional(),
  type: z.enum(QUESTION_TYPES),
  language: z.enum(EXAM_LANGUAGES).default("pt-BR"),
  level: z.enum(QUESTION_LEVELS).default("medio"),
  author: z.string().trim().min(1).max(80).default("Professor"),
  year: z.number().int().min(1900).max(2100).default(2026),
  courses: z.array(z.string().trim().min(1)).default([]),
  subjects: z.array(z.string().trim().min(1)).default([]),
  stemText: z.string().trim().min(1, "O enunciado é obrigatório."),
  stemDoc: RichTextDocSchema.optional(),
  options: z.array(QuestionOptionSchema).max(8).default([]),
  discursiveLines: z.number().int().min(0).max(50).default(0),
  drawingBoxLines: z.number().int().min(0).max(50).default(0),
  tfScoringDefault: z.enum(TF_SCORING_MODES).default("proportional"),
});

export const QuestionSchema = QuestionBaseSchema.superRefine((q, ctx) => {
  if (q.type === "mc") {
    if (q.options.length < 2 || q.options.length > 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "Questões de múltipla escolha precisam de 2 a 8 alternativas.",
      });
    }
    const correctCount = q.options.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "Questões de múltipla escolha devem ter exatamente 1 alternativa correta.",
      });
    }
  } else if (q.type === "tf") {
    if (q.options.length < 1 || q.options.length > 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "Questões Verdadeiro/Falso precisam de 1 a 8 afirmações.",
      });
    }
  }
});

export type QuestionInput = z.infer<typeof QuestionSchema>;
export type QuestionRecord = z.infer<typeof QuestionBaseSchema> & { id: string; shortCode: string };
