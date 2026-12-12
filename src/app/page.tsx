import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/guard";
import { LandingPage } from "@/components/landing/landing-page";

export default async function RootPage() {
  const session = await getCurrentUser();
  if (session) redirect("/dashboard");
  return <LandingPage />;
}
