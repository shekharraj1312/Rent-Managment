"use client";

import { useState } from "react";
import Link from "next/link";
import { safeNextPath, withNext } from "@/lib/safe-next";
import { useNextParam } from "@/lib/use-next-param";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/forms/field";

export function SignUpForm() {
  const next = useNextParam();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError("Enter your full name.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    setPending(true);
    const res = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
      callbackURL: safeNextPath(next),
    });
    setPending(false);
    if (res.error) {
      return setError(res.error.status === 429 ? "Too many attempts. Please wait a few minutes." : "Could not create the account. Check your details and try again.");
    }
    setDone(true);
  }

  if (done) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-xl">Check your email</CardTitle>
          <CardDescription>
            We sent a verification link to <strong>{email}</strong>. Open it to finish creating your account.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1" className="text-xl">Create account with email</CardTitle>
        <CardDescription>
          Prefer your mobile number?{" "}
          <Link href={withNext("/sign-in", next)} className="text-primary hover:underline">
            Sign in with WhatsApp code
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          {error && <Alert variant="destructive">{error}</Alert>}
          <Field id="name" label="Full name">
            <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field id="email" label="Email">
            <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field id="password" label="Password" hint="At least 8 characters.">
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create account"}
          </Button>
          <p className="text-sm">
            Already have an account?{" "}
            <Link href={withNext("/sign-in", next)} className="text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
