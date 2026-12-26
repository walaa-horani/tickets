"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

const DEBOUNCE_MS = 150;

/** Keeps the query in the URL, so results render on the server and can be shared. */
export function SearchBar() {
  const router = useRouter();
  const query = useSearchParams().get("q") ?? "";
  const [searching, startSearch] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (value: string) => {
    clearTimeout(timer.current);
    const q = value.trim();
    timer.current = setTimeout(() => {
      startSearch(() => router.replace(q ? `/?q=${encodeURIComponent(q)}` : "/", { scroll: false }));
    }, DEBOUNCE_MS);
  };

  return (
    <div role="search" className="relative">
      <input
        type="search"
        defaultValue={query}
        onChange={(event) => search(event.target.value)}
        placeholder="Search by title or category"
        aria-label="Search events"
        autoComplete="off"
        maxLength={100}
        className="h-14 w-full rounded-lg border-2 border-ink bg-panel px-4 text-lg placeholder:text-muted"
      />
      <span role="status" className="absolute top-full right-0 pt-1.5 text-sm text-muted">
        {searching && "Searching"}
      </span>
    </div>
  );
}
