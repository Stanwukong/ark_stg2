"use server";

import { z } from "zod";
import { ActionError, id, staffAction, write, type ActionState } from "@/lib/action";
import { reportSchema } from "@/lib/ai/check";
import { askModel } from "@/lib/ai/client";
import { factList } from "@/lib/ai/facts";
import { promptVersion, writeReport } from "@/lib/ai/report";
import { requireRole, staff } from "@/lib/auth";
import { getFacts, latestReport } from "@/lib/records";
import { createAdminClient } from "@/lib/supabase/admin";

export async function createReport(form: FormData): Promise<ActionState> {
  const profile = await requireRole(...staff);
  return staffAction(z.object({ company_id: id("a company") }), form, async ({ company_id }, db) => {
    const [current, latest] = await Promise.all([getFacts(company_id), latestReport(company_id)]);
    if (!current) throw new ActionError("That company was not found.");
    if (current.facts.totals.transactions === 0) throw new ActionError("There are no transactions to report on yet.");
    if (latest?.model && latest.facts_hash === current.hash) throw new ActionError("The report is already up to date.");
    await write(db.rpc("start_ai_request", { p_kind: "report" }));

    const facts = factList(current.facts);
    const signal = AbortSignal.timeout(100_000); // for both attempts together
    const written = await writeReport(current.facts.company, facts, (prompt) => askModel(prompt, reportSchema, "medium", signal));
    // Saved with the server's key, so nobody can store a report that skipped the checks.
    await write(createAdminClient().from("ai_reports").insert({
      company_id, facts, facts_hash: current.hash, report: written.report, model: written.model, prompt_version: promptVersion,
      checks: written.checks, created_by: profile.id,
    }));
    return written.model ? "Report written and checked." : "The AI report was not usable, so this summary was written by code.";
  });
}
