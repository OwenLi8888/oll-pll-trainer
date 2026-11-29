"use client";

import { ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Picks any number of case groups. None picked means all of them. */
export function GroupMenu({
  groups,
  value,
  onChange,
}: {
  groups: string[];
  value: string[];
  onChange: (groups: string[]) => void;
}) {
  const picked = value.filter((g) => groups.includes(g));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          {picked.length === 0
            ? "All groups"
            : picked.length === 1
              ? picked[0]
              : `${picked.length} groups`}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 w-64 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange([])}>All groups</DropdownMenuItem>
        <DropdownMenuSeparator />
        {groups.map((g) => (
          <DropdownMenuCheckboxItem
            key={g}
            checked={picked.includes(g)}
            onSelect={(e) => e.preventDefault()} // stays open, to pick several
            onCheckedChange={(on) =>
              onChange(on ? [...picked, g] : picked.filter((x) => x !== g))
            }
          >
            {g}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
