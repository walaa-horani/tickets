import type { ScannedTicket, ScanResult } from "@/app/actions/scan";

const VIEWS = {
  admitted: { title: "Welcome", tone: "bg-ok-soft text-ok" },
  used: { title: "Already used", tone: "bg-wait-soft text-wait" },
  void: { title: "No longer valid", tone: "bg-bad-soft text-bad", detail: "This ticket was cancelled. Do not admit." },
  invalid: { title: "Not valid", tone: "bg-bad-soft text-bad", detail: "This is not a ticket for your events. Do not admit." },
  limited: { title: "Too many scans", tone: "bg-wait-soft text-wait", detail: "This ticket was not checked. Wait a minute, then try again." },
};

/** The answer for the person at the door, readable from arm's length. */
export function ScanResultPanel({ result }: { result: ScanResult }) {
  const view = VIEWS[result.outcome];
  return (
    <div className={`rounded-xl p-6 sm:p-8 ${view.tone}`}>
      <h2 className="text-5xl font-extrabold sm:text-6xl">{view.title}</h2>
      {"detail" in view && <p className="mt-3 text-lg">{view.detail}</p>}
      {result.outcome === "used" && (
        <p className="mt-3 text-lg font-semibold tabular-nums">First checked in on {result.checkedInAt}</p>
      )}
      {"ticket" in result && <TicketDetails ticket={result.ticket} />}
    </div>
  );
}

function TicketDetails({ ticket }: { ticket: ScannedTicket }) {
  return (
    <div className="mt-6 border-t border-current/25 pt-5 text-lg text-ink">
      <p className="text-2xl font-bold break-words">{ticket.eventTitle}</p>
      <p className="mt-1">{ticket.startsAt}</p>
      <p className="mt-3 font-semibold">{ticket.ticketTypeName}</p>
      {ticket.seat && <p>{ticket.seat}</p>}
    </div>
  );
}
