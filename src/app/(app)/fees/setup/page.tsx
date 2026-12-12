import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FeeCategoriesPanel } from "@/components/fees/fee-categories-panel";
import { FeeConcessionsPanel } from "@/components/fees/fee-concessions-panel";
import { LateFeeRulesPanel } from "@/components/fees/late-fee-rules-panel";
import { FeeStructureForm } from "@/components/fees/fee-structure-form";
import { FeeStructuresList } from "@/components/fees/fee-structures-list";
import { Wallet } from "lucide-react";

export default async function FeeSetupPage() {
  const session = await requirePermission("fees.manage");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const [categories, concessions, lateFeeRules, structures, classes, academicYears] = await Promise.all([
    prisma.feeCategory.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.feeConcession.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.lateFeeRule.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.feeStructure.findMany({
      where: { schoolId },
      include: { class: true, academicYear: true, items: { include: { feeCategory: true }, orderBy: { dueDate: "asc" } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" } }),
    prisma.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "desc" } }),
  ]);

  return (
    <div>
      <PageHeader icon={Wallet} tone="emerald" title="Fee Setup" description="Configure fee categories, structures, concessions and late fee rules." />

      <Tabs defaultValue="structures">
        <TabsList className="flex-wrap">
          <TabsTrigger value="structures">Fee Structures</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="concessions">Concessions</TabsTrigger>
          <TabsTrigger value="lateFees">Late Fee Rules</TabsTrigger>
        </TabsList>

        <TabsContent value="structures" className="space-y-4">
          <div className="flex justify-end">
            <FeeStructureForm
              classes={classes.map((c) => ({ id: c.id, name: c.name }))}
              academicYears={academicYears.map((y) => ({ id: y.id, name: y.name }))}
              categories={categories.filter((c) => c.isActive).map((c) => ({ id: c.id, name: c.name }))}
            />
          </div>
          <FeeStructuresList
            structures={structures.map((s) => ({
              id: s.id,
              name: s.name,
              className: s.class.name,
              academicYearName: s.academicYear.name,
              items: s.items.map((item) => ({
                id: item.id,
                feeCategoryId: item.feeCategoryId,
                feeCategoryName: item.feeCategory.name,
                installmentLabel: item.installmentLabel,
                amount: Number(item.amount),
                dueDate: item.dueDate.toLocaleDateString("en-IN"),
                dueDateIso: item.dueDate.toISOString().slice(0, 10),
              })),
            }))}
            categories={categories.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive }))}
          />
        </TabsContent>

        <TabsContent value="categories">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Fee Categories</CardTitle>
            </CardHeader>
            <CardContent>
              <FeeCategoriesPanel categories={categories.map((c) => ({ id: c.id, name: c.name, description: c.description, isActive: c.isActive }))} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="concessions">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Discounts & Scholarships</CardTitle>
            </CardHeader>
            <CardContent>
              <FeeConcessionsPanel
                concessions={concessions.map((c) => ({
                  id: c.id,
                  name: c.name,
                  type: c.type,
                  valueType: c.valueType,
                  value: Number(c.value),
                  description: c.description,
                  isActive: c.isActive,
                }))}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="lateFees">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Late Fee Rules</CardTitle>
            </CardHeader>
            <CardContent>
              <LateFeeRulesPanel
                rules={lateFeeRules.map((r) => ({
                  id: r.id,
                  name: r.name,
                  gracePeriodDays: r.gracePeriodDays,
                  valueType: r.valueType,
                  value: Number(r.value),
                  isActive: r.isActive,
                }))}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
