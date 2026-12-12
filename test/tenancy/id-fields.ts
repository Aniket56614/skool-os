import { tablesInOrder } from "./schools";

/** Field-name stems that don't spell their table's name (`assignedToId` → User). */
const ALIASES: Record<string, string> = {
  user: "User", createdby: "User", assignedto: "User", assignee: "User", recipient: "User", author: "User", uploadedby: "User",
  requestedby: "User", reviewedby: "User", markedby: "User", by: "User", observer: "User", teacheruser: "User", target: "User", targetuser: "User", sender: "User", owner: "User",
  staff: "Staff", classteacher: "Staff", incharge: "Staff", substitutestaff: "Staff", teacher: "Staff", invigilator: "Staff", absentstaff: "Staff", person: "Staff",
  class: "SchoolClass", classes: "SchoolClass", fromclass: "SchoolClass", toclass: "SchoolClass", expectedclass: "SchoolClass",
  tosection: "Section", fromsection: "Section",
  toyear: "AcademicYear", fromyear: "AcademicYear", year: "AcademicYear", currentyear: "AcademicYear", currentacademicyear: "AcademicYear",
  period: "TimetablePeriod", slot: "TimetableSlot", route: "TransportRoute", stop: "RouteStop", trip: "TransportTrip", ticket: "SupportTicket",
  item: "StudentFeeItem", feeitem: "StudentFeeItem", structure: "FeeStructure", structureitem: "FeeStructureItem", concession: "FeeConcession",
  payment: "FeePayment", receipt: "FeeReceipt", refund: "FeeRefund", order: "PaymentOrder", run: "PayrollRun", session: "PtmSession", ptm: "PtmSession",
  booking: "PtmBooking", record: "ConductRecord", plan: "LessonPlan", unit: "SyllabusUnit", topic: "SyllabusTopic", area: "CoScholasticArea",
  enquiry: "AdmissionEnquiry", admission: "AdmissionEnquiry", loan: "LibraryLoan", book: "LibraryBook", equipment: "LabEquipment", event: "SchoolEvent", note: "SchoolNote",
  observation: "ClassObservation", comment: "TaskComment", promotion: "StudentPromotion", request: "CertificateRequest", borrower: "Student", child: "Student",
  contact: "SchoolContact", document: "Document", vehicle: "Vehicle", driver: "Driver", payroll: "PayrollRun", payslip: "Payslip", conduct: "ConductRecord",
  "lesson-plan": "LessonPlan", "lesson-plans": "LessonPlan", observations: "ClassObservation", certificate: "Certificate", library: "LibraryBook", lab: "Lab",
};

export const PER_SCHOOL_MODELS = new Set(tablesInOrder().map((m) => m.name));

/**
 * The table an id refers to, from its field or URL segment name
 * (`classId`, `toSectionId`, `students`); for a bare `id`, guessed from
 * `context` (the action's name, or the page's path).
 */
export function modelFor(key: string, context: string): string | null {
  const base = key.replace(/Ids?$/, "").toLowerCase();
  const candidates = base && base !== "id" ? [base, base.replace(/ies$/, "y").replace(/s$/, "")] : [];
  for (const b of candidates) {
    const exact = [...PER_SCHOOL_MODELS].find((m) => m.toLowerCase() === b);
    if (exact) return exact;
    if (ALIASES[b]) return ALIASES[b];
    const suffix = [...PER_SCHOOL_MODELS].filter((m) => m.toLowerCase().endsWith(b)).sort((a, z) => a.length - z.length)[0];
    if (suffix) return suffix;
  }
  // `id`, `recordId`…: the longest table name inside the context (deleteSyllabusTopic → SyllabusTopic).
  const ctx = context.toLowerCase().replace(/[^a-z]/g, "");
  return [...PER_SCHOOL_MODELS].filter((m) => ctx.includes(m.toLowerCase())).sort((a, z) => z.length - a.length)[0] ?? null;
}
