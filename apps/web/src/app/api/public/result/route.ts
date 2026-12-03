import { NextResponse, type NextRequest } from "next/server";
import { checkReleaseAccess, projectStudentResult, type FullSubmissionView } from "@mpmv/core";
import { lookupVariationForStudentPortal } from "@/lib/store";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      examCode?: string;
      enrollmentOrPin?: string;
    };
    const examCode = (body.examCode || "").trim();
    const enrollmentOrPin = (body.enrollmentOrPin || "").trim();

    if (!examCode) {
      return NextResponse.json({ error: "Informe o código da prova (ex: MP-XXXXXX.0)." }, { status: 400 });
    }

    const found = await lookupVariationForStudentPortal(examCode);
    if (!found) {
      return NextResponse.json({ status: "not_found" });
    }

    const policy = {
      releaseLevel: found.job.releaseLevel,
      releaseAt: found.job.releaseAt,
    };

    const access = checkReleaseAccess(policy);
    if (!access.released) {
      return NextResponse.json({
        status: "blocked",
        reason: access.reason ?? "private",
        releaseAt: policy.releaseAt,
      });
    }

    if (access.requiresStudentCredential && !enrollmentOrPin) {
      return NextResponse.json({
        status: "requires_credential",
        releaseLevel: found.job.releaseLevel,
      });
    }

    const answerKeyFormatted: FullSubmissionView["answerKey"] = found.variation.answerKey.map((ak) => ({
      order: ak.order,
      type: ak.type,
      points: ak.points,
      correctAnswer: ak.type === "mc" ? ak.correctIndex : ak.type === "tf" ? ak.tfKey : null,
    }));

    if (policy.releaseLevel === "public_key") {
      const projected = projectStudentResult(
        policy,
        {
          variationCode: found.variation.variationCode,
          examTitle: found.job.title,
          finalScore: 0,
          maxScore: 0,
          objectiveScore: 0,
          discursiveScore: 0,
          answerKey: answerKeyFormatted,
        },
        false,
      );
      return NextResponse.json(projected);
    }

    if (!found.submission) {
      return NextResponse.json({ status: "not_graded_yet" });
    }

    const credNorm = enrollmentOrPin.toLowerCase();
    const matchedVariationPin = Boolean(
      found.variation.variationPin && found.variation.variationPin.toLowerCase() === credNorm,
    );
    const matchedStudentCred = Boolean(
      found.student &&
        (found.student.enrollmentCode.toLowerCase() === credNorm ||
          (found.student.lookupPin && found.student.lookupPin.toLowerCase() === credNorm)),
    );
    const credentialMatched = matchedVariationPin || matchedStudentCred;

    const detectedByOrder = new Map<number, unknown>();
    const earnedByOrder = new Map<number, number>();
    for (const da of found.submission.detectedAnswers as Array<{
      order?: number;
      selectedIndices?: number[];
      tfMarks?: string[];
      earnedPoints?: number;
    }>) {
      if (typeof da.order === "number") {
        detectedByOrder.set(da.order, da.selectedIndices ?? da.tfMarks ?? null);
        if (typeof da.earnedPoints === "number") {
          earnedByOrder.set(da.order, da.earnedPoints);
        }
      }
    }

    const view: FullSubmissionView = {
      variationCode: found.variation.variationCode,
      examTitle: found.job.title,
      studentName: found.student?.fullName ?? null,
      enrollmentCode: found.student?.enrollmentCode ?? null,
      finalScore: found.submission.finalScore,
      maxScore: found.submission.maxScore,
      objectiveScore: found.submission.objectiveScore,
      discursiveScore: found.submission.discursiveScore,
      answerKey: answerKeyFormatted.map((ak) => ({
        ...ak,
        studentAnswer: detectedByOrder.get(ak.order),
        earnedPoints: earnedByOrder.get(ak.order),
      })),
      scanImageUrl: found.submission.scanImageBase64,
    };

    const projected = projectStudentResult(policy, view, credentialMatched);
    return NextResponse.json(projected);
  } catch {
    return NextResponse.json({ error: "Erro ao consultar resultado." }, { status: 400 });
  }
}
