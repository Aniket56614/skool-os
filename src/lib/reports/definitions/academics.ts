import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addDaysUtc, bump, deltaPts, longDay, percent, plural, ranked, round1, signalFor, todayUtc } from "../helpers";
import type { CellScale, ReportInsight, ReportDefinition } from "../types";

type MarkRow = {
  studentId: string;
  isAbsent: boolean;
  marksObtained: unknown;
  examSubject: {
    maxMarks: unknown;
    passingMarks: unknown;
    classId: string;
    subjectId: string;
    class: { name: string; order: number };
    subject: { name: string };
  };
};

const MARK_SELECT = {
  studentId: true,
  isAbsent: true,
  marksObtained: true,
  examSubject: {
    select: {
      maxMarks: true,
      passingMarks: true,
      classId: true,
      subjectId: true,
      class: { select: { name: true, order: true } },
      subject: { select: { name: true } },
    },
  },
} as const;

function markPct(m: MarkRow) {
  return (Number(m.marksObtained) / Number(m.examSubject.maxMarks)) * 100;
}
const passed = (m: MarkRow) => Number(m.marksObtained) >= Number(m.examSubject.passingMarks);
const scored = (m: MarkRow) => !m.isAbsent && m.marksObtained !== null;

const PASS_SCALE: CellScale = { good: 90, warn: 75 };
const SCORE_SCALE: CellScale = { good: 60, warn: 40 };
const SCORE_BANDS = [
  { label: "Below 33%", min: 0 },
  { label: "33–50%", min: 33 },
  { label: "50–60%", min: 50 },
  { label: "60–75%", min: 60 },
  { label: "75–90%", min: 75 },
  { label: "90%+", min: 90 },
];

function averageOf(marks: MarkRow[]): number | null {
  const s = marks.filter(scored);
  return s.length ? round1(s.reduce((a, m) => a + markPct(m), 0) / s.length) : null;
}

export const examPerformanceReport: ReportDefinition = {
  key: "exam-performance",
  title: "Exam Performance",
  description: "How an exam went — subject averages, pass rates, score spread and change since the previous exam.",
  answers: ["Which subjects need remedial classes?", "Did scores improve since the last exam?", "How are scores spread?"],
  category: "Academics",
  permission: "exams.view",
  filters: [
    { name: "examId", label: "Exam", type: "select", source: "exams", placeholder: "Latest with results" },
    { name: "classId", label: "Class", type: "select", source: "classes" },
    { name: "subjectId", label: "Subject", type: "select", source: "subjects" },
  ],
  async run({ schoolId, params, academicYearId }) {
    const exam = params.examId
      ? await prisma.exam.findFirst({ where: { id: params.examId, schoolId } })
      : // Default to the latest exam that has results entered, not one still being marked.
        ((await prisma.exam.findFirst({
          where: { schoolId, ...(academicYearId ? { academicYearId } : {}), subjects: { some: { marks: { some: {} } } } },
          orderBy: { startDate: "desc" },
        })) ??
        (await prisma.exam.findFirst({ where: { schoolId, ...(academicYearId ? { academicYearId } : {}) }, orderBy: { startDate: "desc" } })));
    if (!exam) return { columns: [], rows: [], note: "No exams found for this school." };

    const subjectScope: Prisma.ExamSubjectWhereInput = {
      ...(params.classId ? { classId: params.classId } : {}),
      ...(params.subjectId ? { subjectId: params.subjectId } : {}),
    };
    const prevExam = await prisma.exam.findFirst({
      where: { schoolId, academicYearId: exam.academicYearId, startDate: { lt: exam.startDate } },
      orderBy: { startDate: "desc" },
      select: { id: true, name: true },
    });
    const [marks, prevMarks] = (await Promise.all([
      prisma.examMark.findMany({ where: { schoolId, examSubject: { examId: exam.id, ...subjectScope } }, select: MARK_SELECT }),
      prevExam
        ? prisma.examMark.findMany({ where: { schoolId, examSubject: { examId: prevExam.id, ...subjectScope } }, select: MARK_SELECT })
        : Promise.resolve([]),
    ])) as [MarkRow[], MarkRow[]];

    type Agg = { class: string; order: number; subject: string; n: number; absent: number; sum: number; max: number; min: number; passed: number };
    const groups = new Map<string, Agg>();
    const bySubject = new Map<string, { n: number; sum: number; passed: number }>();
    const bands = SCORE_BANDS.map(() => 0);
    for (const m of marks) {
      const key = `${m.examSubject.classId}:${m.examSubject.subjectId}`;
      const g = groups.get(key) ?? {
        class: m.examSubject.class.name,
        order: m.examSubject.class.order,
        subject: m.examSubject.subject.name,
        n: 0,
        absent: 0,
        sum: 0,
        max: -Infinity,
        min: Infinity,
        passed: 0,
      };
      groups.set(key, g);
      if (!scored(m)) {
        if (m.isAbsent) g.absent += 1;
        continue;
      }
      const pct = markPct(m);
      g.n += 1;
      g.sum += pct;
      g.max = Math.max(g.max, pct);
      g.min = Math.min(g.min, pct);
      if (passed(m)) g.passed += 1;
      const s = bySubject.get(m.examSubject.subject.name) ?? { n: 0, sum: 0, passed: 0 };
      s.n += 1;
      s.sum += pct;
      if (passed(m)) s.passed += 1;
      bySubject.set(m.examSubject.subject.name, s);
      let b = 0;
      for (let i = 0; i < SCORE_BANDS.length; i++) if (pct >= SCORE_BANDS[i].min) b = i;
      bands[b] += 1;
    }

    const rows = [...groups.values()]
      .filter((g) => g.n > 0 || g.absent > 0)
      .map((g) => {
        const passRate = percent(g.passed, g.n);
        return {
          class: g.class,
          order: g.order,
          subject: g.subject,
          appeared: g.n,
          absent: g.absent,
          avg: g.n ? round1(g.sum / g.n) : null,
          highest: g.n ? round1(g.max) : null,
          lowest: g.n ? round1(g.min) : null,
          failed: g.n - g.passed,
          passRate,
          _flag: passRate !== null && passRate < PASS_SCALE.warn ? 1 : null,
        };
      })
      .sort((a, b) => a.order - b.order || a.subject.localeCompare(b.subject));

    const scoredMarks = marks.filter(scored);
    const avg = averageOf(marks);
    const prevAvg = averageOf(prevMarks);
    const passRate = percent(scoredMarks.filter(passed).length, scoredMarks.length);
    const prevScored = prevMarks.filter(scored);
    const prevPass = percent(prevScored.filter(passed).length, prevScored.length);
    const appeared = new Set(scoredMarks.map((m) => m.studentId)).size;
    const absent = marks.filter((m) => m.isAbsent).length;
    const distinction = scoredMarks.filter((m) => markPct(m) >= 75).length;

    const subjectItems = [...bySubject.entries()]
      .map(([label, s]) => ({ label, value: round1(s.sum / s.n), pass: percent(s.passed, s.n) ?? 0 }))
      .sort((a, b) => a.value - b.value);

    const insights: ReportInsight[] = [];
    if (subjectItems.length >= 2) {
      const weak = [...subjectItems].sort((a, b) => a.pass - b.pass)[0];
      const strong = subjectItems[subjectItems.length - 1];
      insights.push({
        signal: weak.pass < PASS_SCALE.warn ? "bad" : "warn",
        title: `${weak.label} is the weakest subject`,
        detail: `${weak.pass}% pass rate, ${weak.value}% average. A remedial plan here lifts the whole result most.`,
      });
      insights.push({ signal: "good", title: `${strong.label} is the strongest subject`, detail: `${strong.value}% average across all classes.` });
    }
    const struggling = rows.filter((r) => r._flag);
    if (struggling.length) {
      insights.push({
        signal: "bad",
        title: `${plural(struggling.length, "class-subject pair")} with pass rate below 75%`,
        detail: struggling
          .slice(0, 4)
          .map((r) => `${r.class} ${r.subject} (${r.passRate}%)`)
          .join(", ") + (struggling.length > 4 ? "…" : ""),
      });
    }
    if (prevExam && avg !== null && prevAvg !== null) {
      const diff = round1(avg - prevAvg);
      insights.push({
        signal: diff >= 0 ? "good" : "warn",
        title: diff >= 0 ? `Up ${diff} points on ${prevExam.name}` : `Down ${Math.abs(diff)} points on ${prevExam.name}`,
        detail: `Average ${avg}% now against ${prevAvg}% in ${prevExam.name}, for the same classes and subjects.`,
      });
    }
    if (absent > 0) {
      insights.push({ signal: "info", title: `${plural(absent, "paper")} missed through absence`, detail: "Absent students are excluded from averages — check whether re-tests are planned." });
    }

    return {
      columns: [
        { key: "class", label: "Class" },
        { key: "subject", label: "Subject" },
        { key: "appeared", label: "Appeared", format: "number", align: "right" },
        { key: "absent", label: "Absent", format: "number", align: "right", secondary: true },
        { key: "avg", label: "Average", format: "percent", align: "right", meter: true, scale: SCORE_SCALE },
        { key: "highest", label: "Highest", format: "percent", align: "right", secondary: true },
        { key: "lowest", label: "Lowest", format: "percent", align: "right", secondary: true },
        { key: "failed", label: "Failed", format: "number", align: "right" },
        { key: "passRate", label: "Pass rate", format: "percent", align: "right", scale: PASS_SCALE },
      ],
      rows,
      kpis: [
        {
          label: "Average score",
          value: avg === null ? "—" : `${avg}%`,
          signal: signalFor(avg, SCORE_SCALE),
          delta: prevExam ? deltaPts(avg, prevAvg, `vs ${prevExam.name}`) : undefined,
        },
        { label: "Pass rate", value: passRate === null ? "—" : `${passRate}%`, signal: signalFor(passRate, PASS_SCALE), delta: prevExam ? deltaPts(passRate, prevPass, `vs ${prevExam.name}`) : undefined },
        { label: "Students appeared", value: appeared.toLocaleString("en-IN"), hint: absent ? `${absent} papers missed` : "No absentees" },
        { label: "Distinctions (75%+)", value: `${percent(distinction, scoredMarks.length) ?? 0}%`, hint: plural(distinction, "paper") },
      ],
      insights,
      charts: [
        {
          id: "spread",
          kind: "columns",
          title: "Score distribution",
          description: "Number of papers in each score band",
          format: "number",
          points: SCORE_BANDS.map((b, i) => ({ label: b.label, value: bands[i] })),
        },
        {
          id: "subjects",
          kind: "ranked",
          title: "Average by subject",
          description: "Lowest first",
          format: "percent",
          max: 100,
          scale: SCORE_SCALE,
          items: subjectItems.slice(0, 12).map((s) => ({ label: s.label, value: s.value, sublabel: `${s.pass}% pass` })),
        },
      ],
      flagLabel: "Pass rate below 75%",
      scope: [exam.name, exam.status.charAt(0) + exam.status.slice(1).toLowerCase(), ...(prevExam ? [`Compared with ${prevExam.name}`] : [])],
      note: "Scores are % of maximum marks. Students marked absent are excluded from averages and pass rates.",
    };
  },
};

export const classPerformanceReport: ReportDefinition = {
  key: "class-performance",
  title: "Class Performance",
  description: "Classes ranked by average score, with each class's strongest and weakest subject.",
  answers: ["Which class is top this year?", "Which classes are below the school average?", "What does each class struggle with?"],
  category: "Academics",
  permission: "exams.view",
  filters: [
    { name: "examId", label: "Exam", type: "select", source: "exams", placeholder: "All exams this year" },
    { name: "subjectId", label: "Subject", type: "select", source: "subjects" },
  ],
  async run({ schoolId, params, academicYearId }) {
    const marks = (await prisma.examMark.findMany({
      where: {
        schoolId,
        isAbsent: false,
        marksObtained: { not: null },
        examSubject: {
          ...(params.examId ? { examId: params.examId } : { exam: { ...(academicYearId ? { academicYearId } : {}) } }),
          ...(params.subjectId ? { subjectId: params.subjectId } : {}),
        },
      },
      select: MARK_SELECT,
    })) as MarkRow[];

    type Agg = { name: string; order: number; n: number; sum: number; passed: number; students: Set<string>; subjects: Map<string, { n: number; sum: number }> };
    const byClass = new Map<string, Agg>();
    const schoolSubjects = new Map<string, { n: number; sum: number }>();
    for (const m of marks) {
      const g = byClass.get(m.examSubject.classId) ?? {
        name: m.examSubject.class.name,
        order: m.examSubject.class.order,
        n: 0,
        sum: 0,
        passed: 0,
        students: new Set<string>(),
        subjects: new Map(),
      };
      const pct = markPct(m);
      g.n += 1;
      g.sum += pct;
      if (passed(m)) g.passed += 1;
      g.students.add(m.studentId);
      for (const map of [g.subjects, schoolSubjects]) {
        const s = map.get(m.examSubject.subject.name) ?? { n: 0, sum: 0 };
        s.n += 1;
        s.sum += pct;
        map.set(m.examSubject.subject.name, s);
      }
      byClass.set(m.examSubject.classId, g);
    }

    const schoolAvg = marks.length ? round1(marks.reduce((s, m) => s + markPct(m), 0) / marks.length) : null;
    const rows = [...byClass.values()]
      .map((g) => {
        const subjects = [...g.subjects.entries()].map(([name, s]) => ({ name, avg: round1(s.sum / s.n) })).sort((a, b) => b.avg - a.avg);
        const avg = round1(g.sum / g.n);
        return {
          class: g.name,
          students: g.students.size,
          results: g.n,
          avg,
          vsSchool: schoolAvg === null ? null : round1(avg - schoolAvg),
          passRate: percent(g.passed, g.n),
          strongest: subjects.length > 1 ? `${subjects[0].name} (${subjects[0].avg}%)` : null,
          weakest: subjects.length > 1 ? `${subjects[subjects.length - 1].name} (${subjects[subjects.length - 1].avg}%)` : null,
          _flag: schoolAvg !== null && avg < schoolAvg ? 1 : null,
        };
      })
      .sort((a, b) => b.avg - a.avg)
      .map((r, i) => ({ rank: i + 1, ...r }));

    const passRate = percent(marks.filter(passed).length, marks.length);
    const below = rows.filter((r) => r._flag);
    const insights: ReportInsight[] = [];
    if (rows.length >= 2) {
      const top = rows[0];
      const bottom = rows[rows.length - 1];
      insights.push({ signal: "good", title: `${top.class} leads with ${top.avg}%`, detail: `${top.passRate}% pass rate across ${plural(top.students, "student")}.` });
      insights.push({
        signal: bottom.avg - (schoolAvg ?? 0) <= -5 ? "bad" : "warn",
        title: `${round1(top.avg - bottom.avg)} points separate the top and bottom class`,
        detail: `${bottom.class} is last at ${bottom.avg}%${bottom.weakest ? `; its weakest subject is ${bottom.weakest}` : ""}.`,
      });
    }
    if (below.length) {
      insights.push({ signal: "warn", title: `${plural(below.length, "class", "classes")} below the school average`, detail: below.map((r) => r.class).join(", ") });
    }
    const weakSubject = [...schoolSubjects.entries()].map(([n, s]) => ({ n, avg: round1(s.sum / s.n) })).sort((a, b) => a.avg - b.avg)[0];
    if (weakSubject && schoolSubjects.size > 1 && !params.subjectId) {
      insights.push({ signal: "info", title: `${weakSubject.n} is the weakest subject school-wide`, detail: `${weakSubject.avg}% average across every class.` });
    }

    return {
      columns: [
        { key: "rank", label: "Rank", format: "number", align: "right" },
        { key: "class", label: "Class" },
        { key: "students", label: "Students", format: "number", align: "right", secondary: true },
        { key: "avg", label: "Average", format: "percent", align: "right", meter: true, scale: SCORE_SCALE },
        { key: "vsSchool", label: "vs school (pts)", format: "number", align: "right", scale: { good: 0, warn: -5 } },
        { key: "passRate", label: "Pass rate", format: "percent", align: "right", scale: PASS_SCALE },
        { key: "strongest", label: "Strongest subject", secondary: true },
        { key: "weakest", label: "Weakest subject" },
      ],
      rows,
      kpis: [
        { label: "School average", value: schoolAvg === null ? "—" : `${schoolAvg}%`, signal: signalFor(schoolAvg, SCORE_SCALE) },
        { label: "Pass rate", value: passRate === null ? "—" : `${passRate}%`, signal: signalFor(passRate, PASS_SCALE) },
        { label: "Top class", value: rows[0]?.class ?? "—", hint: rows[0] ? `${rows[0].avg}% average` : undefined },
        { label: "Below average", value: below.length.toLocaleString("en-IN"), hint: `of ${plural(rows.length, "class", "classes")}`, signal: below.length ? "warn" : "good" },
      ],
      insights,
      charts: [
        {
          id: "classes",
          kind: "ranked",
          title: "Average by class",
          description: schoolAvg === null ? undefined : `School average ${schoolAvg}%`,
          format: "percent",
          max: 100,
          scale: SCORE_SCALE,
          wide: true,
          items: rows.map((r) => ({ label: r.class, value: r.avg, sublabel: `${r.passRate}% pass` })),
        },
      ],
      flagLabel: "Below school average",
      scope: [params.examId ? "Selected exam" : "All exams this academic year"],
      note: "Each subject result of each student counts once. Absent students are excluded.",
    };
  },
};

export const syllabusProgressReport: ReportDefinition = {
  key: "syllabus-progress",
  title: "Syllabus Progress",
  description: "Topics completed against where each class should be by now, with the subjects falling behind.",
  answers: ["Which subjects are behind schedule?", "Are we on pace to finish the syllabus?", "How much was covered this week?"],
  category: "Academics",
  permission: "academics.view",
  filters: [
    { name: "classId", label: "Class", type: "select", source: "classes" },
    { name: "subjectId", label: "Subject", type: "select", source: "subjects" },
    {
      name: "status",
      label: "Status",
      type: "select",
      options: [
        { value: "behind", label: "Behind" },
        { value: "ontrack", label: "On track" },
        { value: "complete", label: "Complete" },
      ],
    },
  ],
  async run({ schoolId, params, academicYearId }) {
    if (!academicYearId) return { columns: [], rows: [], note: "No academic year is set up." };
    const today = todayUtc();
    const scope = {
      schoolId,
      academicYearId,
      ...(params.classId ? { classId: params.classId } : {}),
      ...(params.subjectId ? { subjectId: params.subjectId } : {}),
    };

    const [units, recent] = await Promise.all([
      prisma.syllabusUnit.findMany({
        where: scope,
        include: { class: true, subject: true, topics: { select: { isCompleted: true } } },
      }),
      prisma.syllabusTopic.count({ where: { unit: scope, isCompleted: true, completedAt: { gte: addDaysUtc(today, -7) } } }),
    ]);

    type Agg = { class: string; order: number; subject: string; units: number; topics: number; done: number; due: number; behind: number };
    const groups = new Map<string, Agg>();
    for (const u of units) {
      const key = `${u.classId}:${u.subjectId}`;
      const g = groups.get(key) ?? { class: u.class.name, order: u.class.order, subject: u.subject.name, units: 0, topics: 0, done: 0, due: 0, behind: 0 };
      const done = u.topics.filter((t) => t.isCompleted).length;
      g.units += 1;
      g.topics += u.topics.length;
      g.done += done;
      if (u.targetDate && u.targetDate < today) {
        g.due += u.topics.length;
        if (done < u.topics.length) g.behind += 1;
      }
      groups.set(key, g);
    }

    const all = [...groups.values()]
      .map((g) => {
        const pct = percent(g.done, g.topics);
        const expected = percent(g.due, g.topics);
        const gap = pct !== null && expected !== null ? round1(pct - expected) : null;
        const status = g.topics > 0 && g.done === g.topics ? "Complete" : g.behind > 0 || (gap !== null && gap < -10) ? "Behind" : "On track";
        return {
          class: g.class,
          order: g.order,
          subject: g.subject,
          units: g.units,
          topics: g.topics,
          completed: g.done,
          pct,
          expected,
          gap,
          behind: g.behind,
          status,
          _flag: status === "Behind" ? 1 : null,
        };
      })
      .sort((a, b) => a.order - b.order || a.subject.localeCompare(b.subject));
    const statusKey = { behind: "Behind", ontrack: "On track", complete: "Complete" }[params.status ?? ""];
    const rows = statusKey ? all.filter((r) => r.status === statusKey) : all;

    const totalTopics = all.reduce((s, r) => s + r.topics, 0);
    const totalDone = all.reduce((s, r) => s + r.completed, 0);
    const totalDue = units.filter((u) => u.targetDate && u.targetDate < today).reduce((s, u) => s + u.topics.length, 0);
    const overall = percent(totalDone, totalTopics);
    const expected = percent(totalDue, totalTopics);
    const counts = { Behind: 0, "On track": 0, Complete: 0 };
    for (const r of all) counts[r.status as keyof typeof counts] += 1;

    const insights: ReportInsight[] = [];
    const worst = all.filter((r) => r.gap !== null).sort((a, b) => (a.gap ?? 0) - (b.gap ?? 0))[0];
    if (worst && (worst.gap ?? 0) < -5) {
      insights.push({
        signal: "bad",
        title: `${worst.class} ${worst.subject} is furthest behind`,
        detail: `${worst.pct}% covered but ${worst.expected}% was due by now — ${Math.abs(worst.gap!)} points short. Extra periods may be needed.`,
      });
    }
    if (counts.Behind) {
      const bySubject = new Map<string, number>();
      for (const r of all) if (r.status === "Behind") bump(bySubject, r.subject);
      const [s, n] = ranked(bySubject)[0];
      insights.push({ signal: "warn", title: `${plural(counts.Behind, "class-subject pair")} behind schedule`, detail: `${s} appears most often (${n}).` });
    } else if (all.length) {
      insights.push({ signal: "good", title: "Every subject is on schedule", detail: "No unit has passed its target date with topics left." });
    }
    if (overall !== null && expected !== null) {
      insights.push({
        signal: overall >= expected ? "good" : "warn",
        title: overall >= expected ? "The school is ahead of plan" : "The school is behind plan overall",
        detail: `${overall}% of topics covered against ${expected}% expected by today.`,
      });
    }
    insights.push({ signal: recent ? "info" : "warn", title: `${plural(recent, "topic")} completed in the last 7 days`, detail: recent ? "Recent pace of syllabus coverage." : "No topics were marked complete this week." });

    const subjectAgg = new Map<string, { done: number; topics: number }>();
    for (const r of all) {
      const s = subjectAgg.get(r.subject) ?? { done: 0, topics: 0 };
      s.done += r.completed;
      s.topics += r.topics;
      subjectAgg.set(r.subject, s);
    }

    return {
      columns: [
        { key: "class", label: "Class" },
        { key: "subject", label: "Subject" },
        { key: "units", label: "Units", format: "number", align: "right", secondary: true },
        { key: "topics", label: "Topics", format: "number", align: "right", secondary: true },
        { key: "completed", label: "Done", format: "number", align: "right" },
        { key: "pct", label: "Covered", format: "percent", align: "right", meter: true, scale: { good: 75, warn: 40 } },
        { key: "expected", label: "Due by now", format: "percent", align: "right" },
        { key: "gap", label: "Gap (pts)", format: "number", align: "right", scale: { good: 0, warn: -10 } },
        { key: "status", label: "Status", format: "badge" },
      ],
      rows,
      kpis: [
        { label: "Syllabus covered", value: overall === null ? "—" : `${overall}%`, hint: `${totalDone} of ${totalTopics} topics` },
        { label: "Due by today", value: expected === null ? "—" : `${expected}%`, hint: "From unit target dates", signal: overall !== null && expected !== null ? (overall >= expected ? "good" : "warn") : undefined },
        { label: "Behind schedule", value: counts.Behind.toLocaleString("en-IN"), signal: counts.Behind ? "bad" : "good", hint: "Class-subject pairs" },
        { label: "Done this week", value: recent.toLocaleString("en-IN"), hint: "Topics in the last 7 days" },
      ],
      insights,
      charts: [
        {
          id: "subjects",
          kind: "ranked",
          title: "Coverage by subject",
          description: "Lowest first",
          format: "percent",
          max: 100,
          scale: { good: 75, warn: 40 },
          items: [...subjectAgg.entries()]
            .map(([label, s]) => ({ label, value: percent(s.done, s.topics) ?? 0, sublabel: `${s.done}/${s.topics}` }))
            .sort((a, b) => a.value - b.value)
            .slice(0, 12),
        },
        {
          id: "status",
          kind: "segments",
          title: "Schedule status",
          unit: "class-subject pair",
          items: [
            { label: "Complete", value: counts.Complete, signal: "good" },
            { label: "On track", value: counts["On track"], signal: "info" },
            { label: "Behind", value: counts.Behind, signal: "bad" },
          ],
        },
      ],
      flagLabel: "Behind only",
      scope: [`As of ${longDay(today)}`, "Current academic year"],
      note: "“Due by now” counts topics in units whose target date has passed. A pair is behind when such a unit still has open topics, or coverage trails the plan by more than 10 points.",
    };
  },
};
