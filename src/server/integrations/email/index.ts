import "server-only";
import { env, isDevelopmentLike } from "@/server/env";
import { logger } from "@/server/logger";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/** Development only: prints the email to the server log. */
export const consoleEmailProvider: EmailProvider = {
  name: "console",
  async send(m) {
    if (!isDevelopmentLike()) throw new Error("console email provider is disabled outside development");
    console.info(`\n[dev-email] To: ${m.to}\nSubject: ${m.subject}\n\n${m.text}\n`);
  },
};

export function createResendProvider(apiKey: string, from: string): EmailProvider {
  return {
    name: "resend",
    async send(m) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      });
      if (!res.ok) {
        logger.error("email_send_failed", { provider: "resend", status: res.status });
        throw new Error("Email could not be sent");
      }
    },
  };
}

export function getEmailProvider(): EmailProvider {
  const e = env();
  return e.EMAIL_PROVIDER === "resend" ? createResendProvider(e.RESEND_API_KEY!, e.EMAIL_FROM) : consoleEmailProvider;
}
