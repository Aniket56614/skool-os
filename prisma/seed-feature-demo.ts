/** Local demo data for the three feature walkthroughs. Refuses every hosted database. */
import { PrismaClient } from "@prisma/client";
const url = new URL(process.env.DATABASE_URL ?? "");
if (url.hostname !== "127.0.0.1" || url.pathname !== "/skool_demo") throw new Error("Feature demo seeding is restricted to the isolated local skool_demo database.");
const prisma = new PrismaClient();
async function main() {
  const school = await prisma.school.findUniqueOrThrow({ where: { slug: "demo-school" } });
  const creator = await prisma.user.findFirstOrThrow({ where: { schoolId: school.id, email: "meera.kapoor@demo-school.local" } });
  const schoolClass = await prisma.schoolClass.findFirstOrThrow({ where: { schoolId: school.id }, orderBy: { order: "asc" } });
  const subject = await prisma.subject.findFirstOrThrow({ where: { schoolId: school.id }, orderBy: { name: "asc" } });
  if (!await prisma.questionBankItem.count({ where: { schoolId: school.id } })) {
    const samples = [
      { text: "Name one device used to type letters into a computer.", answer: "A keyboard.", chapter: "Computer basics", difficulty: "Easy", marks: 1 },
      { text: "What do we use a computer mouse for?", answer: "To move the pointer, point to items and select them.", chapter: "Computer basics", difficulty: "Easy", marks: 1 },
      { text: "Name two places where computers are used.", answer: "For example: a school and a hospital. Accept other correct examples.", chapter: "Computers around us", difficulty: "Medium", marks: 2 },
      { text: "Describe one way to take care of a computer.", answer: "For example: keep food and liquids away, use clean hands, or shut it down correctly.", chapter: "Computer care", difficulty: "Medium", marks: 2 },
      { text: "Explain how a monitor and a keyboard do different jobs.", answer: "A monitor displays information; a keyboard lets us enter letters and numbers.", chapter: "Computer basics", difficulty: "Hard", marks: 3 },
    ];
    for (const sample of samples) await prisma.questionBankItem.create({ data: { ...sample, schoolId: school.id, classId: schoolClass.id, subjectId: subject.id, createdById: creator.id } });
  }
  console.log(`Feature sample questions ready for ${schoolClass.name} · ${subject.name}.`);
  console.log(`Demo school plan: ${school.plan}. Use the principal account to explore all three features.`);
}
main().finally(() => prisma.$disconnect());
