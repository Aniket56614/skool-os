import { z } from "zod";

export const MESSAGE_LANGUAGES = { en: "English", hi: "हिन्दी · Hindi", mr: "मराठी · Marathi" } as const;
export type MessageLanguage = keyof typeof MESSAGE_LANGUAGES;
const value = z.string().min(1).max(300);
export const localizationSchema = z.discriminatedUnion("key", [
  z.object({ key: z.literal("absence"), params: z.object({ studentName: value, date: value }) }),
  z.object({ key: z.literal("feeReminder"), params: z.object({ studentName: value, date: value, amount: value }) }),
  z.object({ key: z.literal("feeOverdue"), params: z.object({ studentName: value, date: value, amount: value }) }),
  z.object({ key: z.literal("pickup"), params: z.object({ studentName: value, date: value, collectorName: value }) }),
]);
export type MessageLocalization = z.infer<typeof localizationSchema>;
export function messageLanguage(value: unknown): MessageLanguage { return value === "hi" || value === "mr" ? value : "en"; }

/** Fixed templates preserve the exact source names, amounts and dates. No machine translation or school data leaves the server. */
export function renderLocalizedMessage(input: unknown, requested: string, approved: readonly string[] = ["en"]) {
  const parsed = localizationSchema.safeParse(input);
  if (!parsed.success) return null;
  const language: MessageLanguage = approved.includes(requested) ? messageLanguage(requested) : "en";
  const { key, params: p } = parsed.data;
  if (key === "absence") {
    const texts = {
      en: { title: "Absence recorded", body: `${p.studentName} was marked absent on ${p.date}. If this is unexpected, please contact the class teacher.` },
      hi: { title: "अनुपस्थिति दर्ज", body: `${p.studentName} को ${p.date} को अनुपस्थित दर्ज किया गया है। यदि यह अप्रत्याशित है, तो कृपया कक्षा शिक्षक से संपर्क करें।` },
      mr: { title: "अनुपस्थिती नोंदवली", body: `${p.studentName} यांची ${p.date} रोजी अनुपस्थिती नोंदवली आहे. हे अनपेक्षित असल्यास कृपया वर्गशिक्षकांशी संपर्क साधा.` },
    };
    return { ...texts[language], language, fallback: language !== requested };
  }
  if (key === "feeOverdue") {
    const amount = parsed.data.key === "feeOverdue" ? parsed.data.params.amount : "";
    const texts = {
      en: { title: "Fee overdue", body: `${p.studentName} has an overdue balance of ${amount}. The oldest unpaid due date is ${p.date}. Sign in to view the instalments and payment options.` },
      hi: { title: "फीस बकाया है", body: `${p.studentName} की कुल बकाया फीस ${amount} है। सबसे पुरानी अवैतनिक किस्त की देय तिथि ${p.date} है। किस्तों और भुगतान के विकल्प देखने के लिए साइन इन करें।` },
      mr: { title: "शुल्क थकीत आहे", body: `${p.studentName} यांचे एकूण थकीत शुल्क ${amount} आहे. सर्वात जुन्या न भरलेल्या हप्त्याची देय तारीख ${p.date} आहे. हप्ते आणि भरण्याचे पर्याय पाहण्यासाठी साइन इन करा.` },
    };
    return { ...texts[language], language, fallback: language !== requested };
  }
  if (key === "feeReminder") {
    const amount = parsed.data.key === "feeReminder" ? parsed.data.params.amount : "";
    const texts = {
      en: { title: "Fee reminder", body: `${p.studentName} has a fee instalment of ${amount} due on ${p.date}. Sign in to view the details and payment options.` },
      hi: { title: "फीस का अनुस्मारक", body: `${p.studentName} की ${amount} की फीस की किस्त ${p.date} को देय है। विवरण और भुगतान के विकल्प देखने के लिए साइन इन करें।` },
      mr: { title: "शुल्क भरण्याची आठवण", body: `${p.studentName} यांच्या शुल्काचा ${amount} चा हप्ता ${p.date} रोजी देय आहे. तपशील आणि भरण्याचे पर्याय पाहण्यासाठी साइन इन करा.` },
    };
    return { ...texts[language], language, fallback: language !== requested };
  }
  const collector = parsed.data.key === "pickup" ? parsed.data.params.collectorName : "";
  const texts = {
    en: { title: "Student collected", body: `${p.studentName} was collected by ${collector} on ${p.date}. School staff verified and recorded the handover.` },
    hi: { title: "बच्चे को सौंपा गया", body: `${p.studentName} को ${p.date} को ${collector} को सौंप दिया गया है। विद्यालय के कर्मचारियों ने पहचान सत्यापित कर हस्तांतरण दर्ज किया है।` },
    mr: { title: "विद्यार्थ्याचे हस्तांतरण झाले", body: `${p.studentName} यांना ${p.date} रोजी ${collector} यांच्या ताब्यात दिले आहे. शाळेच्या कर्मचाऱ्यांनी पडताळणी करून हस्तांतरणाची नोंद केली आहे.` },
  };
  return { ...texts[language], language, fallback: language !== requested };
}

/** Preview data only, never used for a real student's event. */
export function sampleLocalization(key: MessageLocalization["key"]): MessageLocalization {
  const common = { studentName: "Sample student", date: "15 November 2026" };
  if (key === "feeReminder" || key === "feeOverdue") return { key, params: { ...common, amount: "₹2,500" } };
  if (key === "pickup") return { key, params: { ...common, collectorName: "Sample guardian" } };
  return { key, params: common };
}
