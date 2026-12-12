/**
 * Library and lab demo data: 100 books in 14 sections, loans (some overdue,
 * some with fines), 6 labs with equipment and a month of session bookings.
 *
 * Used by the full demo seed and, on its own, to top up an already-seeded
 * Demo School:  npm run db:seed:library
 *
 * Safe to re-run: sections, books and labs that already exist are left alone,
 * and loans / bookings are only added the first time.
 */
import type { LabType, Prisma, PrismaClient } from "@prisma/client";

type Db = Prisma.TransactionClient | PrismaClient;

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const now = new Date();
const TODAY = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const day = (offset: number) => new Date(TODAY.getTime() + offset * 86_400_000);

/** A well-formed ISBN-13 (Indian 978-93 prefix) with a correct check digit. */
function isbn13(n: number) {
  const body = `97893${String(80000000 + n * 7351).slice(-7)}`;
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

// [section, location, books: [title, author]]
const CATALOGUE: [string, string, [string, string][]][] = [
  ["Fiction", "Ground floor, racks 1–2", [
    ["The Jungle Book", "Rudyard Kipling"], ["Treasure Island", "Robert Louis Stevenson"], ["Alice's Adventures in Wonderland", "Lewis Carroll"],
    ["Charlotte's Web", "E. B. White"], ["Matilda", "Roald Dahl"], ["Charlie and the Chocolate Factory", "Roald Dahl"],
    ["The Secret Garden", "Frances Hodgson Burnett"], ["Black Beauty", "Anna Sewell"], ["Little Women", "Louisa May Alcott"],
    ["The Adventures of Tom Sawyer", "Mark Twain"],
  ]],
  ["Indian Writing", "Ground floor, rack 3", [
    ["Malgudi Days", "R. K. Narayan"], ["Swami and Friends", "R. K. Narayan"], ["The Room on the Roof", "Ruskin Bond"],
    ["The Blue Umbrella", "Ruskin Bond"], ["Rusty Runs Away", "Ruskin Bond"], ["Grandma's Bag of Stories", "Sudha Murty"],
    ["How I Taught My Grandmother to Read", "Sudha Murty"], ["The Magic Drum and Other Favourite Stories", "Sudha Murty"],
    ["Panchatantra", "Vishnu Sharma"],
  ]],
  ["Hindi Sahitya", "Ground floor, rack 4", [
    ["Godaan", "Munshi Premchand"], ["Idgah aur Anya Kahaniyan", "Munshi Premchand"], ["Nirmala", "Munshi Premchand"],
    ["Panch Parmeshwar", "Munshi Premchand"], ["Madhushala", "Harivansh Rai Bachchan"], ["Rashmirathi", "Ramdhari Singh Dinkar"],
    ["Gunahon Ka Devta", "Dharamvir Bharati"], ["Akbar Birbal ki Kahaniyan", "Various"],
  ]],
  ["Biography", "Ground floor, rack 5", [
    ["Wings of Fire", "A. P. J. Abdul Kalam"], ["The Story of My Experiments with Truth", "M. K. Gandhi"], ["The Diary of a Young Girl", "Anne Frank"],
    ["Playing It My Way", "Sachin Tendulkar"], ["I Am Malala", "Malala Yousafzai"], ["The Story of My Life", "Helen Keller"],
    ["Long Walk to Freedom", "Nelson Mandela"], ["Ignited Minds", "A. P. J. Abdul Kalam"],
  ]],
  ["Reference", "First floor, near the reading tables", [
    ["Oxford Advanced Learner's Dictionary", "Oxford University Press"], ["Oxford Student Atlas for India", "Oxford University Press"],
    ["The Oxford Hindi-English Dictionary", "R. S. McGregor"], ["Manorama Year Book", "Malayala Manorama"],
    ["Children's Encyclopedia of India", "Pegasus"], ["Roget's Thesaurus", "Peter Mark Roget"],
    ["High School English Grammar and Composition", "P. C. Wren & H. Martin"],
  ]],
  ["General Science", "First floor, rack 6", [
    ["A Brief History of Time", "Stephen Hawking"], ["Surely You're Joking, Mr. Feynman!", "Richard P. Feynman"],
    ["The Way Things Work Now", "David Macaulay"], ["Cosmos", "Carl Sagan"], ["My First Book of Space", "DK"], ["Science Encyclopedia", "DK"],
  ]],
  ["Physics", "First floor, rack 7", [
    ["Concepts of Physics Vol. 1", "H. C. Verma"], ["Concepts of Physics Vol. 2", "H. C. Verma"], ["Physics Part I, Class 11", "NCERT"],
    ["Physics Part I, Class 12", "NCERT"], ["Fundamentals of Physics", "Halliday, Resnick & Walker"], ["Problems in General Physics", "I. E. Irodov"],
    ["Physics for Class 9", "Lakhmir Singh & Manjit Kaur"], ["Physics for Class 10", "Lakhmir Singh & Manjit Kaur"], ["Six Easy Pieces", "Richard P. Feynman"],
  ]],
  ["Chemistry", "First floor, rack 8", [
    ["Chemistry Part I, Class 11", "NCERT"], ["Chemistry Part I, Class 12", "NCERT"], ["Modern's abc of Chemistry, Class 12", "S. P. Jauhar"],
    ["Pradeep's New Course Chemistry, Class 11", "S. C. Kheterpal"], ["Chemistry for Class 10", "Lakhmir Singh & Manjit Kaur"],
    ["Organic Chemistry", "Morrison & Boyd"], ["Physical Chemistry", "O. P. Tandon"],
  ]],
  ["Biology", "First floor, rack 9", [
    ["Biology, Class 11", "NCERT"], ["Biology, Class 12", "NCERT"], ["Trueman's Elementary Biology Vol. 1", "K. N. Bhatia"],
    ["Biology for Class 9", "Lakhmir Singh & Manjit Kaur"], ["The Selfish Gene", "Richard Dawkins"], ["On the Origin of Species", "Charles Darwin"],
    ["Human Body", "DK"],
  ]],
  ["Mathematics", "First floor, rack 10", [
    ["Mathematics, Class 9", "NCERT"], ["Mathematics, Class 10", "NCERT"], ["Mathematics for Class 10", "R. D. Sharma"],
    ["Mathematics for Class 12 Vol. 1", "R. D. Sharma"], ["Secondary School Mathematics for Class 9", "R. S. Aggarwal"],
    ["Vedic Mathematics", "Bharati Krishna Tirtha"], ["The Man Who Knew Infinity", "Robert Kanigel"], ["Math-Magic, Class 4", "NCERT"],
  ]],
  ["History & Civics", "First floor, rack 11", [
    ["The Discovery of India", "Jawaharlal Nehru"], ["India After Gandhi", "Ramachandra Guha"],
    ["India and the Contemporary World II, Class 10", "NCERT"], ["Themes in Indian History Part I", "NCERT"],
    ["Freedom at Midnight", "Larry Collins & Dominique Lapierre"], ["Our Constitution", "Subhash C. Kashyap"], ["India's Ancient Past", "R. S. Sharma"],
  ]],
  ["Geography", "First floor, rack 12", [
    ["Contemporary India II, Class 10", "NCERT"], ["Fundamentals of Physical Geography, Class 11", "NCERT"],
    ["Certificate Physical and Human Geography", "Goh Cheng Leong"], ["Oxford School Atlas", "Oxford University Press"],
    ["India: A Comprehensive Geography", "D. R. Khullar"],
  ]],
  ["Computer Science", "Computer lab corridor", [
    ["Computer Science with Python, Class 12", "Sumita Arora"], ["Computer Science with Python, Class 11", "Sumita Arora"],
    ["Let Us C", "Yashavant Kanetkar"], ["Head First Python", "Paul Barry"], ["Hello World! Computer Programming for Kids", "Warren Sande"],
  ]],
  ["Comics & Picture Books", "Junior corner", [
    ["Amar Chitra Katha: Shivaji", "Anant Pai"], ["Amar Chitra Katha: Tenali Raman", "Anant Pai"], ["Tinkle Digest", "Tinkle"],
    ["Chacha Chaudhary", "Pran"],
  ]],
];

/** Reading level (grade range) of each section; null = every class (e.g. dictionaries). */
const SECTION_LEVELS: Record<string, [number, number] | null> = {
  Fiction: [3, 8],
  "Indian Writing": [2, 7],
  "Hindi Sahitya": [6, 12],
  Biography: [6, 12],
  Reference: null,
  "General Science": [6, 12],
  Physics: [9, 12],
  Chemistry: [9, 12],
  Biology: [9, 12],
  Mathematics: [6, 10],
  "History & Civics": [9, 12],
  Geography: [9, 12],
  "Computer Science": [9, 12],
  "Comics & Picture Books": [1, 4],
};

/** Titles whose level differs from their section's. */
const TITLE_LEVELS: Record<string, [number, number]> = {
  Panchatantra: [1, 4],
  "Akbar Birbal ki Kahaniyan": [2, 5],
  "Idgah aur Anya Kahaniyan": [5, 8],
  "My First Book of Space": [1, 4],
  "Human Body": [4, 8],
  "The Man Who Knew Infinity": [9, 12],
  "Let Us C": [11, 12],
  "Hello World! Computer Programming for Kids": [5, 8],
  "Physics for Class 9": [9, 9],
  "Physics for Class 10": [10, 10],
  "Chemistry for Class 10": [10, 10],
  "Biology for Class 9": [9, 9],
  "Concepts of Physics Vol. 1": [11, 12],
  "Concepts of Physics Vol. 2": [11, 12],
  "Mathematics for Class 12 Vol. 1": [12, 12],
};

function levelOf(section: string, title: string): [number, number] | null {
  const own = TITLE_LEVELS[title];
  if (own) return own;
  const classNo = /Class (\d+)/.exec(title);
  if (classNo) return [Number(classNo[1]), Number(classNo[1])];
  return SECTION_LEVELS[section] ?? null;
}

/**
 * The school's classes a level covers. When the school has none in that range
 * (e.g. a Class 1–5 school and a Class 11 textbook) the nearest class is used,
 * so every graded book still names a class.
 */
function classesFor(level: [number, number] | null, schoolClasses: { id: string; grade: number }[]) {
  if (!level || schoolClasses.length === 0) return [];
  const inRange = schoolClasses.filter((c) => c.grade >= level[0] && c.grade <= level[1]);
  if (inRange.length) return inRange.map((c) => c.id);
  const distance = (c: { grade: number }) => (c.grade < level[0] ? level[0] - c.grade : c.grade - level[1]);
  return [[...schoolClasses].sort((a, b) => distance(a) - distance(b))[0].id];
}

const PUBLISHERS: Record<string, string> = {
  NCERT: "NCERT",
  "H. C. Verma": "Bharati Bhawan",
  "Lakhmir Singh & Manjit Kaur": "S. Chand",
  "R. D. Sharma": "Dhanpat Rai",
  "Sumita Arora": "Dhanpat Rai",
  "Ruskin Bond": "Penguin India",
  "Sudha Murty": "Puffin India",
  "R. K. Narayan": "Indian Thought Publications",
  DK: "Dorling Kindersley",
  "Anant Pai": "Amar Chitra Katha",
};

type LabDef = { name: string; type: LabType; location: string; capacity: number; inCharge: "assistant" | "science" | "computer"; purposes: string[]; items: [string, number, number][] };

const LABS: LabDef[] = [
  {
    name: "Computer Lab", type: "COMPUTER", location: "Block A, 1st floor", capacity: 40, inCharge: "assistant",
    purposes: ["Python practical", "MS Excel practice", "Typing practice", "Scratch programming", "Internet safety session"],
    items: [["Desktop computer", 40, 3], ["Projector", 1, 0], ["Interactive smart board", 1, 0], ["Network switch", 2, 0], ["UPS", 6, 1], ["Laser printer", 1, 1], ["Headphones", 40, 5], ["Webcam", 4, 0]],
  },
  {
    name: "Physics Lab", type: "PHYSICS", location: "Block B, ground floor", capacity: 30, inCharge: "science",
    purposes: ["Ohm's law practical", "Simple pendulum experiment", "Refraction through a prism", "Vernier calliper practice", "Focal length of a convex lens"],
    items: [["Vernier calliper", 20, 2], ["Screw gauge", 20, 1], ["Metre bridge", 8, 0], ["Potentiometer", 6, 1], ["Ammeter", 15, 2], ["Voltmeter", 15, 1], ["Rheostat", 10, 0], ["Convex lens set", 12, 0], ["Glass prism", 12, 1], ["Spring balance", 15, 0], ["Simple pendulum set", 10, 0], ["Galvanometer", 8, 1]],
  },
  {
    name: "Chemistry Lab", type: "CHEMISTRY", location: "Block B, 1st floor", capacity: 30, inCharge: "assistant",
    purposes: ["Salt analysis", "Titration practical", "pH testing with indicators", "Preparation of soap", "Chemical reactions demo"],
    items: [["Test tube", 200, 18], ["Test tube stand", 30, 0], ["Bunsen burner", 20, 2], ["Beaker 250 ml", 60, 6], ["Conical flask", 40, 3], ["Burette", 25, 2], ["Pipette", 25, 1], ["Fume hood", 2, 0], ["Digital weighing balance", 4, 1], ["Fire extinguisher", 3, 0], ["Safety goggles", 40, 4]],
  },
  {
    name: "Biology Lab", type: "BIOLOGY", location: "Block B, 1st floor", capacity: 30, inCharge: "science",
    purposes: ["Onion peel slide preparation", "Study of stomata", "Microscope handling", "Human heart model study", "Seed germination"],
    items: [["Compound microscope", 20, 2], ["Dissecting microscope", 6, 0], ["Prepared slide set", 10, 0], ["Human skeleton model", 1, 0], ["Human heart model", 2, 0], ["Dissection kit", 20, 3], ["Petri dish", 60, 5], ["Specimen jar", 40, 0]],
  },
  {
    name: "Language Lab", type: "LANGUAGE", location: "Block A, 2nd floor", capacity: 30, inCharge: "assistant",
    purposes: ["English listening practice", "Pronunciation drill", "Hindi recitation", "Spoken English"],
    items: [["Headset with mic", 30, 3], ["Teacher console", 1, 0], ["Language software licence", 30, 0]],
  },
  {
    name: "Robotics & STEM Lab", type: "OTHER", location: "Block A, ground floor", capacity: 24, inCharge: "computer",
    purposes: ["Arduino basics", "Line-following robot", "3D printing demo", "Science fair project work"],
    items: [["Arduino starter kit", 15, 1], ["Robotics kit", 10, 2], ["3D printer", 1, 0], ["Soldering station", 4, 0], ["Multimeter", 10, 1]],
  },
];

const PERIODS = ["08:00", "08:45", "09:30", "10:30", "11:15", "12:00", "13:00", "13:45"];
const plus40 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const total = h * 60 + m + 40;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

/** Finds or creates a demo login for a role (librarian / lab assistant). */
async function ensureRoleStaff(
  db: Db,
  schoolId: string,
  role: "LIBRARIAN" | "LAB_ASSISTANT",
  person: { first: string; last: string; employeeId: string; designation: string; gender: "MALE" | "FEMALE" },
  opts: { passwordHash: string; emailDomain: string }
) {
  const existing = await db.staff.findFirst({ where: { schoolId, user: { role } }, select: { id: true, userId: true } });
  if (existing) return { ...existing, created: false };
  const email = `${person.first}.${person.last}@${opts.emailDomain}`.toLowerCase();
  if (await db.user.findUnique({ where: { email } })) return null;
  if (await db.staff.findFirst({ where: { schoolId, employeeId: person.employeeId } })) return null;
  const dept = await db.department.findFirst({ where: { schoolId, name: "Academics" }, select: { id: true } });
  const user = await db.user.create({ data: { schoolId, email, passwordHash: opts.passwordHash, role, mustChangePassword: false } });
  const staff = await db.staff.create({
    data: {
      schoolId, userId: user.id, employeeId: person.employeeId, firstName: person.first, lastName: person.last, gender: person.gender,
      designation: person.designation, departmentId: dept?.id ?? null, email, joiningDate: day(-400),
    },
  });
  return { id: staff.id, userId: user.id, created: true };
}

export async function seedLibraryAndLabs(db: Db, schoolId: string, opts: { passwordHash: string; emailDomain: string }) {
  const rand = mulberry32(20261011);
  const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];

  // --- People ------------------------------------------------------------------
  const librarian = await ensureRoleStaff(db, schoolId, "LIBRARIAN", { first: "Lata", last: "Deshmukh", employeeId: "DS-LIB01", designation: "Librarian", gender: "FEMALE" }, opts);
  const assistant = await ensureRoleStaff(db, schoolId, "LAB_ASSISTANT", { first: "Manish", last: "Pawar", employeeId: "DS-LAB01", designation: "Lab Assistant", gender: "MALE" }, opts);
  const teachers = await db.staff.findMany({
    where: { schoolId, employmentStatus: "ACTIVE", user: { role: "TEACHER" } },
    select: { id: true, userId: true, subjects: { select: { subject: { select: { name: true } } } } },
    orderBy: { employeeId: "asc" },
  });
  const teaches = (word: string) => teachers.filter((t) => t.subjects.some((s) => s.subject.name.toLowerCase().includes(word)));
  const science = teaches("science").filter((t) => !teaches("computer").includes(t));
  const computer = teaches("computer");

  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { libraryFinePerDay: true } });
  if (Number(school.libraryFinePerDay) === 0) {
    await db.school.update({ where: { id: schoolId }, data: { libraryLoanDays: 14, libraryFinePerDay: 2 } });
  }

  // --- Sections & books -----------------------------------------------------------
  const existingSections = await db.librarySection.findMany({ where: { schoolId }, select: { id: true, name: true } });
  const sectionId = new Map(existingSections.map((s) => [s.name.toLowerCase(), s.id]));
  let sectionsCreated = 0;
  for (const [name, location] of CATALOGUE) {
    if (sectionId.has(name.toLowerCase())) continue;
    const s = await db.librarySection.create({ data: { schoolId, name, location } });
    sectionId.set(name.toLowerCase(), s.id);
    sectionsCreated++;
  }

  const existingBooks = await db.libraryBook.findMany({ where: { schoolId }, select: { title: true, author: true } });
  const have = new Set(existingBooks.map((b) => `${b.title}|${b.author}`.toLowerCase()));
  const bookRows: Prisma.LibraryBookCreateManyInput[] = [];
  let n = 0;
  CATALOGUE.forEach(([section, , books], si) => {
    books.forEach(([title, author], bi) => {
      n++;
      if (have.has(`${title}|${author}`.toLowerCase())) return;
      const textbook = author === "NCERT" || /Class \d+|Vol\. \d/.test(title);
      bookRows.push({
        schoolId, title, author, isbn: isbn13(n), publisher: PUBLISHERS[author] ?? null,
        sectionId: sectionId.get(section.toLowerCase()), shelf: `R${si + 1}-S${(bi % 4) + 1}`,
        totalCopies: textbook ? randInt(4, 8) : section === "Reference" ? randInt(1, 2) : randInt(1, 4),
      });
    });
  });
  if (bookRows.length) await db.libraryBook.createMany({ data: bookRows, skipDuplicates: true });

  // Tag catalogue books with their classes (only books that have none yet).
  const schoolClasses = (await db.schoolClass.findMany({ where: { schoolId }, select: { id: true, name: true } }))
    .map((c) => ({ id: c.id, grade: Number(/(\d+)/.exec(c.name)?.[1] ?? NaN) }))
    .filter((c) => Number.isFinite(c.grade));
  const untagged = await db.libraryBook.findMany({ where: { schoolId, classes: { none: {} } }, select: { id: true, title: true, author: true } });
  const sectionOfBook = new Map(CATALOGUE.flatMap(([section, , books]) => books.map(([title, author]) => [`${title}|${author}`.toLowerCase(), section] as const)));
  let booksTagged = 0;
  for (const book of untagged) {
    const section = sectionOfBook.get(`${book.title}|${book.author}`.toLowerCase());
    if (!section) continue;
    const ids = classesFor(levelOf(section, book.title), schoolClasses);
    if (ids.length === 0) continue;
    await db.libraryBook.update({ where: { id: book.id }, data: { classes: { connect: ids.map((id) => ({ id })) } } });
    booksTagged++;
  }

  // --- Loans (first run only) ---------------------------------------------------------
  let loansCreated = 0;
  if ((await db.libraryLoan.count({ where: { schoolId } })) === 0) {
    const [books, students, staff] = await Promise.all([
      db.libraryBook.findMany({ where: { schoolId }, select: { id: true, totalCopies: true } }),
      db.student.findMany({ where: { schoolId, status: "ACTIVE" }, select: { id: true }, orderBy: { admissionNumber: "asc" } }),
      db.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE", user: { role: { in: ["TEACHER", "PRINCIPAL", "VICE_PRINCIPAL"] } } }, select: { id: true } }),
    ]);
    const issuer = librarian?.userId ?? null;
    const out = new Map<string, number>();
    const holds = new Set<string>();
    const loans: Prisma.LibraryLoanCreateManyInput[] = [];
    const lend = (borrower: { studentId?: string; staffId?: string }, kind: "open" | "overdue" | "returned" | "late" | "lost") => {
      for (let tries = 0; tries < 10; tries++) {
        const book = pick(books);
        const key = `${book.id}:${borrower.studentId ?? borrower.staffId}`;
        const isOpen = kind === "open" || kind === "overdue";
        if (holds.has(key) || (isOpen && (out.get(book.id) ?? 0) >= book.totalCopies)) continue;
        const issuedAgo = kind === "overdue" ? randInt(18, 35) : kind === "open" ? randInt(0, 12) : randInt(20, 80);
        const issuedOn = day(-issuedAgo);
        const dueOn = day(-issuedAgo + 14);
        const lateDays = kind === "late" ? randInt(2, 9) : 0;
        const returnedOn = kind === "returned" ? day(-issuedAgo + randInt(5, 14)) : kind === "late" ? day(-issuedAgo + 14 + lateDays) : kind === "lost" ? day(-issuedAgo + 20) : null;
        const fine = kind === "late" ? lateDays * 2 : kind === "lost" ? 350 : 0;
        loans.push({
          schoolId, bookId: book.id, ...borrower, issuedOn, dueOn, returnedOn, issuedById: issuer,
          status: isOpen ? "ISSUED" : kind === "lost" ? "LOST" : "RETURNED",
          fineAmount: fine, finePaid: fine > 0 && rand() < 0.5,
        });
        if (isOpen) {
          out.set(book.id, (out.get(book.id) ?? 0) + 1);
          holds.add(key);
        }
        return;
      }
    };
    students.slice(0, 30).forEach((s, i) => lend({ studentId: s.id }, i < 8 ? "overdue" : "open"));
    students.slice(10, 70).forEach((s, i) => lend({ studentId: s.id }, i % 6 === 0 ? "late" : "returned"));
    students.slice(70, 72).forEach((s) => lend({ studentId: s.id }, "lost"));
    staff.slice(0, 6).forEach((s, i) => lend({ staffId: s.id }, i === 0 ? "overdue" : "open"));
    await db.libraryLoan.createMany({ data: loans });
    loansCreated = loans.length;
  }

  // --- Labs ----------------------------------------------------------------------------------
  const sections = await db.section.findMany({ where: { schoolId }, select: { id: true } });
  const existingLabs = new Set((await db.lab.findMany({ where: { schoolId }, select: { name: true } })).map((l) => l.name.toLowerCase()));
  const bookers = teachers.length ? teachers : [];
  let labsCreated = 0;
  let equipmentCreated = 0;
  let bookingsCreated = 0;

  for (const def of LABS) {
    if (existingLabs.has(def.name.toLowerCase())) continue;
    const inCharge =
      def.inCharge === "assistant" ? assistant?.id : def.inCharge === "science" ? (def.type === "PHYSICS" ? science[0] : (science[1] ?? science[0]))?.id : (computer[0]?.id ?? assistant?.id);
    const lab = await db.lab.create({
      data: { schoolId, name: def.name, type: def.type, location: def.location, capacity: def.capacity, inChargeId: inCharge ?? null, notes: def.type === "CHEMISTRY" ? "Goggles and aprons are compulsory. Report any spill to the lab assistant." : null },
    });
    labsCreated++;
    await db.labEquipment.createMany({
      data: def.items.map(([name, quantity, damagedQuantity]) => ({ schoolId, labId: lab.id, name, quantity, damagedQuantity, lastCheckedOn: day(-randInt(3, 75)) })),
    });
    equipmentCreated += def.items.length;

    // A month of past sessions plus the next ten days; no Sundays, no clashes.
    const bookings: Prisma.LabBookingCreateManyInput[] = [];
    const subjectBookers = def.type === "COMPUTER" || def.type === "OTHER" ? computer : def.type === "LANGUAGE" ? bookers : science;
    const people = subjectBookers.length ? subjectBookers : bookers;
    for (let offset = -30; offset <= 10; offset++) {
      const date = day(offset);
      if (date.getUTCDay() === 0) continue;
      const count = def.type === "LANGUAGE" ? randInt(0, 1) : randInt(0, 3);
      const slots = [...PERIODS].sort(() => rand() - 0.5).slice(0, count).sort();
      for (const start of slots) {
        bookings.push({
          schoolId, labId: lab.id, date, startTime: start, endTime: plus40(start),
          sectionId: sections.length ? pick(sections).id : null, purpose: pick(def.purposes),
          bookedById: people.length ? pick(people).userId : (assistant?.userId ?? null),
        });
      }
    }
    if (bookings.length) await db.labBooking.createMany({ data: bookings });
    bookingsCreated += bookings.length;
  }

  return {
    librarianCreated: !!librarian?.created,
    labAssistantCreated: !!assistant?.created,
    sections: sectionsCreated,
    books: bookRows.length,
    booksTagged,
    loans: loansCreated,
    labs: labsCreated,
    equipment: equipmentCreated,
    labBookings: bookingsCreated,
  };
}
