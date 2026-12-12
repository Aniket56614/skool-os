"use client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
export function PrintPaperButton() { return <Button onClick={() => window.print()}><Printer /> Print / Save as PDF</Button>; }
