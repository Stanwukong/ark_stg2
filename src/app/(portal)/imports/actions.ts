"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { ActionError, id, staffAction, text, write, type ActionState } from "@/lib/action";
import { prepareImport } from "@/lib/ingest";
import { FileError } from "@/lib/ingest/types";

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
