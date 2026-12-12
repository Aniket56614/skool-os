import "server-only";

import type { UserRole } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth/session";
import { roleCan, type Permission } from "@/lib/rbac";
import type { AssistantPrompt } from "@/components/assistant/assistant-parts";
import { isAssistantConfigured } from "./assistant";
import { toolsForSession } from "./tools";
import { isPlatformSession, platformToolsForSession } from "./tools-platform";

const SUGGESTIONS: Partial<Record<UserRole, AssistantPrompt[]>> = {
  TEACHER: [
    { group: "Summary", text: "Give me today's summary." },
    { group: "Attendance", text: "Show me students with attendance below 75%." },
    { group: "Exams", text: "Which students scored below 40% in mathematics?" },
    { group: "Tasks", text: "Show my pending tasks." },
    { group: "Homework", text: "Which homework has the lowest submission rate?" },
    { group: "Timetable", text: "What are my classes today?" },
    { group: "Exams", text: "How did my classes do in the last exam?" },
    { group: "Cover", text: "Am I covering any periods today?" },
    { group: "Lesson plans", text: "Which of my classes still need a lesson plan this week?" },
    { group: "PTM", text: "Who in my class hasn't booked the PTM?" },
  ],
  PARENT: [
    { group: "Homework", text: "What homework does my child have?" },
    { group: "Exams", text: "When is the next exam?" },
    { group: "Fees", text: "How much fee is pending?" },
    { group: "Attendance", text: "How is my child's attendance this month?" },
    { group: "Exams", text: "Show my child's latest results." },
    { group: "PTM", text: "When is my parent–teacher meeting?" },
    { group: "Calendar", text: "What's happening at school in the next two weeks?" },
    { group: "Requests", text: "Is my certificate request approved?" },
  ],
  STUDENT: [
    { group: "Homework", text: "What homework do I have?" },
    { group: "Exams", text: "When is my next exam?" },
    { group: "Fees", text: "How much fee is pending?" },
    { group: "Timetable", text: "What is my timetable tomorrow?" },
  ],
  ACCOUNTANT: [
    { group: "Fees", text: "Show pending fees." },
    { group: "Fees", text: "How much fee is outstanding?" },
    { group: "Fees", text: "How much fee was collected this month?" },
  ],
  HR_ADMIN: [
    { group: "Staff", text: "Which teachers are on leave today?" },
    { group: "Tasks", text: "Which tasks are overdue?" },
  ],
};

const ADMIN_SUGGESTIONS: AssistantPrompt[] = [
  { group: "Attendance", text: "Show students with low attendance." },
  { group: "Attendance", text: "Which classes have the highest absenteeism?" },
  { group: "Fees", text: "Show pending fees." },
  { group: "Summary", text: "Give me today's summary." },
  { group: "Staff", text: "Which teachers are on leave today?" },
  { group: "Academics", text: "Which subjects are performing poorly?" },
  { group: "Students", text: "How many students are in each class?" },
  { group: "Academics", text: "Which classes are behind on the syllabus?" },
  { group: "Approvals", text: "What's waiting for my approval?" },
  { group: "Cover", text: "Which periods have no cover today?" },
  { group: "Conduct", text: "Which students have repeated behaviour concerns this month?" },
  { group: "Lesson plans", text: "Which teachers haven't submitted lesson plans this week?" },
  { group: "PTM", text: "How many families booked the next PTM, class by class?" },
  { group: "Observations", text: "Which teachers are due for a classroom observation?" },
  { group: "Calendar", text: "What's on the school calendar this week?" },
];

/** The one-tap "brief me" question for each role; must be answerable by that role's tools. */
const BRIEF: Partial<Record<UserRole, AssistantPrompt>> = {
  PARENT: { group: "Briefing", text: "Give me a quick update on my child: today's attendance, homework due and any pending fees." },
  STUDENT: { group: "Briefing", text: "What homework and exams do I have coming up?" },
  ACCOUNTANT: { group: "Briefing", text: "How much fee was collected this month, and how much is still outstanding?" },
  HR_ADMIN: { group: "Briefing", text: "Which staff are on leave today, and which tasks are overdue?" },
};
const DEFAULT_BRIEF: AssistantPrompt = { group: "Briefing", text: "Give me today's summary." };

export function assistantSuggestionsFor(role: UserRole): AssistantPrompt[] {
  return SUGGESTIONS[role] ?? ADMIN_SUGGESTIONS;
}

export type AssistantSetup = {
  brief: AssistantPrompt;
  suggestions: AssistantPrompt[];
  /** Set when the assistant can't answer for this user; the UI shows it instead of prompts. */
  disabledReason?: string;
};

/** Platform prompts, each shown only to Super Admins whose platform role can answer it. */
const PLATFORM_SUGGESTIONS: (AssistantPrompt & { needs: Permission })[] = [
  { group: "Schools", text: "Which schools need attention right now?", needs: "platform.manageSchools" },
  { group: "Plans", text: "Which plans end in the next 30 days?", needs: "platform.manageSchools" },
  { group: "Schools", text: "Which schools are stuck in setup?", needs: "platform.manageSchools" },
  { group: "Billing", text: "What is our monthly recurring revenue by plan?", needs: "platform.billing" },
  { group: "Billing", text: "Which invoices are overdue?", needs: "platform.billing" },
  { group: "Support", text: "Which support tickets need a reply?", needs: "platform.support" },
  { group: "Health", text: "Did any scheduled job or email fail this week?", needs: "platform.manageSchools" },
  { group: "Schools", text: "How many schools joined in the last 30 days?", needs: "platform.manageSchools" },
];
const PLATFORM_BRIEF: AssistantPrompt = { group: "Briefing", text: "Give me today's platform summary." };

function platformSetupFor(session: SessionPayload): AssistantSetup | null {
  if (!roleCan(session, "platform.ai")) return null;
  const disabledReason = !isAssistantConfigured()
    ? "The AI assistant isn't set up yet. Add a GEMINI_API_KEY to the server environment."
    : platformToolsForSession(session).length === 0
      ? "The assistant has no platform data available for your role yet."
      : undefined;
  const suggestions = PLATFORM_SUGGESTIONS.filter((s) => roleCan(session, s.needs)).map(({ group, text }) => ({ group, text }));
  return { brief: PLATFORM_BRIEF, suggestions, disabledReason };
}

/** Everything the chat UI needs for this user, or null when the role can't use the assistant at all. */
export function assistantSetupFor(session: SessionPayload): AssistantSetup | null {
  if (isPlatformSession(session)) return platformSetupFor(session);
  if (!session.schoolId || !roleCan(session, "ai.use")) return null;

  const disabledReason = !isAssistantConfigured()
    ? "The AI assistant isn't set up yet. Ask your administrator to add a Gemini API key."
    : toolsForSession(session).length === 0
      ? "The assistant has no data available for your role yet."
      : undefined;

  const suggestions = assistantSuggestionsFor(session.role);
  const brief = BRIEF[session.role] ?? DEFAULT_BRIEF;
  return { brief, suggestions: suggestions.filter((s) => s.text !== brief.text), disabledReason };
}
