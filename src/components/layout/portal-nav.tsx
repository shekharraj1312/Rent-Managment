"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, IndianRupee, UserRound, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { href: "/portal", label: "Home", icon: Home, exact: true },
  { href: "/portal/payments", label: "Payments", icon: IndianRupee },
  { href: "/portal/maintenance", label: "Repairs", icon: Wrench },
  { href: "/portal/profile", label: "Profile", icon: UserRound },
] as const;

export function PortalNav() {
  return (
    <Suspense fallback={<Links pathname={null} />}>
      <Active />
    </Suspense>
  );
}

function Active() {
  return <Links pathname={usePathname()} />;
}

function Links({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Portal" className="grid grid-cols-4">
      {items.map((it) => {
        const Icon = it.icon;
        const active =
          pathname !== null && ("exact" in it ? pathname === it.href || pathname.startsWith("/portal/invoices") || pathname.startsWith("/portal/notifications") : pathname.startsWith(it.href));
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={cn("flex flex-col items-center gap-0.5 px-1 py-2 text-xs font-medium", active ? "text-primary" : "text-muted-foreground hover:text-foreground")}
          >
            <Icon className="size-5" aria-hidden />
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
