import Link from "next/link";
import type { ReactNode } from "react";

import { AreaShell } from "./area-shell";

const SECTIONS = [
  { href: "/trainer/library/exercises", label: "Exercises" },
  { href: "/trainer/library/foods", label: "Food items" },
  { href: "/trainer/library/templates", label: "Templates" },
];

export function LibraryShell({
  title,
  userName,
  children,
}: {
  title: string;
  userName: string;
  children: ReactNode;
}) {
  return (
    <AreaShell title={title} userName={userName}>
      <nav aria-label="Content library" className="flex flex-wrap gap-4">
        <Link href="/trainer" className="underline">
          Trainer home
        </Link>
        {SECTIONS.map((section) => (
          <Link key={section.href} href={section.href} className="underline">
            {section.label}
          </Link>
        ))}
      </nav>
      {children}
    </AreaShell>
  );
}
