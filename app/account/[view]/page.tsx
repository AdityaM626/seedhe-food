import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { forgotPassword, register, resendVerification, resetPassword, signIn, verify } from "../actions";

const titles = {
  "sign-in": "Sign in",
  register: "Create an account",
  verify: "Verify your account",
  forgot: "Request a password reset",
  reset: "Set a new password",
};

const messages: Record<keyof typeof titles, Record<string, string>> = {
  "sign-in": {
    invalid: "Sign-in failed. Check your credentials and account verification, or try again later.",
    verified: "Email verified. You can now sign in.",
    reset: "Password updated. Sign in with your new password.",
  },
  register: { invalid: "Enter your name, a permitted university email, and your student or staff ID." },
  verify: {
    sent: "If this account is eligible, a verification code has been sent.",
    invalid: "The code is invalid or expired, or the password does not meet the length requirement.",
  },
  forgot: {},
  reset: {
    sent: "If this account is eligible, a reset code has been sent.",
    invalid: "The code is invalid or expired, or the password does not meet the length requirement.",
  },
};

const input = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2";
const button = "w-fit cursor-pointer rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground";
const link = "font-semibold text-primary underline-offset-4 hover:underline";

function EmailField() {
  return <label>University email<input className={input} required name="email" type="email" autoComplete="email" maxLength={254} /></label>;
}

function PasswordField({ current = false }: { current?: boolean }) {
  return (
    <label>
      {current ? "Password" : "New password (12–128 characters)"}
      <input className={input} required name="password" type="password" autoComplete={current ? "current-password" : "new-password"} minLength={12} maxLength={128} />
    </label>
  );
}

function CodeField() {
  return <label>Code<input className={input} required name="token" autoComplete="one-time-code" minLength={64} maxLength={64} /></label>;
}

export default async function AccountForm({ params, searchParams }: PageProps<"/account/[view]">) {
  const { view } = await params;
  if (!Object.hasOwn(titles, view)) notFound();
  const key = view as keyof typeof titles;
  const { status } = await searchParams;
  const localMail = process.env.AUTH_LOCAL_MAIL === "1";
  const demoDomain = (process.env.AUTH_EMAIL_DOMAINS ?? "").toLowerCase().split(",").map((domain) => domain.trim()).includes("seedhefood.test");
  const message = typeof status === "string" && Object.hasOwn(messages[key], status) ? messages[key][status] : null;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-lg px-5 py-10">
      <Link className={link} href="/">Back to SeedheFood</Link>
      <h1 className="mt-6 text-4xl font-bold">{titles[key]}</h1>
      <Card className="mt-6 p-6">
        {message && <p className="mb-4 text-muted-foreground" role="status">{localMail && status === "sent" ? "If the account is eligible, a code is available in the local mailbox." : message}</p>}
        {key === "sign-in" && (
          <p className="mb-4 text-sm text-muted-foreground">
            Customers, Canteen Admins, and Super Admins sign in here. The dashboard opens automatically for your role.
          </p>
        )}
        {localMail && key === "register" && (
          <p className="mb-4 text-sm text-muted-foreground">
            {demoDomain ? "For this preview, use an unused @seedhefood.test address and a made-up ID. " : ""}
            Registration creates a customer account. Your verification code goes to the local mailbox.
          </p>
        )}
        {localMail && (key === "verify" || key === "reset") && (
          <p className="mb-4 text-sm text-muted-foreground">
            Open the matching message in the project’s local mailbox (by default <code>.local-mail/</code>) and paste the full code from its <code>body</code> field.
          </p>
        )}
        {key === "sign-in" && (
          <>
            <form className="grid gap-4" action={signIn}>
              <EmailField />
              <PasswordField current />
              <button className={button}>Sign in</button>
            </form>
            <nav aria-label="Account options" className="mt-6 flex flex-wrap gap-4">
              <Link className={link} href="/account/register">Create an account</Link>
              <Link className={link} href="/account/forgot">Forgot password?</Link>
              <Link className={link} href="/account/verify">Verify email</Link>
            </nav>
          </>
        )}
        {key === "register" && (
          <form className="grid gap-4" action={register}>
            <label>Name<input className={input} required name="name" autoComplete="name" maxLength={100} /></label>
            <EmailField />
            <label>Student or staff ID<input className={input} required name="universityId" maxLength={64} /></label>
            <button className={button}>Send verification code</button>
          </form>
        )}
        {key === "forgot" && (
          <form className="grid gap-4" action={forgotPassword}>
            <EmailField />
            <button className={button}>Send reset code</button>
          </form>
        )}
        {(key === "verify" || key === "reset") && (
          <form className="grid gap-4" action={key === "verify" ? verify : resetPassword}>
            <CodeField />
            <PasswordField />
            <button className={button}>{key === "verify" ? "Verify and set password" : "Save password"}</button>
          </form>
        )}
        {key === "verify" && (
          <details className="mt-6">
            <summary className={link}>Send another verification code</summary>
            <form className="mt-4 grid gap-4" action={resendVerification}>
              <EmailField />
              <button className={button}>Resend code</button>
            </form>
          </details>
        )}
        {key !== "sign-in" && <Link href="/account/sign-in" className={`mt-6 inline-block ${link}`}>Back to sign in</Link>}
      </Card>
    </main>
  );
}
