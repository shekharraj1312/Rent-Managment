"use client";

// Last resort when the root layout itself fails. Plain HTML: the app's styles may not have loaded.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "3rem 1rem", textAlign: "center" }}>
        <h1 style={{ fontSize: "1.25rem" }}>RentEase is having trouble</h1>
        <p>Please try again in a moment{error.digest ? ` (code ${error.digest})` : ""}.</p>
        <button type="button" onClick={reset} style={{ padding: "0.5rem 1rem" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
