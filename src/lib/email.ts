import "server-only";
import { getEnv } from "@/env";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
}

type EmailSender = (message: EmailMessage) => Promise<void>;

let customEmailSender: EmailSender | null = null;

export function setEmailSenderForTesting(sender: EmailSender | null): void {
  customEmailSender = sender;
}

/**
 * Provider-agnostic transactional email delivery using native fetch against
 * Resend's HTTPS API (no extra SDK dependency). Never logs tokens or reset URLs.
 */
export async function sendTransactionalEmail(
  message: EmailMessage,
): Promise<void> {
  if (customEmailSender) {
    await customEmailSender(message);
    return;
  }

  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    if (env.NODE_ENV !== "production") {
      console.info(
        `[email:unconfigured] Suppressed "${message.subject}" (configure RESEND_API_KEY and EMAIL_FROM to send)`,
      );
    }
    return;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      ...(message.headers ? { headers: message.headers } : {}),
    }),
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    throw new Error(`Transactional email delivery failed (${response.status})`);
  }
}
