import { useSession } from "@tanstack/react-start/server";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

type AdminSession = { admin?: boolean };

const g = globalThis as typeof globalThis & {
  __studioDeskSessionSecret?: string;
  __studioDeskClaimedAdminHash?: string;
};

function getSessionSecret(): string {
  const configured = process.env["SESSION_SECRET"];
  if (configured && configured.length >= 32) return configured;
  if (!g.__studioDeskSessionSecret) {
    g.__studioDeskSessionSecret = randomBytes(32).toString("hex");
  }
  return g.__studioDeskSessionSecret;
}

function sessionConfig() {
  return {
    password: getSessionSecret(),
    name: "owner-session",
    maxAge: 60 * 60 * 24 * 30,
    cookie: { httpOnly: true, secure: true, sameSite: "none" as const, path: "/" },
  };
}

export function getAuthStatus() {
  const envConfigured = Boolean(process.env["ADMIN_PASSWORD"]);
  const hasClaimed = Boolean(g.__studioDeskClaimedAdminHash);
  return {
    envConfigured,
    needsSetup: !envConfigured && !hasClaimed,
  };
}

export function claimAdminPassword(password: string): boolean {
  if (process.env["ADMIN_PASSWORD"] || g.__studioDeskClaimedAdminHash) {
    return false;
  }
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  g.__studioDeskClaimedAdminHash = `${salt}:${hash}`;
  return true;
}

export function passwordMatches(input: string): boolean {
  const expected = process.env["ADMIN_PASSWORD"];
  if (expected) {
    const a = createHash("sha256").update(input, "utf8").digest();
    const b = createHash("sha256").update(expected, "utf8").digest();
    return timingSafeEqual(a, b);
  }

  const claimed = g.__studioDeskClaimedAdminHash;
  if (!claimed) {
    return false;
  }
  const [salt, storedHex] = claimed.split(":");
  if (!salt || !storedHex) return false;
  const derived = scryptSync(input, salt, 64);
  const stored = Buffer.from(storedHex, "hex");
  if (derived.length !== stored.length) return false;
  return timingSafeEqual(derived, stored);
}

export async function getAdminSession() {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useSession<AdminSession>(sessionConfig());
}

export async function isAdmin() {
  const s = await getAdminSession();
  return s.data.admin === true;
}

export async function requireAdmin() {
  if (!(await isAdmin())) throw new Error("Unauthorized");
}
