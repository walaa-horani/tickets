"use server";

import { redirect } from "next/navigation";
import Stripe from "stripe";
import { z } from "zod";
import { createOnboardingUrl, createStripeAccount, getStripeAccountId } from "@/server/connect";
import { log } from "@/server/log";
import { getPaymentsManager } from "@/server/tenant";
import type { FormState } from "./events";

/** Links the tenant to Stripe, or continues where it left off, and sends the user to Stripe. */
export async function setUpPayments(_: FormState, form: FormData): Promise<FormState> {
  const manager = await getPaymentsManager();
  if (!manager) return { error: "Only owners and admins can set up payments." };
  let url: string;
  try {
    let accountId = await getStripeAccountId(manager.tenantId);
    if (!accountId) {
      const country = z.string().regex(/^[A-Z]{2}$/).safeParse(form.get("country")).data;
      if (!country) return { error: "Choose a country." };
      accountId = await createStripeAccount(manager.tenantId, manager.userId, country);
    }
    url = await createOnboardingUrl(accountId);
  } catch (error) {
    log("error", "stripe onboarding failed", {
      tenant_id: manager.tenantId,
      code: error instanceof Stripe.errors.StripeError ? (error.code ?? error.type) : "unknown",
    });
    return { error: "Stripe did not answer as expected. Try again." };
  }
  log("info", "stripe onboarding opened", { tenant_id: manager.tenantId, user_id: manager.userId });
  redirect(url);
}
