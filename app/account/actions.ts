"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  completeChallenge,
  createSession,
  isPasswordValid,
  isUniversityEmail,
  normalizeEmail,
  registerCustomer,
  requestChallenge,
  revokeSession,
  sessionCookie,
  sessionSeconds,
} from "@/lib/identity";

function field(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}

export async function register(data: FormData) {
  const email = normalizeEmail(field(data, "email"));
  const name = field(data, "name").trim();
  const universityId = field(data, "universityId").trim();
  if (!isUniversityEmail(email) || !name || name.length > 100 || !universityId || universityId.length > 64) {
    redirect("/account/register?status=invalid");
  }
  await registerCustomer(email, name, universityId);
  redirect("/account/verify?status=sent");
}

export async function resendVerification(data: FormData) {
  const email = normalizeEmail(field(data, "email"));
  if (isUniversityEmail(email)) await requestChallenge(email, "VERIFY");
  redirect("/account/verify?status=sent");
}

export async function forgotPassword(data: FormData) {
  const email = normalizeEmail(field(data, "email"));
  if (email.length <= 254 && email.includes("@")) await requestChallenge(email, "RESET");
  redirect("/account/reset?status=sent");
}

export async function verify(data: FormData) {
  const success = await completeChallenge(field(data, "token").trim(), field(data, "password"), "VERIFY");
  if (!success) redirect("/account/verify?status=invalid");
  redirect("/account/sign-in?status=verified");
}

export async function resetPassword(data: FormData) {
  const success = await completeChallenge(field(data, "token").trim(), field(data, "password"), "RESET");
  if (!success) redirect("/account/reset?status=invalid");
  redirect("/account/sign-in?status=reset");
}

export async function signIn(data: FormData) {
  const email = normalizeEmail(field(data, "email"));
  const password = field(data, "password");
  const token = email.length <= 254 && email.includes("@") && isPasswordValid(password)
    ? await createSession(email, password)
    : null;
  if (!token) redirect("/account/sign-in?status=invalid");
  const jar = await cookies();
  const previous = jar.get(sessionCookie)?.value;
  if (previous) await revokeSession(previous);
  jar.set(sessionCookie, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.AUTH_LOCAL_MAIL !== "1",
    path: "/",
    maxAge: sessionSeconds,
  });
  redirect("/account");
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  if (token) await revokeSession(token);
  jar.delete(sessionCookie);
  redirect("/");
}
