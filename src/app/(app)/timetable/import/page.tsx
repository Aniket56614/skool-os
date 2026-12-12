import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/shared/page-header";
import { TimetableImport } from "@/components/timetable/timetable-import";
import { CalendarClock } from "lucide-react";

export default async function TimetableImportPage() {
  await requirePermission("timetable.manage");
  return (
    <div>
      <PageHeader icon={CalendarClock} title="Import Timetable" description="Bring in a timetable you already run, from one Excel file." />
      <TimetableImport />
    </div>
  );
}
