export interface OAuthCallbackResult {
  accessToken: string | null;
  email: string | null;
}

export function extractTokenFromCallback(url: string): OAuthCallbackResult {
  const normalized = url.replace("#", "?");
  try {
    const parsed = new URL(normalized);
    const accessToken =
      parsed.searchParams.get("access_token") || parsed.searchParams.get("token");
    const email = parsed.searchParams.get("email");
    return { accessToken, email };
  } catch {
    return { accessToken: null, email: null };
  }
}
