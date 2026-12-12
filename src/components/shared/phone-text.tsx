import { localIndianPhone } from "@/lib/validations/common";

const INDIAN_PHONE = /^(?:\+91[\s-]?|0)?[6-9]\d{9}$/;

/**
 * A stored phone number shown as a muted "+91" followed by the 10-digit
 * number. Anything that isn't an Indian mobile number is shown as stored.
 */
export function PhoneText({ phone }: { phone: string }) {
  if (!INDIAN_PHONE.test(phone.trim())) return <>{phone}</>;
  return (
    <>
      <span className="font-normal text-muted-foreground">+91 </span>
      {localIndianPhone(phone)}
    </>
  );
}
