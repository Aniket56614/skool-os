import { describe, expect, it } from "vitest";
import { certificateBody, parentsOf, serialPrefix, type CertificateSnapshot } from "./certificates";

const snapshot: CertificateSnapshot = {
  name: "Riya Sharma",
  admissionNumber: "ADM-1001",
  classLabel: "Class 8-A",
  dob: "2013-04-12",
  gender: "FEMALE",
  admissionDate: "2019-06-03",
  father: "Rakesh Sharma",
  mother: "Sunita Sharma",
  guardian: null,
  academicYear: "2026-27",
};

describe("parentsOf", () => {
  it("finds father and mother by relation", () => {
    expect(
      parentsOf([
        { relation: "Mother", firstName: "Sunita", lastName: "Sharma" },
        { relation: "father", firstName: "Rakesh", lastName: "Sharma" },
      ])
    ).toEqual({ father: "Rakesh Sharma", mother: "Sunita Sharma", guardian: null });
  });

  it("falls back to the first guardian when neither parent is listed", () => {
    expect(parentsOf([{ relation: "Uncle", firstName: "Vijay", lastName: "Rao" }])).toEqual({ father: null, mother: null, guardian: "Vijay Rao" });
  });
});

describe("serialPrefix", () => {
  it("uses a short code per type and the year", () => {
    expect(serialPrefix("TRANSFER", 2026)).toBe("TC/2026/");
    expect(serialPrefix("BONAFIDE", 2027)).toBe("BC/2027/");
    expect(serialPrefix("CHARACTER", 2026)).toBe("CC/2026/");
  });
});

describe("certificateBody", () => {
  it("writes a bonafide certificate with parentage, class and purpose", () => {
    const [first, second, third] = certificateBody("BONAFIDE", "Green Valley School", snapshot, { purpose: "passport application" });
    expect(first).toBe("This is to certify that Riya Sharma, daughter of Rakesh Sharma and Sunita Sharma, is a bonafide student of Green Valley School, studying in Class 8-A during the academic year 2026-27.");
    expect(second).toContain("her date of birth as per school records is 12 April 2013");
    expect(third).toBe("This certificate is issued on request for the purpose of passport application.");
  });

  it("writes a character certificate with the chosen conduct", () => {
    const body = certificateBody("CHARACTER", "Green Valley School", { ...snapshot, gender: "MALE", name: "Arjun Mehta", mother: null }, { conduct: "Excellent" });
    expect(body[0]).toContain("Arjun Mehta, son of Rakesh Sharma");
    expect(body[1]).toContain("his conduct and character have been excellent");
    expect(body[2]).toBe("We wish him every success in the future.");
  });
});
