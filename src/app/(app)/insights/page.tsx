import { requirePermission } from "@/lib/auth/guard";
import { getExecutiveDashboardData } from "@/lib/dashboard/executive";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { PageHeader } from "@/components/shared/page-header";
import { StudentsSection } from "@/components/dashboard/executive/students-section";
import { TeachersSection } from "@/components/dashboard/executive/teachers-section";
import { AcademicsSection } from "@/components/dashboard/executive/academics-section";
import { FinanceSection } from "@/components/dashboard/executive/finance-section";
import { NoticesSection } from "@/components/dashboard/executive/notices-section";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, Gauge } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 font-heading text-lg font-semibold tracking-tight">{children}</h2>;
}

export default async function InsightsPage() {
  const session = await requirePermission("dashboard.principal");
  if (!session.schoolId) return null;

  const data = await getExecutiveDashboardData(session.schoolId);

  return (
    <div>
      <PageHeader
        title="School Insights"
        description="Trends across attendance, academics, finance and staffing. For today’s numbers and to-dos, use the Dashboard."
        icon={Gauge}
        tone="violet"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard">
              Today’s view <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        }
      />

      <div className="space-y-8">
        <section>
          <SectionTitle>Attendance & Students</SectionTitle>
          <StudentsSection data={data.students} />
        </section>
        <section>
          <SectionTitle>Teachers</SectionTitle>
          <TeachersSection data={data.teachers} />
        </section>
        <section>
          <SectionTitle>Academics</SectionTitle>
          <AcademicsSection data={data.academics} />
        </section>
        <section>
          <SectionTitle>Finance</SectionTitle>
          <FinanceSection data={data.finance} />
        </section>
        <section>
          <SectionTitle>Notices</SectionTitle>
          <NoticesSection notices={data.notices} />
        </section>
      </div>
      <AutoRefresh />
    </div>
  );
}
