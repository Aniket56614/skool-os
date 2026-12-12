"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"
import { useColorTheme } from "@/components/layout/theme-toggle"

const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useColorTheme()
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      gap={10}
      icons={{
        success: <CircleCheckIcon className="size-4 text-emerald" />,
        info: <InfoIcon className="size-4 text-cyan" />,
        warning: <TriangleAlertIcon className="size-4 text-amber" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin text-muted-foreground" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border-strong)",
          "--border-radius": "calc(var(--radius) * 1.4)",
          zIndex: "var(--z-toast)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast !shadow-overlay !gap-3 !px-4 !py-3.5 font-sans",
          title: "!text-[0.8125rem] !font-semibold",
          description: "!text-[0.8125rem] !text-muted-foreground",
          actionButton: "!rounded-md !bg-primary !text-primary-foreground",
          cancelButton: "!rounded-md !bg-muted !text-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
