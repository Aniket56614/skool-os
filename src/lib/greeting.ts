/** Time-of-day greeting, computed in the school's local time (IST) rather than the server's. */
export function timeOfDayGreeting(timeZone = "Asia/Kolkata"): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone }).format(new Date())
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
