/**
 * Synthetic people for local development and demos. Emails use the reserved example.com
 * domain; phone numbers come from ranges set aside for fiction (+1 202 555 01xx in the
 * US, +44 7700 900xxx in the UK), so nothing here can reach a real person.
 */
import type { Specialty } from "@/generated/prisma/enums";

export type SeedClient = {
  name: string;
  email: string;
  phone: string;
  timeZone: string;
};

export type SeedTrainer = {
  name: string;
  email: string;
  timeZone: string;
  businessName: string;
  specialty: Specialty;
  tagline: string;
  brandColor: string;
  /** Emails of this trainer's clients. A client may appear under more than one trainer. */
  clients: string[];
};

export const SEED_CLIENTS: SeedClient[] = [
  {
    name: "Asha Demo",
    email: "asha.demo@example.com",
    phone: "+447700900101",
    timeZone: "Europe/London",
  },
  {
    name: "Ben Sample",
    email: "ben.sample@example.com",
    phone: "+12025550102",
    timeZone: "America/New_York",
  },
  {
    name: "Chen Example",
    email: "chen.example@example.com",
    phone: "+447700900103",
    timeZone: "Australia/Sydney",
  },
];

export const SEED_TRAINERS: SeedTrainer[] = [
  {
    name: "Tara Trainer",
    email: "tara.trainer@example.com",
    timeZone: "Asia/Kolkata",
    businessName: "Tara Strength (demo)",
    specialty: "TRAINER",
    tagline: "Strength training at home",
    brandColor: "#c2410c",
    clients: ["asha.demo@example.com", "ben.sample@example.com"],
  },
  {
    name: "Dev Dietitian",
    email: "dev.dietitian@example.com",
    timeZone: "Europe/London",
    businessName: "Dev Nutrition (demo)",
    specialty: "DIETITIAN",
    tagline: "Everyday food, no fads",
    brandColor: "#0f766e",
    clients: ["asha.demo@example.com", "chen.example@example.com"],
  },
];
