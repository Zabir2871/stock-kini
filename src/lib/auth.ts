import "server-only";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { createHash, randomBytes } from "node:crypto";
import { q1 } from "./db";

export const SESSION_COOKIE = "sk_session";

export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  role: "user" | "admin";
  avatar?: string | null;
}

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) {
    if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET must be set (at least 16 characters).");
    return new TextEncoder().encode("dev-only-secret-change-me-please-123456");
  }
  return new TextEncoder().encode(s);
}

export async function createSession(user: SessionUser, remember: boolean) {
  const days = remember ? 30 : 1;
  const token = await new SignJWT({ uid: user.id, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${days}d`)
    .sign(secret());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    // Without "remember me" the cookie ends when the browser closes.
    ...(remember ? { maxAge: days * 86400 } : {}),
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

/** The signed-in user, or null. Re-reads the user row so a disabled account is locked out at once. */
export async function getUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const row = await q1<{ id: number; username: string; display_name: string; role: string; disabled: boolean; avatar: string | null }>(
      "SELECT id, username, display_name, role, disabled, avatar FROM users WHERE id = $1",
      [payload.uid]
    );
    if (!row || row.disabled) return null;
    return { id: row.id, username: row.username, displayName: row.display_name, role: row.role === "admin" ? "admin" : "user", avatar: row.avatar };
  } catch {
    return null;
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getUser();
  if (!u) throw new HttpError(401, "Sign in to continue.");
  return u;
}

export async function requireAdmin(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "admin") throw new HttpError(403, "Only the superuser can do this.");
  return u;
}

export function newDeviceToken() {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: hashToken(raw) };
}

export function hashToken(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

/** Resolve which user's data a request is about: yourself, or (superuser only) anyone via ?as=<id>. */
export async function targetUser(req: Request): Promise<{ me: SessionUser; userId: number }> {
  const me = await requireUser();
  const as = new URL(req.url).searchParams.get("as");
  if (as && Number(as) !== me.id) {
    if (me.role !== "admin") throw new HttpError(403, "Only the superuser can view other accounts.");
    return { me, userId: Number(as) };
  }
  return { me, userId: me.id };
}
