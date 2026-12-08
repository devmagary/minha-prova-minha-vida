export const DEFAULT_ALLOWED_EMAIL_DOMAINS = ["enova.educacao.ba.gov.br"] as const;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseCsvList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\n;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function parseAllowedEmailDomains(raw: string | undefined | null): string[] {
  const parsed = parseCsvList(raw)
    .map((d) => d.replace(/^@+/, ""))
    .filter(Boolean);
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_ALLOWED_EMAIL_DOMAINS];
}

export function extractEmailDomain(email: string): string | null {
  const norm = normalizeEmail(email);
  const firstAt = norm.indexOf("@");
  const lastAt = norm.lastIndexOf("@");
  if (firstAt <= 0 || firstAt !== lastAt) return null;
  const domain = norm.slice(firstAt + 1);
  if (!domain || !domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) {
    return null;
  }
  return domain;
}

export function isAdminEmail(email: string, adminEmails: Iterable<string>): boolean {
  const norm = normalizeEmail(email);
  if (!norm) return false;
  for (const admin of adminEmails) {
    if (normalizeEmail(admin) === norm) return true;
  }
  return false;
}

export function isTeacherEmailAllowed(params: {
  email: string;
  allowedDomains: Iterable<string>;
  exceptionEmails: Iterable<string>;
  adminEmails: Iterable<string>;
}): boolean {
  const norm = normalizeEmail(params.email);
  const domain = extractEmailDomain(norm);
  if (!domain) return false;

  if (isAdminEmail(norm, params.adminEmails)) return true;

  for (const exc of params.exceptionEmails) {
    if (normalizeEmail(exc) === norm) return true;
  }

  for (const allowedDomain of params.allowedDomains) {
    const cleanDomain = allowedDomain.trim().toLowerCase().replace(/^@+/, "");
    if (cleanDomain && domain === cleanDomain) {
      return true;
    }
  }

  return false;
}
