import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedTeacher } from "@/lib/auth";
import { getPrintJobDetails, listAllStudents } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { jobId: string } }) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });

  const details = await getPrintJobDetails(params.jobId, user.email);
  if (!details) return NextResponse.json({ error: "Lote não encontrado." }, { status: 404 });

  const students = await listAllStudents(user.email);

  return NextResponse.json({
    job: {
      id: details.job.id,
      publicJobCode: details.job.publicJobCode,
      title: details.job.title,
      tfScoringMode: details.job.tfScoringMode,
      isAnswerSheetOnly: details.job.isAnswerSheetOnly,
      totalVariations: details.job.totalVariations,
      createdAt: details.job.createdAt,
    },
    students: students
      .filter((s) => !s.archived)
      .map((s) => ({
        id: s.id,
        classId: s.classId,
        enrollmentCode: s.enrollmentCode,
        fullName: s.fullName,
      })),
    variations: details.variations.map((v) => {
      const maxScore = Number(
        v.answerKey.reduce((acc, q) => acc + Number(q.points), 0).toFixed(2),
      );
      const maxObjectiveScore = Number(
        v.answerKey
          .filter((q) => q.type !== "open")
          .reduce((acc, q) => acc + Number(q.points), 0)
          .toFixed(2),
      );
      const hasDiscursive = v.answerKey.some((q) => q.type === "open");
      return {
        id: v.id,
        variationCode: v.variationCode,
        variationIndex: v.variationIndex,
        variationPin: v.variationPin ?? null,
        studentId: v.studentId,
        maxScore: maxScore > 0 ? maxScore : 10,
        maxObjectiveScore: maxObjectiveScore > 0 ? maxObjectiveScore : maxScore > 0 ? maxScore : 10,
        hasDiscursive,
      };
    }),
  });
}
