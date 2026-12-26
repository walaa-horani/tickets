"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withTenant } from "@/db";
import { events, ticketTypes } from "@/db/schema";
import { formatMoney, parsePrice } from "@/lib/format";
import { eventChanged } from "@/server/event-sync";
import { log } from "@/server/log";
import { requireOrganizer } from "@/server/tenant";

export type FormState = { ok?: string; error?: string; fields?: Partial<Record<string, string[]>> };

const PRICE_ERROR = "Enter a price above zero, like 45.00.";

/** The change is committed, but Redis did not take it. Saving again repeats the Redis update. */
const STALE_WARNING = "Saved, but buyers may see the old details for up to an hour. Save again to retry.";

const dateTime = z.iso
  .datetime({ local: true, precision: -1, error: "Enter a date and time." })
  .transform((value) => new Date(`${value}Z`));

const eventFields = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(200, "Use 200 characters or fewer."),
  category: z.string().trim().min(1, "Enter a category.").max(50, "Use 50 characters or fewer."),
  status: z.enum(["DRAFT", "PUBLISHED", "CANCELLED"]),
  startsAt: dateTime,
  endsAt: dateTime,
});
const endsAfterStart = {
  check: (value: { startsAt: Date; endsAt: Date }) => value.endsAt > value.startsAt,
  params: { path: ["endsAt"], error: "The end must be after the start." },
};

const ticketTypeFields = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(100, "Use 100 characters or fewer."),
  // parsePrice then checks it against the currency.
  price: z.string().trim().regex(/^\d{1,7}([.,]\d{1,2})?$/, PRICE_ERROR),
  currency: z.enum(["EUR", "USD", "GBP"]),
  capacity: z.coerce.number("Enter a whole number.").int("Enter a whole number.").min(1, "At least 1.").max(1_000_000, "At most 1,000,000."),
});

const invalid = (error: z.ZodError): FormState => ({
  error: "Check the highlighted fields.",
  fields: z.flattenError(error).fieldErrors,
});

export async function createEvent(_: FormState, form: FormData): Promise<FormState> {
  const tenantId = await requireOrganizer();
  const parsed = z
    .object({ ...eventFields.shape, ...ticketTypeFields.shape })
    .refine(endsAfterStart.check, endsAfterStart.params)
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error);
  const { title, category, status, startsAt, endsAt, name, price, currency, capacity } = parsed.data;
  const priceMinor = parsePrice(price, currency);
  if (!priceMinor) return { error: "Check the highlighted fields.", fields: { price: [PRICE_ERROR] } };

  const eventId = await withTenant(tenantId, async (tx) => {
    const [event] = await tx
      .insert(events)
      .values({ tenantId, title, category, status, startsAt, endsAt })
      .returning({ id: events.id });
    if (!event) throw new Error("event was not created");
    await tx
      .insert(ticketTypes)
      .values({ tenantId, eventId: event.id, name, admission: "GENERAL", priceMinor, currency, capacity });
    return event.id;
  });
  await eventChanged(tenantId, eventId);
  redirect("/dashboard");
}

export async function updateEvent(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  const tenantId = await requireOrganizer();
  const parsed = eventFields
    .refine(endsAfterStart.check, endsAfterStart.params)
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error);
  if (!z.uuid().safeParse(eventId).success) return { error: "Event not found." };

  const updated = await withTenant(tenantId, (tx) =>
    tx
      .update(events)
      .set(parsed.data)
      .where(and(eq(events.tenantId, tenantId), eq(events.id, eventId)))
      .returning({ id: events.id }),
  );
  if (updated.length === 0) return { error: "Event not found." };
  const synced = await eventChanged(tenantId, eventId);
  refresh();
  return synced ? { ok: "Saved" } : { error: STALE_WARNING };
}

export async function addTicketType(eventId: string, _: FormState, form: FormData): Promise<FormState> {
  const tenantId = await requireOrganizer();
  const parsed = ticketTypeFields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error);
  const { name, price, currency, capacity } = parsed.data;
  const priceMinor = parsePrice(price, currency);
  if (!priceMinor) return { error: "Check the highlighted fields.", fields: { price: [PRICE_ERROR] } };
  if (!z.uuid().safeParse(eventId).success) return { error: "Event not found." };

  const added = await withTenant(tenantId, async (tx) => {
    const [event] = await tx
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.tenantId, tenantId), eq(events.id, eventId)));
    if (!event) return false;
    await tx.insert(ticketTypes).values({ tenantId, eventId, name, admission: "GENERAL", priceMinor, currency, capacity });
    return true;
  });
  if (!added) return { error: "Event not found." };
  const synced = await eventChanged(tenantId, eventId);
  refresh();
  // Not an error: saving this form again would add a second ticket type.
  return { ok: synced ? `${name} added` : `${name} added. Buyers may not see it for up to an hour.` };
}

/** Commits the price, then invalidates the cached event and updates the search index before responding. */
export async function updatePrice(eventId: string, ticketTypeId: string, _: FormState, form: FormData): Promise<FormState> {
  const tenantId = await requireOrganizer();
  const ids = z.tuple([z.uuid(), z.uuid()]).safeParse([eventId, ticketTypeId]);
  if (!ids.success) return { error: "Ticket type not found." };
  const price = String(form.get("price") ?? "");

  const result = await withTenant(tenantId, async (tx) => {
    const row = and(
      eq(ticketTypes.tenantId, tenantId),
      eq(ticketTypes.eventId, eventId),
      eq(ticketTypes.id, ticketTypeId),
    );
    const [type] = await tx.select({ currency: ticketTypes.currency }).from(ticketTypes).where(row);
    if (!type) return { error: "Ticket type not found." };
    const priceMinor = parsePrice(price, type.currency);
    if (!priceMinor) return { error: PRICE_ERROR };
    await tx.update(ticketTypes).set({ priceMinor }).where(row);
    return { priceMinor, currency: type.currency };
  });
  if ("error" in result) return { error: result.error };

  const synced = await eventChanged(tenantId, eventId);
  refresh();
  log("info", "price updated", {
    tenant_id: tenantId,
    event_id: eventId,
    ticket_type_id: ticketTypeId,
    price_minor: result.priceMinor,
    redis_synced: synced,
  });
  if (!synced) return { error: STALE_WARNING };
  return { ok: `${formatMoney(result.priceMinor, result.currency)} saved, cache cleared` };
}
