"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu } from "lucide-react";
import { cn } from "cn";
import { SkoolLogo } from "@/components/brand/skool-logo";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const LINKS = [
  { label: "Platform", href: "#platform" },
  { label: "How it works", href: "#how" },
  { label: "Pricing", href: "#pricing" },
];

export function LandingHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header className="lp-header sticky top-0 z-(--z-header)">
      <div className="lp-nav-bar">
        <Link href="/" aria-label="Skool OS home" className="lp-nav-brand">
          <SkoolLogo className="text-xl" />
          <span className="lp-brand-caption">A better school day.</span>
        </Link>
        <nav
          aria-label="Main navigation"
          className="lp-nav-links hidden lg:flex"
        >
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="lp-nav-link"
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="lp-nav-actions">
          <Link
            href="/login"
            className="lp-nav-signin hidden lg:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/request-trial"
            className={cn(buttonVariants(), "lp-nav-cta hidden lg:inline-flex")}
          >
            Get started <ArrowUpRight aria-hidden className="size-4" />
          </Link>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="outline"
                  size="icon-lg"
                  className="lp-nav-toggle lg:hidden"
                  aria-label="Open navigation"
                />
              }
            >
              <Menu aria-hidden className="size-5" />
            </SheetTrigger>
            <SheetContent className="overflow-y-auto data-[side=right]:w-[min(92vw,26rem)]">
              <SheetHeader>
                <SheetTitle>Explore Skool OS</SheetTitle>
              </SheetHeader>
              <nav
                aria-label="Mobile navigation"
                className="flex flex-col px-6"
              >
                {LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={() => setOpen(false)}
                    className="border-b py-4 text-base"
                  >
                    {link.label}
                  </a>
                ))}
                <Link
                  href="/login"
                  onClick={() => setOpen(false)}
                  className="py-4 text-base"
                >
                  Sign in
                </Link>
                <Link
                  href="/request-trial"
                  onClick={() => setOpen(false)}
                  className={cn(buttonVariants(), "mt-4 h-12")}
                >
                  Request a free trial
                </Link>
                <Link
                  href="/request-trial?type=demo"
                  onClick={() => setOpen(false)}
                  className={cn(buttonVariants({ variant: "outline" }), "mt-3 h-12")}
                >
                  Book a demo
                </Link>
                <div className="mt-8 mb-6 flex items-center justify-between border-t pt-5">
                  <span className="text-sm text-muted-foreground">Appearance</span>
                  <ThemeToggle />
                </div>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
