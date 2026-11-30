"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { useStore, type SyncStatus } from "@/lib/store";

const SYNC_TEXT: Record<SyncStatus, string> = {
  loading: "Loading",
  saved: "Saved",
  saving: "Saving",
  offline: "Offline, saved on this device",
  readonly: "Read only",
  unconfigured: "No server storage, saved on this device",
};

function NavBar({ path }: { path: string }) {
  const { canWrite, sync } = useStore();
  const links = [
    ["/algs", "Library"],
    ["/train", "Train"],
    ["/timer", "Timer"],
    ["/times", "Times"],
    ["/analysis", "Analysis"],
    ...(canWrite ? [["/settings", "Settings"]] : []),
  ];
  // Importing is reached from Settings, recording from Analysis.
  const current = path.startsWith("/import")
    ? "/settings"
    : path.startsWith("/record")
      ? "/analysis"
      : path;
  return (
    <header className="border-b bg-background">
      <nav className="flex h-12 items-center gap-4 overflow-x-auto px-4 text-sm sm:gap-6 sm:px-6">
        {links.map(([href, text]) => (
          <Link
            key={href}
            href={href}
            aria-current={current.startsWith(href) ? "page" : undefined}
            className="flex h-full items-center border-b-2 border-transparent font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
          >
            {text}
          </Link>
        ))}
        <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground" role="status">
          {SYNC_TEXT[sync]}
        </span>
        {!canWrite && sync !== "loading" && (
          <Button asChild variant="outline">
            <Link href="/login" prefetch={false}>
              Log in
            </Link>
          </Button>
        )}
        <ThemeToggle />
      </nav>
    </header>
  );
}

export function Nav() {
  const path = usePathname();
  // The login page must not start the store, which would fetch data.
  return path === "/login" ? null : <NavBar path={path} />;
}
