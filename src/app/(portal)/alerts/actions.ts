"use server";

import { z } from "zod";
import { id, staffAction, text, write, type ActionState } from "@/lib/action";

const statusForm = z.object({
  alert_id: id("an alert"), status: z.enum(["open", "acknowledged", "resolved"], "Choose open, acknowledged or resolved."), note: z.string().optional(),
});
const done = { open: "Reopened.", acknowledged: "Acknowledged.", resolved: "Resolved." };

export async function setStatus(form: FormData): Promise<ActionState> {
  // The database checks which changes are allowed, and that resolving has a note.
  return staffAction(statusForm, form, async ({ alert_id, status, note }, db) => {
    await write(db.rpc("set_alert_status", { p_alert_id: alert_id, p_status: status, p_note: note ?? null }));
    return done[status];
  });
}

export async function addNote(form: FormData): Promise<ActionState> {
  return staffAction(z.object({ alert_id: id("an alert"), body: text("a note") }), form, async (note, db) => {
    await write(db.from("alert_notes").insert(note));
    return "Note added.";
  });
}
