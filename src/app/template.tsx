/** Re-mounts on every navigation, so each page gets a short fade-in (CSS only; see globals.css). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
