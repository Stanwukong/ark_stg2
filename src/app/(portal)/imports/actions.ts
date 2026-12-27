"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { ActionError, id, staffAction, text, write, type ActionState } from "@/lib/action";
import { requireRole, staff } from "@/lib/auth";
import { demoPassword } from "@/lib/demo";
import { prepareImport } from "@/lib/ingest";
import { FileError } from "@/lib/ingest/types";
import { createAdminClient } from "@/lib/supabase/admin";

const upload = z.object({
  file: z.instanceof(File, { error: "Choose a file." })
    .refine((file) => file.size > 0, "Choose a file that is not empty.")
    .refine((file) => file.size <= 3_500_000, "The file is larger than 3.5 MB. Split it and import each part."),
});

export async function importFile(form: FormData): Promise<ActionState> {
  let batch = "";
  const result = await staffAction(upload, form, async ({ file }, db) => {
    let input;
    try {
      input = await prepareImport(file.name, new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      if (error instanceof FileError) throw new ActionError(error.message);
      throw error;
    }
    batch = await write<string>(db.rpc("import_emails", input));
    return "Imported.";
  });
  if (result.ok) redirect(`/imports/${batch}`);
  return result;
}

export async function closeReview(form: FormData): Promise<ActionState> {
  return staffAction(z.object({ email_id: id("an email"), note: text("a note") }), form, async ({ email_id, note }, db) => {
    await write(db.rpc("close_review", { p_email_id: email_id, p_note: note }));
    return "Closed.";
  });
}

/** Clears all imported data. The page must be in demo mode, and the database must be marked as a demo. */
export async function resetDemo(form: FormData): Promise<ActionState> {
  const profile = await requireRole(...staff);
  return staffAction(z.object({ confirm: z.literal("yes", { error: "Tick the box to confirm." }) }), form, async () => {
    if (!demoPassword()) throw new ActionError("Demo mode is off, so nothing was reset.");
    await write(createAdminClient().rpc("reset_demo", { p_actor: profile.id }));
    return "Reset. You can import the sample files again.";
  });
}
