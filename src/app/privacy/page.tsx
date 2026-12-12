import { LegalPage, type LegalSection } from "@/components/landing/legal-page";

export const metadata = { title: "Privacy Policy" };

const CONTACT_EMAIL = "ayushsinghrajput9801@gmail.com";

const SECTIONS: LegalSection[] = [
  {
    id: "responsibility",
    title: "Who is responsible for your information",
    content: (
      <p>
        Each school decides what information it puts into Skool OS and who in the school can see it. The school is
        responsible for that information. Skool OS stores and processes it on the school&apos;s behalf, only to provide
        the service. If you are a parent, student or member of staff, your school is usually the right first contact for
        questions about your records.
      </p>
    ),
  },
  {
    id: "what-we-hold",
    title: "What we hold",
    content: (
      <ul>
        <li><strong>Account details:</strong> name, email address, phone number and role. Passwords are stored only as a secure hash, never in readable form.</li>
        <li><strong>Student records</strong> entered by the school, such as name, date of birth, class, address, blood group, emergency contacts and guardian details.</li>
        <li><strong>Staff records</strong> entered by the school, such as employment details, attendance, leave and payroll.</li>
        <li><strong>School activity:</strong> attendance, fees, payments and receipts, exam marks, homework, notices, messages, conduct notes and files people upload.</li>
        <li><strong>Bus location:</strong> when a driver runs a trip, the bus&apos;s GPS position is recorded so parents and the school can follow it.</li>
        <li><strong>Trial and demo requests:</strong> the details you send us when you ask for a trial or demo.</li>
        <li><strong>Activity records:</strong> an audit log of who created, changed or deleted records, kept for the school&apos;s security.</li>
      </ul>
    ),
  },
  {
    id: "how-used",
    title: "How it is used",
    content: (
      <>
        <ul>
          <li>To run the service your school has signed up for, including the screens each role sees.</li>
          <li>To send notifications, such as fee reminders, notices and alerts, by email, WhatsApp or SMS where the school has turned them on.</li>
          <li>To answer questions asked of the AI assistant, using only what the person asking is allowed to see.</li>
          <li>To provide support, keep the service secure and fix problems.</li>
        </ul>
        <p>We do not sell personal information, and we do not use it for advertising.</p>
      </>
    ),
  },
  {
    id: "who-can-see",
    title: "Who can see it",
    content: (
      <p>
        Inside a school, access depends on each person&apos;s role: for example, a parent sees only their own children,
        and a teacher sees their own classes. Each school&apos;s data is kept separate from every other school&apos;s.
        Skool OS staff access a school&apos;s account only when needed to provide support or keep the service running.
      </p>
    ),
  },
  {
    id: "providers",
    title: "Services we rely on",
    content: (
      <>
        <p>Skool OS uses trusted providers to run parts of the service. They process information only to provide their part of it:</p>
        <ul>
          <li><strong>Hosting and database</strong> providers, which store the service and its data.</li>
          <li><strong>Google Gemini</strong>, which powers the AI assistant for schools that use it.</li>
          <li><strong>UploadThing</strong>, which stores files people upload.</li>
          <li><strong>Twilio</strong>, which delivers WhatsApp and SMS messages a school sends.</li>
          <li><strong>Razorpay</strong>, which processes online fee payments for schools that turn them on. Card and bank details go to Razorpay, not to Skool OS.</li>
          <li><strong>An email provider</strong>, which delivers sign-in and notification emails.</li>
          <li><strong>Sentry</strong>, which reports software errors. It is set up not to collect IP addresses, cookies or request contents, and does not record screen sessions.</li>
        </ul>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    content: <p>Skool OS uses one essential cookie to keep you signed in. It does not use advertising or tracking cookies.</p>,
  },
  {
    id: "retention",
    title: "How long it is kept",
    content: (
      <p>
        Information is kept while the school uses Skool OS. When a school closes its account, its information is deleted,
        after any notice period agreed with the school.
      </p>
    ),
  },
  {
    id: "security",
    title: "How it is protected",
    content: (
      <p>
        Connections are encrypted, passwords are hashed, access is limited by role, and changes are recorded in the audit
        log. No system is perfectly secure, but we work to protect the information schools trust us with.
      </p>
    ),
  },
  {
    id: "choices",
    title: "Your choices",
    content: (
      <p>
        You can ask to see, correct or delete your information, as allowed under applicable law, including India&apos;s
        Digital Personal Data Protection Act, 2023. Contact your school first, as it manages most records; you can also
        write to us.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    content: <p>If we change this policy, we will update the date at the top of this page.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    content: (
      <p>
        Questions about privacy: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="22 October 2026"
      intro={
        <p>
          Skool OS is school management software. Schools use it to run attendance, fees, exams, transport and
          communication. This policy explains what information Skool OS holds, why, who can see it, and the choices you
          have.
        </p>
      }
      highlights={[
        { title: "We never sell your data", body: "Personal information is used only to run the service, never for advertising." },
        { title: "One essential cookie", body: "Just the one that keeps you signed in. No tracking or ad cookies." },
        { title: "Your school stays in control", body: "Each school decides what it stores and who can see it, by role." },
      ]}
      sections={SECTIONS}
      related={{ label: "Terms of Use", href: "/terms", body: "The rules for using Skool OS, plans and billing, and what each side is responsible for." }}
    />
  );
}
