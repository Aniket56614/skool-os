import * as React from "react"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Loader2 } from "lucide-react"

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap max-sm:whitespace-normal max-sm:text-center max-sm:leading-tight outline-none select-none transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-150 ease-snappy focus-visible:ring-3 focus-visible:ring-ring/40 active:not-aria-[haspopup]:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[loading=true]:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_12%)]",
        outline:
          "border-input bg-card text-foreground hover:border-border-strong hover:bg-accent aria-expanded:bg-accent",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-accent aria-expanded:bg-accent",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground",
        destructive:
          "bg-destructive/15 text-destructive hover:bg-destructive/25 focus-visible:ring-destructive/25",
        link: "text-primary underline-offset-4 hover:underline",
      },
      // Touch screens (pointer-coarse) get roomier hit targets; mouse layouts are unchanged.
      size: {
        default:
          "h-9 gap-2 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3 pointer-coarse:h-10",
        xs: "h-6 gap-1 rounded-md px-2 text-xs pointer-coarse:h-8 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-lg px-3 text-[0.8125rem] pointer-coarse:h-10 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4.5 pointer-coarse:h-11",
        icon: "size-9 pointer-coarse:size-10",
        "icon-xs": "size-6 rounded-md pointer-coarse:size-9 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 rounded-lg pointer-coarse:size-10",
        "icon-lg": "size-10 pointer-coarse:size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild,
  loading = false,
  children,
  render,
  nativeButton,
  disabled,
  ...props
}: ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Shows an inline spinner and blocks interaction while an action runs. */
    loading?: boolean
  }) {
  const resolvedRender = asChild && React.isValidElement(children) ? children : render
  // asChild almost always renders a non-<button> element (e.g. a Link/<a>),
  // so default nativeButton to false in that case unless the caller
  // explicitly overrides it — otherwise Base UI warns/misbehaves because it
  // still expects real button semantics from the rendered element.
  const resolvedNativeButton = nativeButton ?? !asChild
  return (
    <ButtonPrimitive
      data-slot="button"
      data-size={size}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      render={resolvedRender}
      nativeButton={resolvedNativeButton}
      disabled={disabled || loading}
      {...props}
    >
      {asChild ? undefined : (
        <>
          {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {children}
        </>
      )}
    </ButtonPrimitive>
  )
}

export { Button, buttonVariants }
