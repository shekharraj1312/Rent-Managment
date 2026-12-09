import Link from "next/link";
import { cn } from "@/lib/utils";

/** Server-rendered tab links (a filter in the URL). */
export function ViewTabs({ label, tabs, current }: { label: string; tabs: { value: string; label: string; href: string }[]; current: string }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <Link
          key={t.value}
          href={t.href}
          role="tab"
          aria-selected={current === t.value}
          className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap", current === t.value ? "border-primary text-foreground" : "text-muted-foreground border-transparent")}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
