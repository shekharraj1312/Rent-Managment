"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageCircle, Mail } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { normalizeIndianMobile, formatIndianMobile } from "@/lib/phone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";
import { cn } from "@/lib/utils";
import { safeNextPath, withNext } from "@/lib/safe-next";
import { useNextParam } from "@/lib/use-next-param";

type Mode = "phone" | "email";

export function SignInForm() {
  const next = useNextParam();
  const [mode, setMode] = useState<Mode>("phone");
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1" className="text-xl">Sign in</CardTitle>
        <CardDescription>New here? Signing in with your mobile number creates your account.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div role="tablist" aria-label="Sign-in method" className="bg-muted grid grid-cols-2 gap-1 rounded-lg p-1">
          {(["phone", "email"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium",
                mode === m ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {m === "phone" ? <MessageCircle className="size-4" /> : <Mail className="size-4" />}
              {m === "phone" ? "Mobile" : "Email"}
            </button>
          ))}
        </div>
        {mode === "phone" ? <PhoneSignIn next={next} /> : <EmailSignIn next={next} />}
      </CardContent>
    </Card>
  );
}

function PhoneSignIn({ next }: { next?: string | null }) {
  const router = useRouter();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [e164, setE164] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    const normalized = normalizeIndianMobile(phone);
    if (!normalized) return setError("Enter a valid 10-digit Indian mobile number.");
    setPending(true);
    const res = await authClient.phoneNumber.sendOtp({ phoneNumber: normalized });
    setPending(false);
    if (res.error) {
      return setError(
        res.error.status === 429
          ? (res.error.message ?? "Too many attempts. Please wait a few minutes.")
          : "Could not send the code. Please try again.",
      );
    }
    setE164(normalized);
    setStep("code");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!e164) return;
    setError(null);
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.");
    setPending(true);
    const res = await authClient.phoneNumber.verify({ phoneNumber: e164, code });
    setPending(false);
    if (res.error) {
      return setError(res.error.status === 429 ? "Too many attempts. Please wait a few minutes." : "That code is incorrect or has expired.");
    }
    router.replace(safeNextPath(next));
    router.refresh();
  }

  if (step === "phone") {
    return (
      <form onSubmit={sendCode} className="grid gap-4" noValidate>
        {error && <Alert variant="destructive">{error}</Alert>}
        <Field id="phone" label="Mobile number" hint="We'll send a 6-digit code on WhatsApp.">
          <Input
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="98765 43210"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send code on WhatsApp"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="grid gap-4" noValidate>
      {error && <Alert variant="destructive">{error}</Alert>}
      <p className="text-muted-foreground text-sm">
        Code sent on WhatsApp to <span className="text-foreground font-medium">{formatIndianMobile(e164!)}</span>.
      </p>
      <Field id="otp" label="6-digit code">
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="••••••"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          autoFocus
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : "Verify and continue"}
      </Button>
      <div className="flex justify-between text-sm">
        <button type="button" className="text-primary hover:underline" onClick={() => { setStep("phone"); setCode(""); setError(null); }}>
          Change number
        </button>
        <button type="button" className="text-primary hover:underline disabled:opacity-50" disabled={pending} onClick={() => sendCode()}>
          Resend code
        </button>
      </div>
    </form>
  );
}

function EmailSignIn({ next }: { next?: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const res = await authClient.signIn.email({ email: email.trim(), password });
    setPending(false);
    if (res.error) {
      if (res.error.status === 403) return setError("Please verify your email first. Check your inbox for the link.");
      if (res.error.status === 429) return setError("Too many attempts. Please wait a minute.");
      return setError("Email or password is incorrect.");
    }
    router.replace(safeNextPath(next));
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {error && <Alert variant="destructive">{error}</Alert>}
      <Field id="email" label="Email">
        <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field id="password" label="Password">
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <div className="flex justify-between text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">
          Forgot password?
        </Link>
        <Link href={withNext("/sign-up", next)} className="text-primary hover:underline">
          Create account
        </Link>
      </div>
    </form>
  );
}
