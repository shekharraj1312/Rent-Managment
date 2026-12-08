import "server-only";
import { env, isDevelopmentLike } from "@/server/env";
import { maskMobile } from "@/lib/phone";
import { logger } from "@/server/logger";

export interface OtpSender {
  readonly name: string;
  send(input: { phoneNumber: string; code: string }): Promise<void>;
}

/** Development only: prints the code to the server log. Blocked in production by env validation. */
export const consoleOtpSender: OtpSender = {
  name: "console",
  async send({ phoneNumber, code }) {
    if (!isDevelopmentLike()) throw new Error("console OTP sender is disabled outside development");
    // The code is printed deliberately so developers can log in locally.
    console.info(`\n[dev-otp] WhatsApp OTP for ${phoneNumber}: ${code}\n`);
  },
};

/**
 * WhatsApp Business Cloud API sender using an approved AUTHENTICATION template
 * with a "copy code" button. NOT YET TESTED against a live account: verify the
 * payload against Meta's current docs when the business account is ready.
 */
export function createWhatsAppOtpSender(cfg: {
  accessToken: string;
  phoneNumberId: string;
  templateName: string;
  language: string;
  graphVersion?: string;
}): OtpSender {
  const version = cfg.graphVersion ?? "v21.0";
  return {
    name: "whatsapp",
    async send({ phoneNumber, code }) {
      const res = await fetch(`https://graph.facebook.com/${version}/${cfg.phoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: phoneNumber.replace(/^\+/, ""),
          type: "template",
          template: {
            name: cfg.templateName,
            language: { code: cfg.language },
            components: [
              { type: "body", parameters: [{ type: "text", text: code }] },
              { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
            ],
          },
        }),
      });
      if (!res.ok) {
        // Never log the code or the token.
        logger.error("whatsapp_otp_send_failed", { status: res.status, to: maskMobile(phoneNumber) });
        throw new Error("Could not send the verification code. Please try again.");
      }
    },
  };
}

export function getOtpSender(): OtpSender {
  const e = env();
  if (e.OTP_PROVIDER === "whatsapp") {
    return createWhatsAppOtpSender({
      accessToken: e.WHATSAPP_ACCESS_TOKEN!,
      phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID!,
      templateName: e.WHATSAPP_OTP_TEMPLATE_NAME!,
      language: e.WHATSAPP_OTP_TEMPLATE_LANGUAGE,
    });
  }
  return consoleOtpSender;
}
