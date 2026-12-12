import "server-only";

import type { LabType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { LAB_TYPE_LABELS, minutesOf } from "@/lib/labs";
import { classesLabel, overdueDays } from "@/lib/library";
import {
  addDaysUtc,
  bucketer,
  bump,
  dateRange,
  daysBetween,
  deltaRel,
  fullName,
  isoDay,
  longDay,
  money,
  percent,
  plural,
  previousRange,
  rangeLabel,
  ranked,
  round1,
  todayUtc,
  WEEKDAYS,
} from "../helpers";
import type { ReportInsight, ReportDefinition } from "../types";

const LOAN_STATUS_LABELS: Record<string, string> = { ISSUED: "On loan", RETURNED: "Returned", LOST: "Lost" };

export const libraryLoansReport: ReportDefinition = {
  key: "library-loans",
  title: "Library Loans",
  description: "Books issued in a period — who borrowed, what came back late, and fines still to collect.",
  answers: ["Which books are overdue right now?", "Are books coming back on time?", "Which class reads the most?"],
  category: "Library & Labs",
  permission: "library.view",
  filters: [
    { name: "from", label: "Issued from", type: "date", default: "monthStart" },
    { name: "to", label: "Issued to", type: "date", default: "today" },
    { name: "status", label: "Status", type: "select", source: "loanStatus" },
    { name: "classId", label: "Class", type: "select", source: "classes" },
    {
      name: "borrower",
      label: "Borrower",
      type: "select",
      options: [
        { value: "student", label: "Students" },
        { value: "staff", label: "Staff" },
      ],
    },
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const today = todayUtc();
    const borrower: Prisma.LibraryLoanWhereInput =
      params.borrower === "student" ? { studentId: { not: null } } : params.borrower === "staff" ? { staffId: { not: null } } : {};
    const where: Prisma.LibraryLoanWhereInput = {
      schoolId,
      issuedOn: { gte: range.from, lte: range.to },
      ...borrower,
      ...(params.status === "OVERDUE"
        ? { status: "ISSUED", dueOn: { lt: today } }
        : params.status === "ISSUED" || params.status === "RETURNED" || params.status === "LOST"
          ? { status: params.status }
          : {}),
      ...(params.classId ? { student: { classId: params.classId } } : {}),
    };

    const [loans, prevCount] = await Promise.all([
      prisma.libraryLoan.findMany({
        where,
        include: {
          book: { select: { title: true } },
          student: { select: { firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } }, section: { select: { name: true } } } },
          staff: { select: { firstName: true, lastName: true, employeeId: true } },
        },
        orderBy: { issuedOn: "desc" },
      }),
      prisma.libraryLoan.count({ where: { ...where, issuedOn: { gte: prevRange.from, lte: prevRange.to } } }),
    ]);

    const rows = loans.map((l) => {
      // Late days: up to the return date for closed loans, up to today for open ones.
      const late = overdueDays(l.dueOn, l.returnedOn ?? today);
      return {
        issued: isoDay(l.issuedOn),
        book: l.book.title,
        borrower: l.student ? fullName(l.student) : l.staff ? fullName(l.staff) : "—",
        id: l.student?.admissionNumber ?? l.staff?.employeeId ?? null,
        class: l.student ? `${l.student.class.name} ${l.student.section.name}` : "Staff",
        className: l.student ? l.student.class.name : "Staff",
        due: isoDay(l.dueOn),
        returned: l.returnedOn ? isoDay(l.returnedOn) : null,
        status: l.status === "ISSUED" && late > 0 ? "Overdue" : LOAN_STATUS_LABELS[l.status],
        lateDays: late,
        fine: Number(l.fineAmount),
        finePaid: Number(l.fineAmount) > 0 ? (l.finePaid ? "Yes" : "No") : null,
        _flag: l.status === "ISSUED" && late > 0 ? 1 : null,
      };
    });

    const fines = loans.reduce((s, l) => s + Number(l.fineAmount), 0);
    const unpaid = loans.filter((l) => !l.finePaid).reduce((s, l) => s + Number(l.fineAmount), 0);
    const overdueNow = rows.filter((r) => r.status === "Overdue");
    const returned = loans.filter((l) => l.returnedOn);
    const onTime = returned.filter((l) => l.returnedOn! <= l.dueOn).length;
    const onTimeRate = percent(onTime, returned.length);

    const statusCounts = new Map<string, number>();
    const byClass = new Map<string, number>();
    const byBorrower = new Map<string, number>();
    const { keyOf, buckets, unit } = bucketer(range);
    const perBucket = new Map<string, number>();
    for (const r of rows) {
      bump(statusCounts, r.status);
      bump(byClass, r.className);
      bump(byBorrower, r.borrower);
    }
    for (const l of loans) bump(perBucket, keyOf(l.issuedOn));

    const insights: ReportInsight[] = [];
    if (overdueNow.length) {
      const longest = [...overdueNow].sort((a, b) => b.lateDays - a.lateDays)[0];
      insights.push({
        signal: "bad",
        title: `${plural(overdueNow.length, "book")} overdue right now`,
        detail: `Longest: “${longest.book}” with ${longest.borrower}, ${plural(longest.lateDays, "day")} late. Use “Overdue only” for the follow-up list.`,
      });
    }
    if (onTimeRate !== null) {
      insights.push({
        signal: onTimeRate >= 85 ? "good" : onTimeRate >= 65 ? "warn" : "bad",
        title: `${onTimeRate}% of returns came back on time`,
        detail: `${onTime} of ${plural(returned.length, "returned loan")}.`,
      });
    }
    if (unpaid > 0) insights.push({ signal: "warn", title: `${money(unpaid)} in fines not yet paid`, detail: `Out of ${money(fines)} charged on these loans.` });
    if (byClass.size > 1) {
      const [c, n] = ranked(byClass)[0];
      insights.push({ signal: "good", title: `${c} borrowed the most`, detail: `${plural(n, "loan")} in this period.` });
    }
    if (byBorrower.size) {
      const [who, n] = ranked(byBorrower)[0];
      if (n >= 3) insights.push({ signal: "neutral", title: `${who} is the most active reader`, detail: `${plural(n, "book")} borrowed.` });
    }

    return {
      columns: [
        { key: "issued", label: "Issued", format: "date" },
        { key: "book", label: "Book" },
        { key: "borrower", label: "Borrower" },
        { key: "id", label: "Adm. No. / Emp. ID", secondary: true },
        { key: "class", label: "Class" },
        { key: "due", label: "Due", format: "date" },
        { key: "returned", label: "Returned", format: "date", secondary: true },
        { key: "status", label: "Status", format: "badge" },
        { key: "lateDays", label: "Days late", format: "number", align: "right", scale: { good: 0, warn: 7, higherIsBetter: false } },
        { key: "fine", label: "Fine", format: "money", align: "right" },
        { key: "finePaid", label: "Fine paid", secondary: true },
      ],
      rows,
      totals: { issued: "Total", fine: fines },
      kpis: [
        { label: "Loans", value: loans.length.toLocaleString("en-IN"), delta: deltaRel(loans.length, prevCount, "vs previous period") },
        { label: "Overdue now", value: overdueNow.length.toLocaleString("en-IN"), signal: overdueNow.length ? "bad" : "good" },
        { label: "Returned on time", value: onTimeRate === null ? "—" : `${onTimeRate}%`, signal: onTimeRate === null ? undefined : onTimeRate >= 85 ? "good" : "warn" },
        { label: "Fines unpaid", value: money(unpaid), signal: unpaid ? "warn" : "good", hint: `${money(fines)} charged` },
      ],
      insights,
      charts: [
        { id: "issues", kind: "columns", title: `Books issued per ${unit}`, format: "number", wide: true, points: buckets.map((b) => ({ label: b.label, value: perBucket.get(b.key) ?? 0 })) },
        {
          id: "status",
          kind: "segments",
          title: "Loan status",
          unit: "loan",
          items: [
            { label: "Returned", value: statusCounts.get("Returned") ?? 0, signal: "good" },
            { label: "On loan", value: statusCounts.get("On loan") ?? 0, signal: "info" },
            { label: "Overdue", value: statusCounts.get("Overdue") ?? 0, signal: "warn" },
            { label: "Lost", value: statusCounts.get("Lost") ?? 0, signal: "bad" },
          ],
        },
        { id: "classes", kind: "ranked", title: "Loans by class", format: "number", items: ranked(byClass).slice(0, 12).map(([label, value]) => ({ label, value })) },
      ],
      flagLabel: "Overdue only",
      scope: [rangeLabel(range), "By issue date"],
    };
  },
};

export const bookUsageReport: ReportDefinition = {
  key: "library-book-usage",
  title: "Book Usage",
  description: "Every title with copies, copies out now and how often it was borrowed — what to restock and what sits unread.",
  answers: ["Which titles need more copies?", "How much of the collection is never read?", "What do students borrow most?"],
  category: "Library & Labs",
  permission: "library.view",
  filters: [
    { name: "from", label: "From", type: "date", default: "monthStart" },
    { name: "to", label: "To", type: "date", default: "today" },
    { name: "classId", label: "Class", type: "select", source: "classes" },
    { name: "sectionId", label: "Library section", type: "select", source: "librarySections" },
    {
      name: "usage",
      label: "Usage",
      type: "select",
      options: [
        { value: "never", label: "Never borrowed" },
        { value: "high", label: "High demand" },
      ],
    },
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const [books, borrowed, out] = await Promise.all([
      prisma.libraryBook.findMany({
        where: {
          schoolId,
          ...(params.sectionId ? { sectionId: params.sectionId } : {}),
          // A class's books include those meant for every class.
          ...(params.classId ? { OR: [{ classes: { some: { id: params.classId } } }, { classes: { none: {} } }] } : {}),
        },
        include: { section: { select: { name: true } }, classes: { select: { name: true, order: true } } },
        orderBy: { title: "asc" },
      }),
      prisma.libraryLoan.groupBy({ by: ["bookId"], where: { schoolId, issuedOn: { gte: range.from, lte: range.to } }, _count: true }),
      prisma.libraryLoan.groupBy({ by: ["bookId"], where: { schoolId, status: "ISSUED" }, _count: true }),
    ]);
    const borrowedBy = new Map(borrowed.map((b) => [b.bookId, b._count]));
    const outBy = new Map(out.map((b) => [b.bookId, b._count]));

    const all = books.map((b) => {
      const onLoan = outBy.get(b.id) ?? 0;
      const times = borrowedBy.get(b.id) ?? 0;
      const highDemand = b.totalCopies > 0 && onLoan >= b.totalCopies;
      return {
        title: b.title,
        author: b.author,
        section: b.section?.name ?? null,
        classes: classesLabel(b.classes),
        shelf: b.shelf,
        copies: b.totalCopies,
        onLoan,
        available: Math.max(0, b.totalCopies - onLoan),
        borrowed: times,
        demand: highDemand ? "All copies out" : times === 0 ? "Never borrowed" : "Available",
        _flag: highDemand ? 1 : null,
      };
    });
    const rows = all
      .filter((r) => (params.usage === "never" ? r.borrowed === 0 : params.usage === "high" ? r._flag : true))
      .sort((a, b) => b.borrowed - a.borrowed || a.title.localeCompare(b.title));

    const copies = all.reduce((s, r) => s + r.copies, 0);
    const onLoan = all.reduce((s, r) => s + r.onLoan, 0);
    const loansInRange = all.reduce((s, r) => s + r.borrowed, 0);
    const never = all.filter((r) => r.borrowed === 0).length;
    const highDemand = all.filter((r) => r._flag);
    const bySection = new Map<string, number>();
    for (const r of all) bump(bySection, r.section ?? "Unsectioned", r.borrowed);

    const insights: ReportInsight[] = [];
    if (highDemand.length) {
      insights.push({
        signal: "warn",
        title: `${plural(highDemand.length, "title")} with every copy on loan`,
        detail: `${highDemand.slice(0, 3).map((r) => `“${r.title}”`).join(", ")}${highDemand.length > 3 ? "…" : ""} — consider buying more copies.`,
      });
    }
    if (all.length) {
      insights.push({
        signal: percent(never, all.length)! > 60 ? "warn" : "info",
        title: `${percent(never, all.length)}% of titles were not borrowed in this period`,
        detail: "Displays, reading lists or class visits can bring these off the shelf.",
      });
    }
    const top = rows[0];
    if (top && top.borrowed > 0) insights.push({ signal: "good", title: `“${top.title}” is the most borrowed`, detail: `${plural(top.borrowed, "loan")} by ${top.author}.` });

    return {
      columns: [
        { key: "title", label: "Title" },
        { key: "author", label: "Author" },
        { key: "section", label: "Section", secondary: true },
        { key: "classes", label: "Class", secondary: true },
        { key: "shelf", label: "Shelf", secondary: true },
        { key: "copies", label: "Copies", format: "number", align: "right" },
        { key: "onLoan", label: "On loan now", format: "number", align: "right" },
        { key: "borrowed", label: "Times borrowed", format: "number", align: "right" },
        { key: "demand", label: "Demand", format: "badge" },
      ],
      rows,
      kpis: [
        { label: "Titles", value: all.length.toLocaleString("en-IN"), hint: `${copies.toLocaleString("en-IN")} copies` },
        { label: "Copies on loan", value: `${percent(onLoan, copies) ?? 0}%`, hint: `${onLoan} of ${copies}` },
        { label: "Loans in range", value: loansInRange.toLocaleString("en-IN") },
        { label: "Never borrowed", value: never.toLocaleString("en-IN"), signal: never ? "warn" : "good", hint: "In this period" },
      ],
      insights,
      charts: [
        {
          id: "top",
          kind: "ranked",
          title: "Most borrowed titles",
          format: "number",
          wide: true,
          items: rows.filter((r) => r.borrowed > 0).slice(0, 10).map((r) => ({ label: r.title, sublabel: r.author, value: r.borrowed })),
        },
        { id: "sections", kind: "ranked", title: "Loans by library section", format: "number", items: ranked(bySection).slice(0, 10).map(([label, value]) => ({ label, value })) },
      ],
      flagLabel: "All copies out",
      scope: [rangeLabel(range)],
      note: "Sorted by most borrowed first. “All copies out” means every copy is on loan today.",
    };
  },
};

const LAB_TYPES = Object.keys(LAB_TYPE_LABELS) as LabType[];

export const labUsageReport: ReportDefinition = {
  key: "lab-usage",
  title: "Lab Usage",
  description: "Sessions and hours in each lab over a period — busy and idle labs, peak days and who uses them.",
  answers: ["Which labs sit idle?", "Which day is busiest?", "How many classes use each lab?"],
  category: "Library & Labs",
  permission: "labs.view",
  filters: [
    { name: "from", label: "From", type: "date", default: "monthStart" },
    { name: "to", label: "To", type: "date", default: "today" },
    { name: "labType", label: "Lab type", type: "select", source: "labTypes" },
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const labType = LAB_TYPES.find((t) => t === params.labType);
    const [labs, prevSessions] = await Promise.all([
      prisma.lab.findMany({
        where: { schoolId, ...(labType ? { type: labType } : {}) },
        include: {
          inCharge: { select: { firstName: true, lastName: true } },
          bookings: { where: { date: { gte: range.from, lte: range.to } }, select: { date: true, startTime: true, endTime: true, sectionId: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.labBooking.count({ where: { schoolId, date: { gte: prevRange.from, lte: prevRange.to }, ...(labType ? { lab: { type: labType } } : {}) } }),
    ]);

    const weeks = Math.max(1, (daysBetween(range.from, range.to) + 1) / 7);
    const weekday = new Map<number, number>();
    const rows = labs.map((l) => {
      const minutes = l.bookings.reduce((s, b) => s + Math.max(0, minutesOf(b.endTime) - minutesOf(b.startTime)), 0);
      for (const b of l.bookings) bump(weekday, b.date.getUTCDay());
      return {
        lab: l.name,
        href: `/labs/${l.id}`,
        type: LAB_TYPE_LABELS[l.type],
        inCharge: l.inCharge ? fullName(l.inCharge) : null,
        sessions: l.bookings.length,
        perWeek: round1(l.bookings.length / weeks),
        hours: round1(minutes / 60),
        classes: new Set(l.bookings.map((b) => b.sectionId).filter(Boolean)).size,
        status: !l.isActive ? "Closed" : l.bookings.length === 0 ? "Idle" : "In use",
        _flag: l.isActive && l.bookings.length === 0 ? 1 : null,
      };
    });
    rows.sort((a, b) => b.hours - a.hours);

    const sessions = rows.reduce((s, r) => s + r.sessions, 0);
    const hours = round1(rows.reduce((s, r) => s + r.hours, 0));
    const idle = rows.filter((r) => r._flag);
    const insights: ReportInsight[] = [];
    if (idle.length) insights.push({ signal: "warn", title: `${plural(idle.length, "open lab")} not used at all`, detail: `${idle.map((r) => r.lab).join(", ")}. Share the timetable with subject teachers.` });
    if (rows.length > 1 && rows[0].hours > 0) {
      insights.push({ signal: "info", title: `${rows[0].lab} is the busiest lab`, detail: `${rows[0].hours} hours over ${plural(rows[0].sessions, "session")} — ${rows[0].perWeek} sessions a week.` });
    }
    if (weekday.size) {
      const [d, n] = ranked(weekday)[0];
      insights.push({ signal: "neutral", title: `${WEEKDAYS[d]} is the peak day`, detail: `${plural(n, "session")} booked on ${WEEKDAYS[d]}s — book other days for flexibility.` });
    }
    const closed = rows.filter((r) => r.status === "Closed").length;
    if (closed) insights.push({ signal: "neutral", title: `${plural(closed, "lab")} marked closed`, detail: "Closed labs cannot be booked." });

    return {
      columns: [
        { key: "lab", label: "Lab", linkKey: "href" },
        { key: "type", label: "Type" },
        { key: "inCharge", label: "In-charge", secondary: true },
        { key: "sessions", label: "Sessions", format: "number", align: "right" },
        { key: "perWeek", label: "Per week", format: "number", align: "right" },
        { key: "hours", label: "Hours used", format: "number", align: "right" },
        { key: "classes", label: "Sections served", format: "number", align: "right" },
        { key: "status", label: "Status", format: "badge" },
      ],
      rows,
      totals: { lab: "Total", sessions, hours },
      kpis: [
        { label: "Sessions", value: sessions.toLocaleString("en-IN"), delta: deltaRel(sessions, prevSessions, "vs previous period") },
        { label: "Hours used", value: hours.toLocaleString("en-IN") },
        { label: "Labs", value: rows.length.toLocaleString("en-IN"), hint: `${rows.length - closed} open` },
        { label: "Idle labs", value: idle.length.toLocaleString("en-IN"), signal: idle.length ? "warn" : "good" },
      ],
      insights,
      charts: [
        { id: "hours", kind: "ranked", title: "Hours by lab", format: "number", items: rows.map((r) => ({ label: r.lab, sublabel: r.type, value: r.hours, href: r.href })) },
        {
          id: "weekday",
          kind: "columns",
          title: "Sessions by weekday",
          format: "number",
          points: [1, 2, 3, 4, 5, 6].map((d) => ({ label: WEEKDAYS[d].slice(0, 3), value: weekday.get(d) ?? 0 })),
        },
      ],
      flagLabel: "Idle labs only",
      scope: [rangeLabel(range)],
    };
  },
};

export const labEquipmentReport: ReportDefinition = {
  key: "lab-equipment",
  title: "Lab Equipment",
  description: "Stock in every lab with working and damaged counts, damage rates and overdue stock checks.",
  answers: ["What needs repair or replacement?", "Which lab has the most damage?", "Which items haven't been checked?"],
  category: "Library & Labs",
  permission: "labs.view",
  filters: [
    { name: "labId", label: "Lab", type: "select", source: "labs" },
    { name: "damaged", label: "Damaged only", type: "select", source: "yesNo" },
    { name: "stale", label: "Stock check", type: "select", options: [{ value: "yes", label: "Not checked in 90 days" }] },
  ],
  async run({ schoolId, params }) {
    const today = todayUtc();
    const staleBefore = addDaysUtc(today, -90);
    const items = await prisma.labEquipment.findMany({
      where: {
        schoolId,
        ...(params.labId ? { labId: params.labId } : {}),
        ...(params.damaged === "yes" ? { damagedQuantity: { gt: 0 } } : {}),
        ...(params.stale === "yes" ? { OR: [{ lastCheckedOn: null }, { lastCheckedOn: { lt: staleBefore } }] } : {}),
      },
      include: { lab: { select: { id: true, name: true } } },
      orderBy: [{ lab: { name: "asc" } }, { name: "asc" }],
    });

    const rows = items.map((e) => {
      const stale = !e.lastCheckedOn || e.lastCheckedOn < staleBefore;
      return {
        lab: e.lab.name,
        href: `/labs/${e.lab.id}`,
        item: e.name,
        quantity: e.quantity,
        working: e.quantity - e.damagedQuantity,
        damaged: e.damagedQuantity,
        damageRate: percent(e.damagedQuantity, e.quantity),
        lastChecked: e.lastCheckedOn ? isoDay(e.lastCheckedOn) : null,
        check: stale ? "Check due" : "Checked",
        notes: e.notes,
        _flag: e.damagedQuantity > 0 ? 1 : null,
      };
    });

    const units = rows.reduce((s, r) => s + r.quantity, 0);
    const damaged = rows.reduce((s, r) => s + r.damaged, 0);
    const stale = rows.filter((r) => r.check === "Check due").length;
    const byLab = new Map<string, { d: number; q: number; href: string }>();
    for (const r of rows) {
      const l = byLab.get(r.lab) ?? { d: 0, q: 0, href: r.href };
      l.d += r.damaged;
      l.q += r.quantity;
      byLab.set(r.lab, l);
    }
    const labItems = [...byLab.entries()]
      .map(([label, l]) => ({ label, value: l.d, sublabel: `${percent(l.d, l.q) ?? 0}% of ${l.q}`, href: l.href }))
      .sort((a, b) => b.value - a.value);

    const insights: ReportInsight[] = [];
    if (damaged) {
      const worstItem = [...rows].sort((a, b) => b.damaged - a.damaged)[0];
      insights.push({
        signal: percent(damaged, units)! > 10 ? "bad" : "warn",
        title: `${plural(damaged, "unit")} damaged — ${percent(damaged, units)}% of stock`,
        detail: `Most damaged: ${worstItem.item} in ${worstItem.lab} (${worstItem.damaged} of ${worstItem.quantity}).`,
      });
      if (labItems.length > 1) insights.push({ signal: "warn", title: `${labItems[0].label} has the most damage`, detail: `${labItems[0].value} damaged units (${labItems[0].sublabel}). Prioritise its repair budget.` });
    } else if (rows.length) {
      insights.push({ signal: "good", title: "No damaged equipment", detail: "Every unit is reported working." });
    }
    if (stale) insights.push({ signal: "warn", title: `${plural(stale, "item")} not checked in 90 days`, detail: `Schedule a stock check before ${longDay(addDaysUtc(today, 14))}.` });

    return {
      columns: [
        { key: "lab", label: "Lab", linkKey: "href" },
        { key: "item", label: "Item" },
        { key: "quantity", label: "Total", format: "number", align: "right" },
        { key: "working", label: "Working", format: "number", align: "right" },
        { key: "damaged", label: "Damaged", format: "number", align: "right" },
        { key: "damageRate", label: "Damage", format: "percent", align: "right", meter: true, scale: { good: 0, warn: 10, higherIsBetter: false } },
        { key: "lastChecked", label: "Last checked", format: "date", secondary: true },
        { key: "check", label: "Stock check", format: "badge" },
        { key: "notes", label: "Notes", secondary: true },
      ],
      rows,
      totals: { lab: "Total", quantity: units, working: units - damaged, damaged },
      kpis: [
        { label: "Items", value: rows.length.toLocaleString("en-IN"), hint: `${units.toLocaleString("en-IN")} units` },
        { label: "Working", value: `${percent(units - damaged, units) ?? 0}%`, signal: percent(damaged, units)! > 10 ? "warn" : "good" },
        { label: "Damaged units", value: damaged.toLocaleString("en-IN"), signal: damaged ? "bad" : "good" },
        { label: "Checks due", value: stale.toLocaleString("en-IN"), signal: stale ? "warn" : "good", hint: "Not checked in 90 days" },
      ],
      insights,
      charts: [
        { id: "labs", kind: "ranked", title: "Damaged units by lab", format: "number", items: labItems },
        {
          id: "condition",
          kind: "segments",
          title: "Condition of stock",
          unit: "unit",
          items: [
            { label: "Working", value: units - damaged, signal: "good" },
            { label: "Damaged", value: damaged, signal: "bad" },
          ],
        },
      ],
      flagLabel: "Damaged only",
      scope: [`As of ${longDay(today)}`],
    };
  },
};
