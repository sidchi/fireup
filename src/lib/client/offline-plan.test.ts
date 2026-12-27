import { describe, expect, it } from "vitest";

import {
  clearOfflinePlan,
  readOfflinePlan,
  saveOfflinePlan,
  STORAGE_KEY,
  type OfflinePlan,
} from "./offline-plan";

const NOW = new Date("2026-01-05T10:00:00Z");

const plan: OfflinePlan = {
  version: 1,
  validUntil: "2026-01-05T18:30:00.000Z",
  dateLabel: "Monday 5 January",
  sessions: [{ title: "Leg day", trainer: "Studio", time: "07:00", done: false, items: [] }],
};

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("offline plan", () => {
  it("is readable until the day ends", () => {
    const store = memoryStore();
    saveOfflinePlan(plan, store);

    expect(readOfflinePlan(NOW, store)).toEqual(plan);
  });

  it("is deleted, not just hidden, once the day is over", () => {
    const store = memoryStore();
    saveOfflinePlan(plan, store);

    expect(readOfflinePlan(new Date(plan.validUntil), store)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it.each(["not json", "null", '{"version":2}', '{"version":1,"sessions":[{}]}'])(
    "deletes a copy it cannot read: %s",
    (raw) => {
      const store = memoryStore();
      store.setItem(STORAGE_KEY, raw);

      expect(readOfflinePlan(NOW, store)).toBeNull();
      expect(store.data.size).toBe(0);
    },
  );

  it("replaces an earlier copy when today is empty", () => {
    const store = memoryStore();
    saveOfflinePlan(plan, store);
    saveOfflinePlan({ ...plan, sessions: [] }, store);

    expect(store.data.size).toBe(0);
  });

  it("leaves no stale copy behind when the store is full", () => {
    const store = memoryStore();
    saveOfflinePlan(plan, store);
    store.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    saveOfflinePlan(plan, store);

    expect(store.data.size).toBe(0);
  });

  it("does nothing where storage is unavailable", () => {
    expect(() => saveOfflinePlan(plan, null)).not.toThrow();
    expect(() => clearOfflinePlan(null)).not.toThrow();
    expect(readOfflinePlan(NOW, null)).toBeNull();
  });
});
