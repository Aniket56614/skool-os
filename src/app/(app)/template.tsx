/**
 * Re-mounts on every top-level navigation, giving each page a quick
 * fade + rise entrance (220ms). Pure CSS; disabled by prefers-reduced-motion.
 */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-page-in">{children}</div>;
}
