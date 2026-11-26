import { existsSync } from "node:fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const nodeEnv = process.env.NODE_ENV?.trim();
const production = ['prod', 'production'].includes(nodeEnv);
if (nodeEnv === "dev" || production) {
  const envPath = join(__dirname, nodeEnv === "dev" ? ".env.dev" : ".env");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

export const {
  // CORS — frontend URLs
  CLIENT_PROD_URL: client_prod_url,
  ADMIN_PROD_URL: admin_prod_url,
  CLIENT_DEV_URL: client_dev_url,
  ADMIN_DEV_URL: admin_dev_url,

  // PostgreSQL — used by native SQL operations.
  DATABASE_URL: databaseUrl,

  // Gmail — optional (used for new-user + password-change notifications)
  SERVICE: gmailService,
  GMAILPORT: gmailPort,
  GMAILUSER: gmailUser,
  GMAILPASS: gmailPass,
} = process.env;

export const port = process.env.PORT || 8080;

export const nativeAuthConfig = {
  clientOrigin: production ? client_prod_url : client_dev_url,
  adminOrigin: production ? admin_prod_url : admin_dev_url,
  secureCookies: production,
};
