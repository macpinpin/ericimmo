import type { NextConfig } from "next";

const env = process.env;
if (env.VERCEL_GIT_COMMIT_REF === "develop" || env.NEXT_PUBLIC_APP_ENV === "dev" ||
    env.NODE_ENV === "development" || env.VERCEL_ENV === "preview") {
  const forbidden = ["ANTHROPIC_API_KEY", "CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY"];
  if (env.VERCEL_ENV !== "preview" || env.VERCEL_GIT_COMMIT_REF !== "develop" ||
      !env.DEV_MAIL_GATEWAY_TOKEN?.trim()) {
    forbidden.push("RESEND_API_KEY");
  }
  if (env.VERCEL_ENV === "production" || env.NEXT_PUBLIC_APP_ENV !== "dev" ||
      env.NEXT_PUBLIC_SUPABASE_URL !== "https://zumzvmeewcdsihecwuck.supabase.co" ||
      !env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.startsWith("sb_publishable_") ||
      forbidden.some(key => env[key]?.trim())) {
    throw new Error("Configuration DEV refusée. Vérifier la cible Supabase et les secrets hérités.");
  }
}

const nextConfig: NextConfig = {
  // Le navigateur sans écran utilisé par l'import d'annonces : ses binaires
  // compressés doivent être embarqués avec la fonction serveur.
  outputFileTracingIncludes: {
    '/api/import-listing': ['./node_modules/@sparticuz/chromium/bin/**/*'],
  },
};

export default nextConfig;
