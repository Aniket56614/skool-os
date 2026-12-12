import { describe, expect, it, vi } from "vitest";
import type { UserRole } from "@prisma/client";
import { sessionFor } from "../../../test/session";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import { reportsForRole } from "./registry";
import { toolsForSession } from "@/lib/ai/tools";

const reportKeys = (role: UserRole) => reportsForRole(role).map((r) => r.key).sort();
const toolNames = (role: UserRole, staffId: string | null = "staff-1") => toolsForSession(sessionFor(role, { staffId })).map((t) => t.name).sort();

describe("library and lab reports", () => {
  it("shows the librarian only the library reports", () => {
    expect(reportKeys("LIBRARIAN")).toEqual(["library-book-usage", "library-loans"]);
  });

  it("shows the lab assistant only the lab reports", () => {
    expect(reportKeys("LAB_ASSISTANT")).toEqual(["lab-equipment", "lab-usage"]);
  });

  it("shows leadership all four", () => {
    expect(reportKeys("PRINCIPAL")).toEqual(expect.arrayContaining(["library-loans", "library-book-usage", "lab-usage", "lab-equipment"]));
  });

  it("keeps them from roles without Reports", () => {
    expect(reportKeys("TEACHER")).toEqual([]);
  });
});

// Tools any staff member gets about themselves or the school as a whole, not another module's data.
const PERSONAL_TOOLS = ["list_tasks", "my_leave", "my_notifications", "notices", "school_info", "school_calendar"];

describe("library and lab assistant tools", () => {
  it("gives the librarian library data and nothing from other modules", () => {
    expect(toolNames("LIBRARIAN")).toEqual(["library_catalogue", "library_summary", ...PERSONAL_TOOLS].sort());
  });

  it("gives the lab assistant lab data and nothing from other modules", () => {
    expect(toolNames("LAB_ASSISTANT")).toEqual(["labs_overview", ...PERSONAL_TOOLS].sort());
  });

  it("lets families and teachers ask about their own borrowed books only", () => {
    for (const role of ["PARENT", "STUDENT", "TEACHER"] as const) {
      expect(toolNames(role)).toContain("my_library_books");
      expect(toolNames(role)).not.toContain("library_summary");
    }
  });
});
