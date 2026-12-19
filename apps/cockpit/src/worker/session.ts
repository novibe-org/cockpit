import { z } from "zod";
import type { Env } from "./env";

const SESSION = "__Host-session";
const STATE = "__Host-oauth-state";
const STATE_LIFETIME = 600;
const TOKEN_LIFETIME = 8 * 60 * 60;

const TokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive().optional(),
});

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

const cookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

function cookieOf(request: Request, name: string): string | undefined {
  for (const pair of request.headers.get("cookie")?.split(";") ?? []) {
    const [key, value] = pair.trim().split("=", 2);
    if (key === name && value) return value;
  }
  return undefined;
}

const callbackOf = (request: Request) => new URL("/auth/callback", request.url).toString();

export function signingIn(request: Request, env: Env): Response {
  const state = randomHex();
  const authorize = new URL("/login/oauth/authorize", env.GITHUB_URL);
  authorize.search = new URLSearchParams({
    client_id: env.GITHUB_APP_CLIENT_ID,
    redirect_uri: callbackOf(request),
    state,
  }).toString();
  return new Response(null, {
    status: 302,
    headers: { location: authorize.toString(), "set-cookie": cookie(STATE, state, STATE_LIFETIME) },
  });
}

export async function exchanged(
  env: Env,
  code: string,
  callback: string,
  verifier?: string,
): Promise<{ token: string; lifetime: number } | undefined> {
  const answer = await fetch(new URL("/login/oauth/access_token", env.GITHUB_URL), {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "user-agent": "novibe-cockpit",
    },
    body: JSON.stringify({
      client_id: env.GITHUB_APP_CLIENT_ID,
      client_secret: env.GITHUB_APP_CLIENT_SECRET,
      code,
      redirect_uri: callback,
      ...(verifier && { code_verifier: verifier }),
    }),
  });
  const token = TokenSchema.safeParse(await answer.json().catch(() => undefined));
  if (!answer.ok || !token.success) return undefined;
  const lifetime = Math.min(token.data.expires_in ?? TOKEN_LIFETIME, TOKEN_LIFETIME);
  return { token: token.data.access_token, lifetime };
}

export async function signedIn(request: Request, env: Env): Promise<Response> {
  const asked = new URL(request.url).searchParams;
  const code = asked.get("code");
  const state = asked.get("state");
  if (!code || !state || state !== cookieOf(request, STATE)) {
    return new Response("the sign-in could not be checked, start it again", { status: 400 });
  }
  const token = await exchanged(env, code, callbackOf(request));
  if (!token) return new Response("GitHub did not sign you in, start it again", { status: 502 });
  const session = randomHex();
  const lifetime = token.lifetime;
  await env.SESSIONS.put(session, token.token, { expirationTtl: lifetime });
  const headers = new Headers({ location: new URL("/", request.url).toString() });
  headers.append("set-cookie", cookie(SESSION, session, lifetime));
  headers.append("set-cookie", cookie(STATE, "", 0));
  return new Response(null, { status: 302, headers });
}

export async function tokenOf(request: Request, env: Env): Promise<string | undefined> {
  const session = cookieOf(request, SESSION);
  return session ? ((await env.SESSIONS.get(session)) ?? undefined) : undefined;
}

export async function signingOut(request: Request, env: Env): Promise<Response> {
  const session = cookieOf(request, SESSION);
  if (session) await env.SESSIONS.delete(session);
  return new Response(null, {
    status: 303,
    headers: {
      location: new URL("/", request.url).toString(),
      "set-cookie": cookie(SESSION, "", 0),
    },
  });
}
