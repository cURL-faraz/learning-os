"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const screens = [
  { href: "/", name: "Today" },
  { href: "/roadmap", name: "Roadmap" },
  { href: "/notes", name: "Notes" },
  { href: "/stats", name: "Stats" },
];

export function MainNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-5 sm:gap-6">
      {screens.map(({ href, name }) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : path.startsWith(`${href}/`) ? "true" : undefined}
          // The line itself does not fade: while it did, two screens were underlined.
          className="text-muted hover:text-ink [&[aria-current]]:border-focus [&[aria-current]]:text-ink -mb-px min-w-11 border-b-2 border-transparent py-3 text-center transition-[color] sm:py-4"
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
