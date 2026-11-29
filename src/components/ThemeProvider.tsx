"use client";

import { ThemeProvider as NextThemes } from "next-themes";

/** Follows the system until a theme is picked. The choice is kept in this browser. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemes>
  );
}
