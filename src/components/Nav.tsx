"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout, useStore, type SyncStatus } from "@/lib/store";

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
    ...(canWrite ? [["/import", "Import"], ["/settings", "Settings"]] : []),
  ];
  return (
    <header className="border-b border-border bg-card">
      <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
        {links.map(([href, text]) => (
          <Link
            key={href}
            href={href}
            aria-current={path.startsWith(href) ? "page" : undefined}
            className="py-2 font-medium text-muted-foreground aria-[current=page]:text-foreground aria-[current=page]:underline aria-[current=page]:underline-offset-8"
          >
            {text}
          </Link>
        ))}
        <span className="ml-auto text-xs text-muted-foreground" role="status">
          {SYNC_TEXT[sync]}
        </span>
        {canWrite ? (
          <button className="btn" onClick={() => void logout()}>
            Log out
          </button>
        ) : (
          sync !== "loading" && (
            <Link className="btn" href="/login" prefetch={false}>
              Log in
            </Link>
          )
        )}
      </nav>
    </header>
  );
}

export function Nav() {
  const path = usePathname();
  // The login page must not start the store, which would fetch data.
  return path === "/login" ? null : <NavBar path={path} />;
}
