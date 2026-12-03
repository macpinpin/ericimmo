import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Le navigateur sans écran utilisé par l'import d'annonces : ses binaires
  // compressés doivent être embarqués avec la fonction serveur.
  outputFileTracingIncludes: {
    '/api/import-listing': ['./node_modules/@sparticuz/chromium/bin/**/*'],
  },
};

export default nextConfig;
