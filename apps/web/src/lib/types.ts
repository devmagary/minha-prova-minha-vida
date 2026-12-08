import type {
  AnswerKeyQuestion,
  ExamGradingMode,
  ExamLayoutConfig,
  QuestionLevel,
  QuestionOption,
  QuestionType,
  RandomizationMode,
  ReleaseLevel,
  RichTextDoc,
  TFScoringMode,
} from "@mpmv/core";

export interface TeacherSettings {
  email: string;
  displayName: string;
  institutionDefault: string;
  departmentDefault: string;
  defaultExamLanguage: "pt-BR" | "en" | "es";
}

export interface HeaderConfig {
  institution: string;
  department: string;
  course: string;
  discipline: string;
  professor: string;
  className: string;
  dateLabel: string;
  instructions: string;
  logoBase64?: string | null;
  customHeaderBase64?: string | null;
}

export interface QuestionDTO {
  id: string;
  shortCode: string;
  ownerEmail: string;
  type: QuestionType;
  language: "pt-BR" | "en" | "es";
  level: QuestionLevel;
  author: string;
  year: number;
  courses: string[];
  subjects: string[];
  stemText: string;
  stemDoc: RichTextDoc;
  options: QuestionOption[];
  discursiveLines: number;
  drawingBoxLines: number;
  tfScoringDefault: TFScoringMode;
  createdAt: string;
  updatedAt: string;
}

export interface ClassDTO {
  id: string;
  ownerEmail: string;
  name: string;
  period: string;
  institution: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentDTO {
  id: string;
  classId: string;
  enrollmentCode: string;
  fullName: string;
  lookupPin: string | null;
  archived: boolean;
  createdAt: string;
}

export interface ExamQuestionItemDTO {
  id: string;
  examId: string;
  questionId: string;
  position: number;
  points: number;
  pointsLocked: boolean;
  discursiveLines: number;
  drawingBoxLines: number;
  question?: QuestionDTO;
}

export interface ExamDTO {
  id: string;
  ownerEmail: string;
  title: string;
  deliveryMode: "printed" | "online_v2";
  gradingMode: ExamGradingMode;
  targetTotalScore: number;
  tfScoringMode: TFScoringMode;
  headerConfig: HeaderConfig;
  layoutConfig: ExamLayoutConfig;
  releaseLevel: ReleaseLevel;
  releaseAt: string | null;
  items: ExamQuestionItemDTO[];
  printJobCount?: number;
  isSharedGroup?: boolean;
  canViewColleagueQuestions?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExamGroupDTO {
  id: string;
  examId: string;
  ownerEmail: string;
  inviteCode: string;
  shareQuestionsVisible: boolean;
  members: string[];
  createdAt: string;
}

export interface PrintVariationDTO {
  id: string;
  printJobId: string;
  variationIndex: number;
  variationCode: string;
  variationPin?: string | null;
  studentId: string | null;
  questionOrder: unknown[];
  answerKey: AnswerKeyQuestion[];
  qrPayload: string;
}

export interface PrintJobDTO {
  id: string;
  ownerEmail: string;
  publicJobCode: string;
  examId: string | null;
  classId: string | null;
  title: string;
  isAnswerSheetOnly: boolean;
  randomizationMode: RandomizationMode;
  tfScoringMode: TFScoringMode;
  totalVariations: number;
  frozenLayout: ExamLayoutConfig;
  frozenAnswerSheetSpec: unknown | null;
  releaseLevel: ReleaseLevel;
  releaseAt: string | null;
  pdfStoragePath: string | null;
  createdAt: string;
}

export interface GradingSubmissionDTO {
  id: string;
  ownerEmail: string;
  printJobId: string;
  variationId: string;
  variationCode: string;
  studentId: string | null;
  studentName?: string | null;
  enrollmentCode?: string | null;
  detectedAnswers: unknown[];
  manualOverrides: Record<string, unknown>;
  objectiveScore: number;
  discursiveScore: number;
  finalScore: number;
  maxScore: number;
  scanImageBase64: string | null;
  status: "pending_review" | "confirmed";
  gradedAt: string;
}

export interface AllowedTeacherExceptionDTO {
  email: string;
  note: string;
  addedBy: string;
  createdAt: string;
}

export interface AdminTeacherSummaryDTO {
  email: string;
  displayName: string;
  isAdmin: boolean;
  isException: boolean;
  examCount: number;
  jobCount: number;
}
