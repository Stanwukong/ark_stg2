"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { ActionError, staffAction, text, write, type ActionState } from "@/lib/action";
import { aiConfigured, askModel } from "@/lib/ai/client";
import { questionPrompt, questionSchema, toFilters } from "@/lib/ai/question";
import { day } from "@/lib/format";
import { listCompanies, listPostings } from "@/lib/records";
import { filterQuery } from "@/lib/register";

export async function askQuestion(form: FormData): Promise<ActionState> {
  let query = "";
  const result = await staffAction(z.object({ question: text("a question").max(300, "Keep the question under 300 characters.") }), form, async ({ question }, db) => {
    if (!aiConfigured()) throw new ActionError("AI is not set up here. Use the filters below.");
    const [companies, latest] = await Promise.all([listCompanies(), listPostings({ q: "", page: 1 }, 1)]);
    if (latest.rows.length === 0) throw new ActionError("There are no transactions to search yet.");
    await write(db.rpc("start_ai_request", { p_kind: "question" }));
    let answer;
    try {
      const prompt = questionPrompt(question, day(new Date().toISOString().slice(0, 10)), day(latest.rows[0].day));
      answer = await askModel(prompt, questionSchema(companies.map((company) => company.name)), "low", AbortSignal.timeout(45_000));
    } catch (error) {
      console.error("AI question", error);
      throw new ActionError("The AI service is not available right now. Use the filters below.");
    }
    const filters = toFilters(answer.output, companies);
    if (!filters) throw new ActionError("That could not be turned into transaction filters. Ask about payments by company, category, name, date or amount.");
    query = `${filterQuery(filters)}&${new URLSearchParams({ asked: question })}`;
    return "Found.";
  }, ["admin", "officer", "viewer"]);
  if (result.ok) redirect(`/transactions?${query}`);
  return result;
}
