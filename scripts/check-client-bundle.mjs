/**
 * Fails if a server secret, or a server-only marker, appears in the browser
 * bundle (manifest §13.2 #12). Run after `pnpm build`: pnpm check:bundle
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const root = ".next/static";
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|css|json|map)$/.test(name)) files.push(p);
  }
})(root);

// Values of every non-public variable that looks secret (8+ chars), plus fixed markers.
// (BETTER_AUTH_SECRET's *name* is not a marker: Better Auth's client library
// mentions it in a generic env accessor. Its value is still checked.)
const SECRET_NAMES = /SECRET|TOKEN|KEY|PASSWORD|DATABASE_URL|DSN/;
const needles = Object.entries(process.env)
  .filter(([k, v]) => SECRET_NAMES.test(k) && !k.startsWith("NEXT_PUBLIC_") && v && v.length >= 8)
  .map(([k, v]) => ({ label: `value of ${k}`, text: v }));
needles.push(
  { label: "postgres connection string", text: "postgres://" },
  { label: "RESEND_API_KEY name", text: "RESEND_API_KEY" },
  { label: "WHATSAPP_ACCESS_TOKEN name", text: "WHATSAPP_ACCESS_TOKEN" },
);

const hits = [];
for (const f of files) {
  const body = readFileSync(f, "utf8");
  for (const n of needles) if (body.includes(n.text)) hits.push(`${f}: ${n.label}`);
}
if (files.length === 0) {
  console.error("No client bundle found. Run `pnpm build` first.");
  process.exit(1);
}
if (hits.length) {
  console.error(`Secrets found in the client bundle:\n${hits.join("\n")}`);
  process.exit(1);
}
console.log(`Client bundle clean: ${files.length} files checked against ${needles.length} secrets and markers.`);
