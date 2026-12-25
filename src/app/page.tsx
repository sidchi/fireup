import Link from "next/link";

import { app } from "@/lib/app";

const audiences = [
  {
    title: "Trainers and dietitians",
    body: "Schedule sessions and meal plans for clients in any time zone.",
  },
  {
    title: "Clients",
    body: "Get today's plan by email or WhatsApp and reply without learning a new app.",
  },
  {
    title: "Admins",
    body: "Manage accounts and message quotas, and watch delivery failures.",
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-brand text-4xl font-bold tracking-tight">{app.name}</h1>
      <p className="mt-4 text-lg text-neutral-700">{app.description}</p>
      <ul className="mt-10 grid gap-4 sm:grid-cols-3">
        {audiences.map(({ title, body }) => (
          <li key={title} className="bg-brand-soft rounded-xl p-4">
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-2 text-sm text-neutral-700">{body}</p>
          </li>
        ))}
      </ul>
      <p className="mt-10">
        <Link
          href="/signin"
          className="bg-brand inline-block rounded-lg px-4 py-2 font-semibold text-white"
        >
          Sign in
        </Link>
      </p>
      <p className="mt-4 text-sm text-neutral-500">
        In development: plans and messaging are not available yet.
      </p>
    </main>
  );
}
