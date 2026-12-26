"use client";

import { useState } from "react";

/** Shows a short correlation ID and copies the full one, for finding an order in the logs. */
export function CorrelationBadge({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={id}
      aria-label={copied ? "Copied" : `Copy correlation ID ${id}`}
      className="inline-flex min-h-8 items-center rounded border border-line px-2 font-mono text-xs text-muted hover:border-field hover:text-ink"
      onClick={() => {
        navigator.clipboard.writeText(id).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          },
          () => undefined,
        );
      }}
    >
      {copied ? "Copied" : id.slice(0, 8)}
    </button>
  );
}
