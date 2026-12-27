"use server";

import { staffAction, write, type ActionState } from "@/lib/action";
import { limitsForm } from "@/lib/limits";

export async function saveLimits(form: FormData): Promise<ActionState> {
  return staffAction(limitsForm, form, async ({ company_id, ...limits }, db) => {
    // A database trigger recalculates the company's alerts in the same transaction.
    await write(db.from("companies").update(limits).eq("id", company_id).select("id"), "That company was not found.");
    return "Saved. Alerts have been recalculated.";
  }, ["admin"]);
}
