"use server";

import { z } from "zod";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { isAssistantConfigured, runAssistant } from "@/lib/ai/assistant";
import { checkRateLimit, DAILY_QUESTION_LIMIT } from "@/lib/ai/rate-limit";
import { isPlatformSession } from "@/lib/ai/tools-platform";

const inputSchema = z.object({
  question: z.string().trim().min(1, "Type a question first.").max(1000, "Please keep your question under 1000 characters."),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) }))
    .max(20),
});

export type AskResult = { answer?: string; error?: string };

export async function askAssistant(input: z.input<typeof inputSchema>): Promise<AskResult> {
  // Super Admins at platform level use the platform assistant (platform data only); everyone else the school one.
  const session = await assertPermission(isPlatformSession(await assertAuthenticated()) ? "platform.ai" : "ai.use");
  if (!session.schoolId && !isPlatformSession(session)) return { error: "No school context." };
  if (!isAssistantConfigured()) return { error: "The AI assistant isn't set up yet. Ask your administrator to add a Gemini API key." };

  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const limit = await checkRateLimit(session);
  if (!limit.ok) {
    if (limit.daily) {
      const hours = Math.ceil(limit.retryAfterSeconds / 3600);
      return { error: `You've used today's ${DAILY_QUESTION_LIMIT} assistant questions. Try again in about ${hours} hour(s).` };
    }
    return { error: `You're asking too quickly. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).` };
  }

  try {
    // Only plain user/assistant text is accepted from the browser; tool calls and results are rebuilt server-side each time.
    const answer = await runAssistant(session, parsed.data.history, parsed.data.question);
    return { answer };
  } catch (err) {
    console.error("[assistant] request failed", err);
    return { error: "The assistant is unavailable right now. Please try again in a moment." };
  }
}
