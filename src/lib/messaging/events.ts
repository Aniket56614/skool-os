import type { NotificationCategory } from "@prisma/client";

/**
 * School events that can go out on WhatsApp/SMS as well as the in-app feed.
 * Each school picks which ones (SchoolMessaging.events). An event only ever
 * reaches its audience: family events go to parents and students, staff
 * events to staff — so a teacher's "marks pending" reminder never becomes a
 * WhatsApp message just because exams are switched on for parents.
 *
 * Client-safe: the settings page renders this list.
 */
export const MESSAGE_EVENTS = [
  { key: "pickup", label: "Student pickup confirmation", hint: "After staff verify the collector and record handover", audience: "family", defaultOn: false },
  { key: "absence", label: "Absence recorded", hint: "As soon as a child is marked absent", audience: "family", defaultOn: true },
  { key: "fees", label: "Fee reminders and receipts", hint: "Due and overdue reminders, online payment receipts", audience: "family", defaultOn: true },
  { key: "ptm", label: "Parent–teacher meetings", hint: "Booking open, reminders, booking confirmed", audience: "family", defaultOn: true },
  { key: "exams", label: "Exam date sheets", hint: "One message per paper when an exam is scheduled", audience: "family", defaultOn: false },
  { key: "homework", label: "Homework due tomorrow", hint: "Evening reminder for homework not handed in", audience: "family", defaultOn: false },
  { key: "events", label: "Calendar events", hint: "When you tick “Tell people now” on an event", audience: "family", defaultOn: false },
  { key: "conduct", label: "Notes shared from the conduct log", hint: "Merits and notes teachers choose to share", audience: "family", defaultOn: false },
  { key: "requests", label: "Certificate and concession decisions", hint: "When the office approves or declines a request", audience: "family", defaultOn: true },
  { key: "cover", label: "Cover periods (to teachers)", hint: "When a teacher is assigned to cover a class", audience: "staff", defaultOn: false },
  { key: "digest", label: "Principal's daily summary (to leaders)", hint: "The 5:30 pm summary, on WhatsApp too", audience: "staff", defaultOn: false },
] as const;

export type MessageEvent = (typeof MESSAGE_EVENTS)[number]["key"];

/** What each event looks like on a phone: shown as the preview on the settings page. */
export const SAMPLE_MESSAGES: Record<MessageEvent, { title: string; body: string }> = {
  pickup: { title: "Student collected", body: "Aadhya was collected by her authorised guardian. School staff verified and recorded the handover." },
  absence: { title: "Absence recorded", body: "Aadhya was marked absent today (17 Oct). If this is unexpected, please contact the class teacher." },
  fees: { title: "Payment received: ₹9,000", body: "Thank you. ₹9,000 for Aadhya has been received. Receipt RCPT-2026-000231." },
  ptm: { title: "Book your parent–teacher meeting: Mid-term PTM", body: "Thu 22 Oct, 9:00 am – 12:00 pm. Pick a time that suits you to meet the class teacher." },
  exams: { title: "Unit Test 2 scheduled", body: "Unit Test 2: Mathematics is scheduled on 22 Oct at 9:00 am." },
  homework: { title: "Homework due tomorrow", body: "Hindi: \"Hindi worksheet 3\" is due tomorrow and hasn't been handed in yet." },
  events: { title: "On the calendar: Annual Sports Day", body: "26 Oct, 8:00 am, School ground." },
  conduct: { title: "Well done, Aadhya!", body: "Star of the week for neat, complete homework." },
  requests: { title: "Bonafide Certificate approved", body: "Aadhya's certificate is ready to collect from the office." },
  cover: { title: "Cover period on 17 Oct", body: "Period 2 (8:45 am): Class 3-B Computer Science, for Amit Bhatt." },
  digest: { title: "Today at a glance", body: "94% present: 87 of 93 students marked. 1 away: Amit Bhatt (Casual Leave). ₹42,500 collected in 6 payments." },
};
export const MESSAGE_EVENT_KEYS = MESSAGE_EVENTS.map((e) => e.key) as MessageEvent[];
export const DEFAULT_MESSAGE_EVENTS = MESSAGE_EVENTS.filter((e) => e.defaultOn).map((e) => e.key) as MessageEvent[];

export function eventAudience(event: MessageEvent): "family" | "staff" {
  return MESSAGE_EVENTS.find((e) => e.key === event)!.audience;
}

/**
 * Which event a notification is, from what it's about. Callers can name the
 * event explicitly (or pass null to keep a notification in-app only); this
 * covers every existing caller without touching them.
 */
export function inferMessageEvent(category: NotificationCategory, relatedEntityType?: string | null): MessageEvent | null {
  switch (relatedEntityType) {
    case "PickupPass":
      return "pickup";
    case "PtmSession":
      return "ptm";
    case "SchoolEvent":
      return "events";
    case "ConductRecord":
      return "conduct";
    case "CertificateRequest":
    case "ConcessionRequest":
      return "requests";
    case "Substitution":
      return "cover";
    case "Approvals":
    case "LessonPlan":
    case "ClassObservation":
    case "PlatformAnnouncement":
    case "SupportTicket":
    case "SupportAccessRequest":
      return null;
  }
  switch (category) {
    case "ATTENDANCE":
      return "absence";
    case "FEES":
      return "fees";
    case "EXAM":
      return "exams";
    case "HOMEWORK":
      return "homework";
    default:
      return null;
  }
}

/** The text sent outside the app: short, with the school's name first so families know who it's from. */
export function outgoingText(schoolName: string, title: string, body: string, channel: "WHATSAPP" | "SMS"): string {
  const text = `${schoolName}: ${title}\n${body}`.replace(/\n{3,}/g, "\n\n").trim();
  const max = channel === "SMS" ? 300 : 1000;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
