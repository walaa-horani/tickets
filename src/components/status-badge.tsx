const TONES = {
  ok: "bg-ok-soft text-ok",
  wait: "bg-wait-soft text-wait",
  bad: "bg-bad-soft text-bad",
  none: "bg-canvas text-muted",
};

const STATUS_TONE = {
  PENDING: "wait",
  CONFIRMED: "ok",
  FAILED: "bad",
  DRAFT: "none",
  PUBLISHED: "ok",
  CANCELLED: "bad",
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_TONE }) {
  return (
    <span className={`inline-block rounded px-2 py-1 font-mono text-xs font-semibold ${TONES[STATUS_TONE[status]]}`}>
      {status}
    </span>
  );
}
