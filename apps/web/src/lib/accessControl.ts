import { isTeacherEmailAllowed } from "@mpmv/core";
import { getAdminEmails, getAllowedEmailDomains } from "./auth";
import { listAllowedTeacherExceptions } from "./store";

export async function checkTeacherEmailAllowed(email: string): Promise<boolean> {
  const exceptions = await listAllowedTeacherExceptions();
  return isTeacherEmailAllowed({
    email,
    allowedDomains: getAllowedEmailDomains(),
    exceptionEmails: exceptions.map((e) => e.email),
    adminEmails: getAdminEmails(),
  });
}
