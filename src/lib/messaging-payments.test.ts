import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DEFAULT_MESSAGE_EVENTS, eventAudience, inferMessageEvent, outgoingText } from "./messaging/events";
import { reachableNumber } from "./notifications";
import { toPaise, verifyCheckoutSignature, verifyWebhookSignature } from "./payments/razorpay";

describe("message events", () => {
  it("maps existing notifications to the right event", () => {
    expect(inferMessageEvent("ATTENDANCE", "StudentAttendance")).toBe("absence");
    expect(inferMessageEvent("FEES")).toBe("fees");
    expect(inferMessageEvent("GENERAL", "PtmSession")).toBe("ptm");
    expect(inferMessageEvent("GENERAL", "Substitution")).toBe("cover");
    expect(inferMessageEvent("GENERAL", "CertificateRequest")).toBe("requests");
    // Staff-side and platform notifications stay in-app.
    expect(inferMessageEvent("GENERAL", "LessonPlan")).toBeNull();
    expect(inferMessageEvent("GENERAL", "Approvals")).toBeNull();
    expect(inferMessageEvent("ALERT")).toBeNull();
    expect(inferMessageEvent("GENERAL")).toBeNull();
  });

  it("keeps each event to its audience", () => {
    expect(eventAudience("absence")).toBe("family");
    expect(eventAudience("exams")).toBe("family");
    expect(eventAudience("cover")).toBe("staff");
    expect(eventAudience("digest")).toBe("staff");
  });

  it("starts with the events parents need most, not the chatty ones", () => {
    expect(DEFAULT_MESSAGE_EVENTS).toEqual(expect.arrayContaining(["absence", "fees", "ptm"]));
    expect(DEFAULT_MESSAGE_EVENTS).not.toContain("exams");
    expect(DEFAULT_MESSAGE_EVENTS).not.toContain("homework");
  });

  it("puts the school name first and keeps SMS short", () => {
    expect(outgoingText("Demo School", "Absence recorded", "Riya was marked absent today.", "WHATSAPP")).toBe("Demo School: Absence recorded\nRiya was marked absent today.");
    const sms = outgoingText("Demo School", "Notice", "x".repeat(500), "SMS");
    expect(sms.length).toBe(300);
    expect(sms.endsWith("…")).toBe(true);
  });
});

describe("reachableNumber", () => {
  const base = { phone: null, guardian: null, staff: null, student: null };
  it("uses the login's number, then the profile's", () => {
    expect(reachableNumber({ ...base, phone: "+919812345678" })).toBe("+919812345678");
    expect(reachableNumber({ ...base, guardian: { phone: "+919800000001" } })).toBe("+919800000001");
    expect(reachableNumber({ ...base, staff: { phone: "+919800000002" } })).toBe("+919800000002");
  });
  it("skips numbers that aren't in international format", () => {
    expect(reachableNumber({ ...base, guardian: { phone: "98123" } })).toBeNull();
    expect(reachableNumber(base)).toBeNull();
  });
});

describe("Razorpay signatures", () => {
  const secret = "test_secret";
  it("accepts Checkout's signature and rejects a forged one", () => {
    const good = createHmac("sha256", secret).update("order_1|pay_1").digest("hex");
    expect(verifyCheckoutSignature("order_1", "pay_1", good, secret)).toBe(true);
    expect(verifyCheckoutSignature("order_1", "pay_2", good, secret)).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", "deadbeef", secret)).toBe(false);
  });
  it("checks webhooks against the raw body", () => {
    const body = '{"event":"payment.captured"}';
    const sig = createHmac("sha256", "wh").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "wh")).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, "wh")).toBe(false);
  });
  it("converts rupees to paise without float drift", () => {
    expect(toPaise(1234.56)).toBe(123456);
    expect(toPaise(0.1 + 0.2)).toBe(30);
  });
});
