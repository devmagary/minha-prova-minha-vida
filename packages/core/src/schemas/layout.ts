import { z } from "zod";

export const LAYOUT_PRESET_IDS = [
  "standard_2col",
  "standard_1col",
  "economic",
  "ultra_compact",
  "accessibility",
] as const;

export type LayoutPresetId = (typeof LAYOUT_PRESET_IDS)[number];

export const FONT_FAMILY_IDS = [
  "latin_modern",
  "inter",
  "times",
  "arial",
  "atkinson",
] as const;

export type FontFamilyId = (typeof FONT_FAMILY_IDS)[number];

export const PAPER_SIZE_IDS = ["a4", "letter", "legal", "a5"] as const;
export type PaperSizeId = (typeof PAPER_SIZE_IDS)[number];

export const ANSWER_SHEET_POSITIONS = [
  "first_page",
  "last_page",
  "separate_sheet",
] as const;
export type AnswerSheetPosition = (typeof ANSWER_SHEET_POSITIONS)[number];

export const EXAM_LANGUAGES = ["pt-BR", "en", "es"] as const;
export type ExamLanguage = (typeof EXAM_LANGUAGES)[number];

export const MarginsCmSchema = z.object({
  top: z.number().min(0.4).max(4.0),
  right: z.number().min(0.4).max(4.0),
  bottom: z.number().min(0.4).max(4.0),
  left: z.number().min(0.4).max(4.0),
});

export type MarginsCm = z.infer<typeof MarginsCmSchema>;

export const ExamLayoutConfigSchema = z.object({
  preset: z.enum(LAYOUT_PRESET_IDS).default("standard_2col"),
  columns: z.union([z.literal(1), z.literal(2)]).default(2),
  marginsCm: MarginsCmSchema.default({ top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 }),
  columnGapCm: z.number().min(0.2).max(2.0).default(0.6),
  fontFamily: z.enum(FONT_FAMILY_IDS).default("latin_modern"),
  fontSizePt: z.number().min(8).max(18).default(10),
  lineHeight: z.number().min(1.0).max(2.0).default(1.3),
  compactHeader: z.boolean().default(false),
  paperSize: z.enum(PAPER_SIZE_IDS).default("a4"),
  duplex: z.boolean().default(true),
  answerSheetPosition: z.enum(ANSWER_SHEET_POSITIONS).default("last_page"),
  answerSheetsPerPage: z.union([z.literal(1), z.literal(2), z.literal(4)]).default(2),
  examLanguage: z.enum(EXAM_LANGUAGES).default("pt-BR"),
});

export type ExamLayoutConfig = z.infer<typeof ExamLayoutConfigSchema>;

export interface LayoutPresetDefinition {
  id: LayoutPresetId;
  label: string;
  description: string;
  defaults: Omit<ExamLayoutConfig, "preset" | "paperSize" | "duplex" | "answerSheetPosition" | "answerSheetsPerPage" | "examLanguage">;
}

export const LAYOUT_PRESETS: Record<LayoutPresetId, LayoutPresetDefinition> = {
  standard_2col: {
    id: "standard_2col",
    label: "Padrão (2 Colunas)",
    description: "Layout clássico em duas colunas equilibradas com margens de 1,5 cm.",
    defaults: {
      columns: 2,
      marginsCm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 },
      columnGapCm: 0.6,
      fontFamily: "latin_modern",
      fontSizePt: 10,
      lineHeight: 1.3,
      compactHeader: false,
    },
  },
  standard_1col: {
    id: "standard_1col",
    label: "Padrão (1 Coluna)",
    description: "Texto em coluna única com margens confortáveis de 2,0 cm.",
    defaults: {
      columns: 1,
      marginsCm: { top: 2.0, right: 2.0, bottom: 2.0, left: 2.0 },
      columnGapCm: 0.5,
      fontFamily: "latin_modern",
      fontSizePt: 10.5,
      lineHeight: 1.35,
      compactHeader: false,
    },
  },
  economic: {
    id: "economic",
    label: "Econômico",
    description: "Reduz espaçamentos e usa margens de 1,0 cm para economizar papel.",
    defaults: {
      columns: 2,
      marginsCm: { top: 1.0, right: 1.0, bottom: 1.0, left: 1.0 },
      columnGapCm: 0.5,
      fontFamily: "inter",
      fontSizePt: 9,
      lineHeight: 1.2,
      compactHeader: true,
    },
  },
  ultra_compact: {
    id: "ultra_compact",
    label: "Ultra-Compacto (0,5 cm)",
    description: "Margens mínimas de 0,5 cm em todos os lados para caber o máximo de questões por folha.",
    defaults: {
      columns: 2,
      marginsCm: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
      columnGapCm: 0.4,
      fontFamily: "inter",
      fontSizePt: 8.5,
      lineHeight: 1.15,
      compactHeader: true,
    },
  },
  accessibility: {
    id: "accessibility",
    label: "Acessibilidade (Ampliada)",
    description: "Coluna única, fonte ampliada 14pt de alta legibilidade e maior entrelinhamento.",
    defaults: {
      columns: 1,
      marginsCm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 },
      columnGapCm: 0.5,
      fontFamily: "atkinson",
      fontSizePt: 14,
      lineHeight: 1.45,
      compactHeader: false,
    },
  },
};

export function createLayoutFromPreset(
  presetId: LayoutPresetId,
  overrides: Partial<ExamLayoutConfig> = {},
): ExamLayoutConfig {
  const preset = LAYOUT_PRESETS[presetId];
  return ExamLayoutConfigSchema.parse({
    preset: presetId,
    ...preset.defaults,
    marginsCm: { ...preset.defaults.marginsCm, ...(overrides.marginsCm ?? {}) },
    ...overrides,
  });
}
