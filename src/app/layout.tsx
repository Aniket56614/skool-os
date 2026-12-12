import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { Instrument_Sans, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

// One modern grotesk across the brand and workspace; display scale stays route-specific.
const instrument = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Skool OS", template: "%s · Skool OS" },
  description: "The operating system for modern schools — students, staff, attendance, fees, exams and more.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F3EE" },
    { media: "(prefers-color-scheme: dark)", color: "#141414" },
  ],
  colorScheme: "light dark",
  // Edge-to-edge on notched phones; the bottom tab bar pads for the inset.
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Reading headers keeps every page dynamically rendered, which the proxy's
  // per-request CSP nonces require.
  await headers();
  const savedTheme = (await cookies()).get("skool-theme")?.value;
  const theme = savedTheme === "light" || savedTheme === "dark" ? savedTheme : "system";

  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${instrument.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <TooltipProvider delay={250}>
          {children}
          <Toaster position="bottom-right" mobileOffset={{ bottom: "calc(var(--mobile-nav-h) + 12px)" }} />
        </TooltipProvider>
      </body>
    </html>
  );
}
