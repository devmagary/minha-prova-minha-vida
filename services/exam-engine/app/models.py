from typing import Any, Literal
from pydantic import BaseModel, Field


class MarginsCm(BaseModel):
    top: float = Field(default=1.5, ge=0.4, le=4.0)
    right: float = Field(default=1.5, ge=0.4, le=4.0)
    bottom: float = Field(default=1.5, ge=0.4, le=4.0)
    left: float = Field(default=1.5, ge=0.4, le=4.0)


class LayoutConfig(BaseModel):
    preset: Literal[
        "standard_2col",
        "standard_1col",
        "economic",
        "ultra_compact",
        "accessibility",
    ] = "standard_2col"
    columns: Literal[1, 2] = 2
    marginsCm: MarginsCm = Field(default_factory=MarginsCm)
    columnGapCm: float = Field(default=0.6, ge=0.2, le=2.0)
    fontFamily: Literal["latin_modern", "inter", "times", "arial", "atkinson"] = "latin_modern"
    fontSizePt: float = Field(default=10.0, ge=8.0, le=18.0)
    lineHeight: float = Field(default=1.3, ge=1.0, le=2.0)
    compactHeader: bool = False
    paperSize: Literal["a4", "letter", "legal", "a5"] = "a4"
    duplex: bool = True
    answerSheetPosition: Literal["first_page", "last_page", "separate_sheet"] = "last_page"
    answerSheetsPerPage: Literal[1, 2, 4] = 2
    examLanguage: Literal["pt-BR", "en", "es"] = "pt-BR"


class HeaderConfig(BaseModel):
    institution: str = ""
    department: str = ""
    course: str = ""
    discipline: str = ""
    professor: str = ""
    className: str = ""
    dateLabel: str = ""
    instructions: str = ""
    logoBase64: str | None = None
    customHeaderBase64: str | None = None


class QuestionOptionModel(BaseModel):
    id: str = ""
    text: str = ""
    doc: dict[str, Any] | None = None
    isCorrect: bool = False


class VariationQuestionModel(BaseModel):
    order: int = Field(ge=1)
    questionId: str = ""
    type: Literal["mc", "tf", "open"]
    points: float = Field(default=1.0, ge=0.0)
    stemText: str = ""
    stemDoc: dict[str, Any] | None = None
    options: list[QuestionOptionModel] = Field(default_factory=list)
    discursiveLines: int = Field(default=0, ge=0, le=50)
    drawingBoxLines: int = Field(default=0, ge=0, le=50)


class StudentInfoModel(BaseModel):
    id: str = ""
    code: str = ""
    name: str = ""


class VariationInputModel(BaseModel):
    variationIndex: int = Field(ge=0)
    variationCode: str
    qrText: str | None = None
    student: StudentInfoModel | None = None
    questions: list[VariationQuestionModel] = Field(default_factory=list)


class ExamCompileRequest(BaseModel):
    examTitle: str = "Avaliação"
    totalScore: float = 10.0
    tfScoringMode: Literal["proportional", "all_or_nothing"] = "proportional"
    resultPortalUrl: str = "http://localhost:3000/resultado"
    header: HeaderConfig = Field(default_factory=HeaderConfig)
    layout: LayoutConfig = Field(default_factory=LayoutConfig)
    variations: list[VariationInputModel] = Field(min_length=1)
    pageNumberingPerVariation: bool = True
    watermarkMode: Literal["none", "hourly_educational", "demo"] = "none"
    watermarkLabel: str | None = None


class AnswerSheetQuestionSpec(BaseModel):
    order: int = Field(ge=1)
    type: Literal["mc", "tf", "open"]
    points: float = Field(default=1.0, ge=0.0)
    nItems: int = Field(default=5, ge=0, le=8)


class AnswerSheetOnlyRequest(BaseModel):
    examTitle: str = "Cartão-Resposta"
    instructions: str = "Preencha completamente o círculo correspondente à alternativa escolhida com caneta azul ou preta."
    totalScore: float = 10.0
    header: HeaderConfig = Field(default_factory=HeaderConfig)
    layout: LayoutConfig = Field(default_factory=LayoutConfig)
    questionsSpec: list[AnswerSheetQuestionSpec] = Field(default_factory=list)
    variations: list[VariationInputModel] = Field(min_length=1)
    watermarkMode: Literal["none", "hourly_educational", "demo"] = "none"
    watermarkLabel: str | None = None


class OMRQuestionGrade(BaseModel):
    order: int
    type: Literal["mc", "tf", "open"]
    status: Literal["marked_single", "blank", "multiple_marked", "low_confidence", "open"]
    selectedIndices: list[int] = Field(default_factory=list)
    tfMarks: list[Literal["T", "F", "blank", "multiple_marked"]] = Field(default_factory=list)
    maxPoints: float
    earnedPoints: float
    isCorrect: bool
    needsReview: bool
    fillRatios: list[float] = Field(default_factory=list)


class OMRGradeResponse(BaseModel):
    success: bool
    variationCode: str | None = None
    jobCode: str | None = None
    qrRaw: str | None = None
    qrValid: bool = False
    qrReason: str | None = None
    fiducialsFound: bool = False
    student: StudentInfoModel | None = None
    objectiveScore: float = 0.0
    maxObjectiveScore: float = 0.0
    needsReview: bool = False
    questions: list[OMRQuestionGrade] = Field(default_factory=list)
    annotatedImageBase64: str | None = None
    warnings: list[str] = Field(default_factory=list)
