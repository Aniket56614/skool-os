import { beforeEach, describe, expect, it, vi } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { actionEnv } from "../../test/action-mocks";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/password", () => ({ hashPassword: async () => "hash" }));

import { exportSchool, restoreSchool, RestoreError } from "./school-archive";

const prisma = () => actionEnv.db.prisma;
const school = { id: "school-9", name: "Green Valley", slug: "green-valley" };
const admin = { id: "user-1", email: "admin@greenvalley.test", role: "SCHOOL_ADMIN", schoolId: "school-9", platformRole: null };

/** An export of a school with these logins, as the platform would produce it. */
async function exportWith(users: Record<string, unknown>[]) {
  prisma().school.findMany.mockResolvedValueOnce([school]);
  prisma().user.findMany.mockResolvedValueOnce(users);
  return exportSchool(school.id);
}

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret-at-least-16-chars";
  actionEnv.db.reset();
});

describe("school export and restore", () => {
  it("restores an unmodified export", async () => {
    const zip = await exportWith([admin]);
    await expect(restoreSchool(zip)).resolves.toMatchObject({ schoolId: "school-9", usersReset: 1 });
    expect(prisma().user.createMany).toHaveBeenCalledOnce();
  });

  it("refuses an export that was edited after it was made", async () => {
    const files = unzipSync(await exportWith([admin]));
    files["User.csv"] = strToU8(strFromU8(files["User.csv"]).replace("SCHOOL_ADMIN", "PRINCIPAL"));
    await expect(restoreSchool(zipSync(files))).rejects.toThrow(/changed after it was exported/);
    expect(prisma().user.createMany).not.toHaveBeenCalled();
  });

  it("refuses a ZIP without a signature, such as a hand-made one", async () => {
    const files = unzipSync(await exportWith([admin]));
    delete files["signature.txt"];
    await expect(restoreSchool(zipSync(files))).rejects.toThrow(RestoreError);
  });

  it("refuses to bring back a Super Admin, even in a signed export", async () => {
    const zip = await exportWith([admin, { ...admin, id: "user-2", email: "x@evil.test", role: "SUPER_ADMIN", platformRole: "OWNER" }]);
    await expect(restoreSchool(zip)).rejects.toThrow(/logins that don't belong to the school/);
    expect(prisma().user.createMany).not.toHaveBeenCalled();
  });

  it("refuses logins of another school", async () => {
    const zip = await exportWith([admin, { ...admin, id: "user-3", email: "y@other.test", schoolId: "school-other" }]);
    await expect(restoreSchool(zip)).rejects.toThrow(/logins that don't belong to the school/);
  });

  it("refuses a ZIP that would unpack to more than the cap, before inflating it", async () => {
    const zip = zipSync({ "School.csv": strToU8("id,name,slug\nschool-9,Green Valley,green-valley\n") });
    // Claim a ~4 GB file in the central directory, as a zip bomb would.
    const dir = zip.findIndex((_, i) => zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x01 && zip[i + 3] === 0x02);
    new DataView(zip.buffer, zip.byteOffset).setUint32(dir + 24, 0xfffffff0, true);
    await expect(restoreSchool(zip)).rejects.toThrow(/too large/);
  });
});
