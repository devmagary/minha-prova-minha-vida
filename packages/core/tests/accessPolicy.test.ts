import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALLOWED_EMAIL_DOMAINS,
  extractEmailDomain,
  isAdminEmail,
  isTeacherEmailAllowed,
  parseAllowedEmailDomains,
} from "../src/auth/accessPolicy";

describe("access policy (institutional domain, exceptions, admin)", () => {
  it("defaults allowed domains to enova.educacao.ba.gov.br and strips leading @", () => {
    expect(parseAllowedEmailDomains(undefined)).toEqual([...DEFAULT_ALLOWED_EMAIL_DOMAINS]);
    expect(parseAllowedEmailDomains(" @enova.educacao.ba.gov.br , escola.ba.gov.br ")).toEqual([
      "enova.educacao.ba.gov.br",
      "escola.ba.gov.br",
    ]);
  });

  it("allows institutional @enova.educacao.ba.gov.br emails case-insensitively", () => {
    expect(
      isTeacherEmailAllowed({
        email: "  Maria.Silva@ENOVA.EDUCACAO.BA.GOV.BR ",
        allowedDomains: ["enova.educacao.ba.gov.br"],
        exceptionEmails: [],
        adminEmails: [],
      }),
    ).toBe(true);
  });

  it("rejects unauthorized domains and spoofed lookalike domains", () => {
    const base = {
      allowedDomains: ["enova.educacao.ba.gov.br"],
      exceptionEmails: [],
      adminEmails: [],
    };
    expect(isTeacherEmailAllowed({ ...base, email: "prof@gmail.com" })).toBe(false);
    expect(isTeacherEmailAllowed({ ...base, email: "prof@fakeenova.educacao.ba.gov.br" })).toBe(false);
    expect(isTeacherEmailAllowed({ ...base, email: "prof@enova.educacao.ba.gov.br.evil.com" })).toBe(false);
    expect(isTeacherEmailAllowed({ ...base, email: "not-an-email" })).toBe(false);
    expect(extractEmailDomain("a@@enova.educacao.ba.gov.br")).toBeNull();
  });

  it("allows explicit exception emails and admin emails outside institutional domain", () => {
    expect(
      isTeacherEmailAllowed({
        email: "convidado@gmail.com",
        allowedDomains: ["enova.educacao.ba.gov.br"],
        exceptionEmails: ["convidado@gmail.com"],
        adminEmails: [],
      }),
    ).toBe(true);

    expect(
      isTeacherEmailAllowed({
        email: "chefe.adm@gmail.com",
        allowedDomains: ["enova.educacao.ba.gov.br"],
        exceptionEmails: [],
        adminEmails: ["chefe.adm@gmail.com"],
      }),
    ).toBe(true);

    expect(isAdminEmail("CHEFE.ADM@gmail.com", ["chefe.adm@gmail.com"])).toBe(true);
    expect(isAdminEmail("prof@enova.educacao.ba.gov.br", ["chefe.adm@gmail.com"])).toBe(false);
  });
});
