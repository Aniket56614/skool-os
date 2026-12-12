import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/app-url";

// Built per request so the deployment's APP_URL is read at runtime, not baked in at build.
export const dynamic = "force-dynamic";

/** Public pages only; everything behind sign-in stays out of search engines. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = appUrl();
  const pages: { path: string; priority: number; changeFrequency: "weekly" | "monthly" | "yearly" }[] = [
    { path: "", priority: 1, changeFrequency: "weekly" },
    { path: "/request-trial", priority: 0.8, changeFrequency: "monthly" },
    { path: "/login", priority: 0.5, changeFrequency: "yearly" },
    { path: "/privacy", priority: 0.3, changeFrequency: "yearly" },
    { path: "/terms", priority: 0.3, changeFrequency: "yearly" },
    { path: "/sitemap", priority: 0.2, changeFrequency: "yearly" },
  ];
  return pages.map((p) => ({ url: `${base}${p.path}`, changeFrequency: p.changeFrequency, priority: p.priority }));
}
