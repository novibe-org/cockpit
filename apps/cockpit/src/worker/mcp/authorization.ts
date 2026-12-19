import { authorizationErrorRedirect } from "@cloudflare/workers-oauth-provider";
import { z } from "zod";
import type { Env } from "../env";
import { exchanged } from "../session";
import { consentPage } from "./consent";

export type Granted = { token: string; expiresAt: number };

const callbackOf = (request: Request) => new URL("/auth/agent-callback", request.url).toString();

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function authorizing(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  if (request.method === "GET") {
    const asked = await oauth.parseAuthRequest(request);
    const shown = await oauth.describeConsent(asked);
    const { handle, headers } = await oauth.beginConsent(asked);
    headers.set("content-type", "text/html; charset=utf-8");
    return new Response(
      consentPage(shown.clientName, shown.redirectHost, shown.redirectIsLoopback, handle),
      {
        headers,
      },
    );
  }
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "allow") {
    const denied = await oauth.denyConsent(request, handle);
    denied.headers.set("location", authorizationErrorRedirect(denied.request, "access_denied"));
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(request, handle);
  const verifier = randomHex();
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { verifier },
    headers: approved.headers,
  });
  const authorize = new URL("/login/oauth/authorize", env.GITHUB_URL);
  authorize.search = new URLSearchParams({
    client_id: env.GITHUB_APP_CLIENT_ID,
    redirect_uri: callbackOf(request),
    state,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: "S256",
  }).toString();
  headers.set("location", authorize.toString());
  return new Response(null, { status: 302, headers });
}

const UserSchema = z.object({ id: z.number() });

export async function agentSignedIn(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const {
    request: asked,
    data,
    headers,
  } = await oauth.finishUpstream<{ verifier: string }>(request);
  const code = new URL(request.url).searchParams.get("code");
  const token = code && (await exchanged(env, code, callbackOf(request), data.verifier));
  if (!token) {
    headers.set("location", authorizationErrorRedirect(asked, "access_denied"));
    return new Response(null, { status: 302, headers });
  }
  const user = await fetch(new URL("/user", env.GITHUB_API_URL), {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token.token}`,
      "user-agent": "novibe-cockpit",
    },
  });
  const known = UserSchema.safeParse(user.ok ? await user.json() : undefined);
  if (!known.success) {
    headers.set("location", authorizationErrorRedirect(asked, "access_denied"));
    return new Response(null, { status: 302, headers });
  }
  const { id } = known.data;
  const { redirectTo } = await oauth.completeAuthorization({
    request: asked,
    userId: String(id),
    metadata: {},
    scope: asked.scope,
    props: { token: token.token, expiresAt: Date.now() + token.lifetime * 1000 } satisfies Granted,
  });
  headers.set("location", redirectTo);
  return new Response(null, { status: 302, headers });
}

// A grant, and every token it gives, ends when the GitHub user access token inside it does.
export function lastingAsItsToken({ props }: { props: Granted }) {
  const left = Math.max(1, Math.floor((props.expiresAt - Date.now()) / 1000));
  return { refreshTokenTTL: left, accessTokenTTL: Math.min(left, 60 * 60) };
}
