import { isGoogleOAuthConfigured, isStrictProductionAuth } from "@/lib/auth";
import { LoginClient } from "./LoginClient";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <LoginClient
      productionAuthOnly={isStrictProductionAuth()}
      googleConfigured={isGoogleOAuthConfigured()}
    />
  );
}
