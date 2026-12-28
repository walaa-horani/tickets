"use client";

import { setUpPayments } from "@/app/actions/payments";
import { Labelled, Submit } from "./form-fields";
import { useFormAction } from "./use-form-action";

const COUNTRIES = "AT AU BE BG CA CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IT LT LU LV MT NL NO NZ PL PT RO SE SI SK US".split(" ");
const names = new Intl.DisplayNames("en-GB", { type: "region" });

/** Asks for the country only once: Stripe does not let an account change it. */
export function PaymentsForm({ linked }: { linked: boolean }) {
  const { state, pending, onSubmit } = useFormAction(setUpPayments);
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {!linked && (
        <Labelled label="Country of your business">
          {(id) => (
            <select id={id} name="country" required defaultValue="" className="field">
              <option value="" disabled>
                Choose a country
              </option>
              {COUNTRIES.map((code) => (
                <option key={code} value={code}>
                  {names.of(code)}
                </option>
              ))}
            </select>
          )}
        </Labelled>
      )}
      <Submit state={state} pending={pending} label={linked ? "Continue on Stripe" : "Set up with Stripe"} pendingLabel="Opening Stripe" />
    </form>
  );
}
