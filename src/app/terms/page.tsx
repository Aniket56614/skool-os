import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/landing/legal-page";

export const metadata = { title: "Terms of Use" };

const CONTACT_EMAIL = "ayushsinghrajput9801@gmail.com";

const SECTIONS: LegalSection[] = [
  {
    id: "service",
    title: "The service",
    content: (
      <p>
        Skool OS is school management software for attendance, fees, exams, timetables, transport, communication and
        related work. Which modules a school can use depends on its plan.
      </p>
    ),
  },
  {
    id: "accounts",
    title: "Accounts",
    content: (
      <ul>
        <li>A school&apos;s administrators create logins for its staff, parents and students.</li>
        <li>Keep your password private, and tell your school straight away if you think someone else has used your account.</li>
        <li>You are responsible for what is done through your account.</li>
      </ul>
    ),
  },
  {
    id: "school",
    title: "The school's responsibilities",
    content: (
      <ul>
        <li>The school owns the information it puts into Skool OS and is responsible for having the right to use it, including any consent needed from parents, students and staff.</li>
        <li>The school decides who gets access and at what role, and keeps that up to date.</li>
        <li>The school checks that what it sends through Skool OS, such as notices and messages, is accurate and lawful.</li>
      </ul>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    content: (
      <>
        <p>Do not use Skool OS to:</p>
        <ul>
          <li>access information you are not authorised to see, or try to get around role restrictions;</li>
          <li>send spam, or harmful, abusive or unlawful content;</li>
          <li>disrupt, overload or attempt to break into the service;</li>
          <li>copy, resell or reverse-engineer the software.</li>
        </ul>
      </>
    ),
  },
  {
    id: "billing",
    title: "Plans, trials and billing",
    content: (
      <ul>
        <li>Each school is on a plan (Basic, Standard or Advanced), billed monthly or yearly, with an invoice for each payment. Prices are agreed with each school.</li>
        <li>Trials are free for the agreed trial period.</li>
        <li>If a plan lapses, the school falls back to the Basic plan&apos;s modules until it is renewed.</li>
      </ul>
    ),
  },
  {
    id: "assistant",
    title: "The AI assistant",
    content: (
      <p>
        The AI assistant answers from the school&apos;s data, but it can make mistakes. Check important answers before
        acting on them, especially for fees, marks or anything about an individual student.
      </p>
    ),
  },
  {
    id: "payments",
    title: "Payments and messaging",
    content: (
      <p>
        Online fee payments are processed by Razorpay, and WhatsApp and SMS messages are delivered by Twilio. Their own
        terms also apply when a school uses those features.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability",
    content: (
      <p>
        We work to keep Skool OS running and secure, but we cannot promise it will always be available or free of errors.
        We may change or improve features over time.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Ending use",
    content: (
      <p>
        A school can stop using Skool OS at any time. We may suspend accounts that break these terms. How a closed
        school&apos;s information is handled is described in the <Link href="/privacy">Privacy Policy</Link>.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Liability",
    content: <p>To the extent the law allows, Skool OS is not liable for indirect or consequential losses arising from use of the service.</p>,
  },
  {
    id: "law",
    title: "Governing law",
    content: <p>These terms are governed by the laws of India.</p>,
  },
  {
    id: "changes",
    title: "Changes to these terms",
    content: <p>If we change these terms, we will update the date at the top of this page.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    content: (
      <p>
        Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Use"
      updated="22 October 2026"
      intro={
        <p>
          These terms apply to everyone who uses Skool OS: the schools that sign up, and the staff, parents and students
          they invite. By using Skool OS, you agree to them.
        </p>
      }
      sections={SECTIONS}
      related={{ label: "Privacy Policy", href: "/privacy", body: "What information Skool OS holds, who can see it, and the choices you have." }}
    />
  );
}
