import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import type { Prompt } from "./report";

/** The key is read from ANTHROPIC_API_KEY on the server. */
export const aiConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

/** One request with a fixed answer format, and no tools. Throws when there is no usable answer. */
export async function askModel<S extends z.ZodType>(prompt: Prompt, schema: S, effort: "low" | "medium", signal: AbortSignal) {
  if (!aiConfigured()) throw new Error("ANTHROPIC_API_KEY is not set");
  const client = new Anthropic({ maxRetries: 1 });
  const response = await client.messages.parse({
    model: process.env.AI_MODEL || "claude-opus-5-6",
    max_tokens: 16_000,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.content }],
    output_config: { effort, format: zodOutputFormat(schema) },
  }, { signal });
  if (response.stop_reason !== "end_turn" || !response.parsed_output) throw new Error(`No usable answer: ${response.stop_reason}`);
  return { output: response.parsed_output as z.output<S>, model: response.model };
}
