import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  return <div>Private {children}</div>;
}
