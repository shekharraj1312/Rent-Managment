import Link from "next/link";
import { SignOutButton } from "@/features/auth/sign-out-buttons";

/**
 * Platform admin shell. Each page checks requirePagePlatformAdmin() itself
 * (a plain 404 for everyone else); the layout is not the security boundary.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="bg-card border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3">
          <Link href="/admin" className="text-primary font-semibold">
            RentEase
          </Link>
          <span className="text-muted-foreground text-sm">Platform admin</span>
          <div className="ml-auto">
            <SignOutButton />
          </div>
        </div>
        <nav aria-label="Admin" className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-2 pb-2 text-sm">
          {[
            ["/admin", "Overview"],
            ["/admin/organizations", "Organizations"],
            ["/admin/users", "Users"],
          ].map(([href, label]) => (
            <Link key={href} href={href!} className="hover:bg-accent rounded-md px-3 py-1.5 whitespace-nowrap">
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
