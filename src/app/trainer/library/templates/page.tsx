import type { Metadata } from "next";
import Link from "next/link";

import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { getPrisma } from "@/lib/db";
import { TEMPLATE_FIELDS } from "@/lib/library/forms";
import { listTemplates } from "@/lib/library/templates";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { submitTemplate } from "../actions";

export const metadata: Metadata = { title: "Templates" };

export default async function TemplatesPage() {
  const profile = await requireTrainerProfile("/trainer/library/templates");
  const templates = await listTemplates(getPrisma(), profile.id);

  return (
    <LibraryShell title="Templates" userName={profile.user.name}>
      <ul aria-label="Your templates" className="mt-6 divide-y divide-neutral-200">
        {templates.map((template) => (
          <li key={template.id} className="py-3">
            <Link
              href={`/trainer/library/templates/${template.id}`}
              className="font-medium underline"
            >
              {template.name}
            </Link>
            <p className="text-sm text-neutral-600">
              {template._count.items} {template._count.items === 1 ? "item" : "items"}
            </p>
          </li>
        ))}
      </ul>
      {templates.length === 0 && <p className="text-sm">No templates yet.</p>}

      <h2 className="mt-8 font-semibold">New template</h2>
      <LibraryForm
        action={submitTemplate}
        fields={TEMPLATE_FIELDS}
        label="New template"
        submitLabel="Create template"
      />
    </LibraryShell>
  );
}
