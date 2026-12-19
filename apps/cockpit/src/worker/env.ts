export interface Env {
  GITHUB_URL: string;
  GITHUB_API_URL: string;
  GITHUB_APP_SLUG: string;
  GITHUB_APP_CLIENT_ID: string;
  GITHUB_APP_CLIENT_SECRET: string;
  WORKFLOW: string;
  PLAN: D1Database;
  SESSIONS: KVNamespace;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: import("@cloudflare/workers-oauth-provider").OAuthHelpers;
}
