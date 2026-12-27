import "server-only";
import { buyerCompanies, eventOwner, orderOwner, type Account, type Company } from "@/db/directory";
import { getCatalog, getPlacesLeft, PAGE_SIZE, searchEventIds, type CatalogEvent } from "./catalog";
import { getOrder, listBuyerOrders } from "./orders";
import { getMarketplace } from "./tenant";

/**
 * Pages that show several companies together. Every read below is still one company at a time, in its
 * own withTenant, so row level security stays in force. The companies are read in parallel.
 */

export interface Listing {
  event: CatalogEvent;
  organizer: string;
  placesLeft: Map<string, number>;
}

/** Events on sale from every company. Without a query soonest first, otherwise best match first. */
export async function getListings(query: string): Promise<Listing[]> {
  const companies = await Promise.all((await getMarketplace()).map((company) => getCompanyListings(company, query)));
  const listings = query
    ? takeTurns(companies)
    : companies.flat().sort((a, b) => a.event.startsAt.getTime() - b.event.startsAt.getTime());
  return listings.slice(0, PAGE_SIZE);
}

async function getCompanyListings({ tenantId, name }: Company, query: string): Promise<Listing[]> {
  const ids = await searchEventIds(tenantId, query);
  const [catalog, placesLeft] = await Promise.all([getCatalog(tenantId, ids), getPlacesLeft(tenantId, ids)]);
  return catalog.map((event) => ({ event, organizer: name, placesLeft }));
}

/** Each company's best match, then each one's second best, and so on. Scores of separate searches do not compare. */
function takeTurns<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, rank) => lists.flatMap((list) => list.slice(rank, rank + 1))).flat();
}

/**
 * The company that owns an event. The browser sends only the event ID; the owner always comes from
 * the database, so a buyer cannot choose who gets paid.
 */
export const findEventTenant = eventOwner;

/** An order and the company it belongs to, or undefined. */
export async function findOrder(orderId: string) {
  const tenantId = await orderOwner(orderId);
  const order = tenantId && (await getOrder(tenantId, orderId));
  return order ? { tenantId, order } : undefined;
}

/** What an account bought while signed in, at every company, newest first. */
export async function getPurchases(buyer: Account) {
  const companies = await buyerCompanies(buyer);
  const orders = await Promise.all(
    companies.map(async ({ tenantId, name }) =>
      (await listBuyerOrders(tenantId, buyer)).map((order) => ({ ...order, organizer: name })),
    ),
  );
  return orders.flat().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
