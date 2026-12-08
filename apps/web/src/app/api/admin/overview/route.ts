import { NextResponse, type NextRequest } from "next/server";
import {
  getAdminEmails,
  getAllowedEmailDomains,
  getAuthenticatedTeacher,
} from "@/lib/auth";
import {
  adminListAllExams,
  adminListAllPrintJobs,
  adminListAllTeachers,
  listAllowedTeacherExceptions,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedTeacher(req);
  if (!user) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Acesso restrito ao perfil administrador." },
      { status: 403 },
    );
  }

  const [exceptions, teachers, exams, jobs] = await Promise.all([
    listAllowedTeacherExceptions(),
    adminListAllTeachers(),
    adminListAllExams(),
    adminListAllPrintJobs(),
  ]);

  return NextResponse.json({
    allowedDomains: getAllowedEmailDomains(),
    adminEmails: getAdminEmails(),
    exceptions,
    teachers,
    exams,
    jobs,
  });
}
