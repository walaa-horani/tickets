const STEPS = ["Tickets held", "Payment confirmed", "Tickets issued"];

/** The order's path from PENDING to CONFIRMED to tickets in hand. */
export function OrderProgress({ confirmed, ready }: { confirmed: boolean; ready: boolean }) {
  const done = ready ? 3 : confirmed ? 2 : 1;
  return (
    <ol className="mt-10 grid grid-cols-3 gap-2">
      {STEPS.map((step, index) => {
        const state = index < done ? "done" : index === done ? "current" : "next";
        return (
          <li key={step} aria-current={state === "current" ? "step" : undefined}>
            <span
              className={`block h-2 rounded-full transition-colors duration-500 ${
                { done: "bg-ok", current: "animate-pulse bg-wait", next: "bg-line" }[state]
              }`}
            />
            <span className={`mt-2 block text-sm sm:text-base ${state === "done" ? "font-semibold" : "text-muted"}`}>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}
