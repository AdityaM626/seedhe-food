"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  completePasswordReset,
  createSession,
  isPasswordValid,
  isUniversityEmail,
  normalizeEmail,
  registerCustomer,
  requestPasswordReset,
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
  const password = field(data, "password");
  if (!isUniversityEmail(email) || !name || name.length > 100 || !universityId || universityId.length > 64 || !isPasswordValid(password)) {
    redirect("/account/register?status=invalid");
  }
  if (!await registerCustomer(email, name, universityId, password)) {
    redirect("/account/register?status=unavailable");
  }
  redirect("/account/sign-in?status=registered");
}

export async function forgotPassword(data: FormData) {
  const email = normalizeEmail(field(data, "email"));
  if (email.length <= 254 && email.includes("@")) await requestPasswordReset(email);
  redirect("/account/reset?status=sent");
}

export async function resetPassword(data: FormData) {
  const success = await completePasswordReset(field(data, "token").trim(), field(data, "password"));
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
