"use client";

import { useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Builds a wa.me link: opens WhatsApp on the user's own phone with the message pre-filled (no API, no cost). */
export function whatsappShareUrl(text: string, phoneE164?: string | null) {
  const to = phoneE164 ? phoneE164.replace(/\D/g, "") : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export function InviteLinkPanel({
  url,
  message,
  phoneE164,
  emailed,
}: {
  url: string;
  message: string;
  phoneE164?: string | null;
  emailed?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bg-accent/40 grid gap-3 rounded-lg border p-3 text-sm">
      <p className="font-medium">Invitation link ready</p>
      {emailed && <p className="text-muted-foreground">We also emailed this link.</p>}
      <p className="text-muted-foreground">
        Share it now — for security it can&apos;t be shown again. It works once, for 7 days, and only for the person invited.
      </p>
      <input readOnly value={url} aria-label="Invitation link" className="bg-card w-full rounded-md border px-2 py-1.5 font-mono text-xs" onFocus={(e) => e.target.select()} />
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <a href={whatsappShareUrl(message, phoneE164)} target="_blank" rel="noopener noreferrer">
            <MessageCircle aria-hidden /> Share on WhatsApp
          </a>
        </Button>
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </div>
  );
}
