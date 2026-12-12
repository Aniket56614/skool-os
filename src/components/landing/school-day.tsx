import { WorkflowArt } from "@/components/landing/workflow-art";
import { ArrowDownRight } from "lucide-react";

const STORIES = [
  {
    id: "teacher",
    time: "07:50",
    role: "Teacher",
    title: "The register, marked from a phone.",
    body: "Everyone starts present. The teacher taps the exceptions, saves, and the office sees the class as done.",
    art: "attendance",
    caption: "Student attendance · Teacher view",
  },
  {
    id: "accounts",
    time: "09:30",
    role: "Accounts",
    title: "A payment in. A receipt ready.",
    body: "Each student has a ledger of term installments, concessions and late fees. Record a payment and the receipt is ready to print.",
    art: "finance",
    caption: "Student fee ledger · Accounts view",
  },
  {
    id: "principal",
    time: "11:15",
    role: "Principal",
    title: "The bigger picture, by name.",
    body: "School Insights shows attendance over the month, class strength and the students who are slipping, by name. Part of the Advanced plan.",
    art: "insights",
    caption: "School Insights · Advanced plan",
  },
  {
    id: "transport",
    time: "15:30",
    role: "Transport",
    title: "Buses out. Documents in date.",
    body: "Routes, seats, vehicle checks and expiring licences and insurance on one screen. Parents follow the bus on their phone.",
    art: "transport",
    caption: "Routes and vehicle operations · Transport view",
  },
  {
    id: "parent",
    time: "20:00",
    role: "Parent",
    title: "The school day comes home.",
    body: "Fees due, homework, notices and results on a phone, built to stay quick on budget Android phones and slow data.",
    art: "family",
    caption: "Homework, notices and dues · Parent view",
  },
] as const;

function StoryVisual({ story }: { story: (typeof STORIES)[number] }) {
  return (
    <figure className="day-visual">
      <WorkflowArt kind={story.art} />
      <figcaption>{story.caption}<span>Illustrating a connected school day</span></figcaption>
    </figure>
  );
}

/** Native disclosure selection on desktop; complete vertical stories on phones. No JS required. */
export function SchoolDay() {
  return (
    <section id="day" className="lp-day-section lp-chapter">
      <div className="lp-container">
        <div className="lp-section-top">
          <p className="lp-eyebrow">02 / The everyday, connected</p>
          <p className="lp-small-note">One day. Five perspectives.</p>
        </div>
        <h2 className="lp-section-title">
          A school day.
          <br />
          <span className="text-muted-foreground">In sync.</span>
        </h2>
        <div className="day-desktop">
          {STORIES.map((story, index) => (
            <details
              key={story.id}
              id={`day-${story.id}`}
              name="school-day"
              className="day-story"
              open={index === 0}
            >
              <summary>
                <span className="day-time">{story.time}</span>
                <span>
                  <span className="day-role">{story.role}</span>
                  <span className="day-story-title">{story.title}</span>
                </span>
                <ArrowDownRight aria-hidden />
              </summary>
              <p className="day-body">{story.body}</p>
              <StoryVisual story={story} />
            </details>
          ))}
        </div>
        <ol className="day-mobile">
          {STORIES.map((story) => (
            <li key={story.id}>
              <div className="day-mobile-heading">
                <p className="day-time">{story.time}</p>
                <span className="day-role">{story.role}</span>
              </div>
              <h3>{story.title}</h3>
              <p className="day-body">{story.body}</p>
              <StoryVisual story={story} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
