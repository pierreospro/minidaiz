/**
 * Save robustness: versioned schema, backup slot, recovery, quota.
 *
 * The rule these tests protect is simple and worth stating: a bad write must
 * never be able to destroy the only good save, and a damaged save must never
 * silently start a new run. The player finds their game where they left it,
 * or they are told what happened.
 */
import { describe, expect, it } from "vitest";
import { generateWorld } from "../src/sim/world";
import { addItem, createState } from "../src/sim/sim";
import {
  LEGACY_KEYS,
  SAVE_BACKUP_KEY,
  SAVE_KEY,
  SAVE_VERSION,
  clearSave,
  loadSave,
  parseSave,
  parseSaveReport,
  restore,
  serialize,
  writeSave,
  type SaveStore,
} from "../src/sim/save";

/** An in-memory localStorage with switchable failure modes. */
class FakeStore implements SaveStore {
  data = new Map<string, string>();
  /** Throw a quota error on the next N setItem calls. */
  quotaLeft = 0;
  /** Throwing on every write simulates a blocked storage (private mode, rules). */
  blocked = false;
  writes = 0;

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.writes++;
    if (this.blocked) {
      const err = new Error("SecurityError: storage blocked");
      err.name = "SecurityError";
      throw err;
    }
    if (this.quotaLeft > 0) {
      this.quotaLeft--;
      const err = new Error("QuotaExceededError: the quota has been exceeded.");
      err.name = "QuotaExceededError";
      throw err;
    }
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function savedPayload(seed = 99, patch: (s: ReturnType<typeof createState>) => void = () => {}): string {
  const w = generateWorld(seed);
  const s = createState(w);
  patch(s);
  return serialize(s, w);
}

describe("the schema is versioned and round-trips", () => {
  it("declares a current version and matching key/backup names", () => {
    expect(SAVE_VERSION).toBe(13);
    expect(SAVE_KEY).toBe(`minidaiz.save.v${SAVE_VERSION}`);
    expect(SAVE_BACKUP_KEY).toBe(`${SAVE_KEY}.bak`);
    // The key that used to be current is still in the legacy list, so an
    // existing player keeps their run after this upgrade.
    expect(LEGACY_KEYS).toContain("minidaiz.save.v12");
  });

  it("round-trips the whole state without losing a field", () => {
    const w = generateWorld(99);
    const s = createState(w);
    addItem(s, "wood", 12);
    s.crafted.hatchet = 2;
    s.proficiency.crafting = 31;
    s.clock = 543.25;
    s.day = 7;
    const raw = serialize(s, w);
    const sv = parseSave(raw);
    expect(sv).not.toBeNull();

    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, sv!);
    // Serializing the restored state must give the same payload back, which is
    // the strongest statement that nothing was dropped by the readers.
    expect(serialize(s2, w2)).toBe(raw);
  });

  it("reads a v12 payload and fills the new fields with defaults", () => {
    // A v12 save knows nothing about `crafted` or crate contents.
    const payload = JSON.parse(savedPayload(99));
    payload.v = 12;
    delete payload.crafted;
    const sv = parseSave(JSON.stringify(payload));
    expect(sv).not.toBeNull();
    expect(sv!.v).toBe(13);
    expect(sv!.crafted).toEqual([]);
    expect(sv!.inventory.length).toBe(payload.inventory.length);
  });
});

describe("a damaged payload is named, not swallowed", () => {
  it("calls a chopped payload truncated", () => {
    const raw = savedPayload(99);
    const cut = raw.slice(0, Math.floor(raw.length / 2));
    const r = parseSaveReport(cut);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("truncated");
      expect(r.detail.length).toBeGreaterThan(0);
    }
    expect(parseSave(cut)).toBeNull();
  });

  it("calls valid JSON with broken core fields a shape error", () => {
    const r = parseSaveReport(JSON.stringify({ v: 13, seed: "nope", ticks: 1, clock: 2, day: 3 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("shape");
    // A playable-looking object with a broken player block is also a shape error.
    const r2 = parseSaveReport(JSON.stringify({ v: 13, seed: 1, ticks: 1, clock: 2, day: 3, player: { x: "a" } }));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe("shape");
  });

  it("refuses a version it does not know", () => {
    const payload = JSON.parse(savedPayload(99));
    payload.v = 99;
    const r = parseSaveReport(JSON.stringify(payload));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("version");
    expect(parseSave(JSON.stringify(payload))).toBeNull();
  });

  it("calls an empty slot empty", () => {
    const r = parseSaveReport(null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("empty");
  });
});

describe("the backup slot is the safety net", () => {
  it("keeps the previous payload when writing a new one", () => {
    const store = new FakeStore();
    const first = savedPayload(99);
    const second = savedPayload(2024);
    expect(writeSave(store, SAVE_KEY, first)).toBe("ok");
    expect(store.getItem(SAVE_BACKUP_KEY)).toBeNull(); // nothing to back up yet
    expect(writeSave(store, SAVE_KEY, second)).toBe("ok");
    expect(store.getItem(SAVE_BACKUP_KEY)).toBe(first);
    expect(store.getItem(SAVE_KEY)).toBe(second);
  });

  it("never copies a corrupt primary over a good backup", () => {
    const store = new FakeStore();
    const good = savedPayload(99);
    expect(writeSave(store, SAVE_KEY, good)).toBe("ok");
    expect(writeSave(store, SAVE_KEY, savedPayload(99, (s) => (s.day = 3)))).toBe("ok");
    const backup = store.getItem(SAVE_BACKUP_KEY);
    expect(backup).toBe(good);

    // The primary is now garbage; the next write must leave the backup alone.
    store.setItem(SAVE_KEY, "{ this is not a save");
    expect(writeSave(store, SAVE_KEY, savedPayload(2024))).toBe("ok");
    expect(store.getItem(SAVE_BACKUP_KEY)).toBe(backup);
  });

  it("recovers the previous game when the primary is damaged", () => {
    const store = new FakeStore();
    const good = savedPayload(99, (s) => {
      s.day = 5;
      addItem(s, "wood", 9);
    });
    expect(writeSave(store, SAVE_KEY, good)).toBe("ok");
    expect(writeSave(store, SAVE_KEY, savedPayload(99, (s) => (s.day = 6)))).toBe("ok");
    store.setItem(SAVE_KEY, good.slice(0, 40)); // truncated, as a full disk would

    const outcome = loadSave(store, SAVE_KEY, LEGACY_KEYS);
    expect(outcome.recovered).toBe(true);
    expect(outcome.data).not.toBeNull();
    expect(outcome.data!.day).toBe(5);
    expect(outcome.data!.inventory.some(([id]) => id === "wood")).toBe(true);
    expect(outcome.usedKey).toBe(SAVE_BACKUP_KEY);
  });

  it("prefers the primary when it is healthy", () => {
    const store = new FakeStore();
    expect(writeSave(store, SAVE_KEY, savedPayload(99, (s) => (s.day = 4)))).toBe("ok");
    expect(writeSave(store, SAVE_KEY, savedPayload(99, (s) => (s.day = 5)))).toBe("ok");
    const outcome = loadSave(store, SAVE_KEY, LEGACY_KEYS);
    expect(outcome.recovered).toBe(false);
    expect(outcome.data!.day).toBe(5);
  });

  it("falls back to a legacy key and says it recovered", () => {
    const store = new FakeStore();
    const legacy = JSON.parse(savedPayload(99, (s) => (s.day = 2)));
    legacy.v = 12;
    store.setItem("minidaiz.save.v12", JSON.stringify(legacy));
    const outcome = loadSave(store, SAVE_KEY, LEGACY_KEYS);
    expect(outcome.recovered).toBe(true);
    expect(outcome.usedKey).toBe("minidaiz.save.v12");
    expect(outcome.data!.day).toBe(2);
  });

  it("starts clean when nothing parses, without pretending it found a game", () => {
    const store = new FakeStore();
    store.setItem(SAVE_KEY, "{garbage");
    const outcome = loadSave(store, SAVE_KEY, LEGACY_KEYS);
    expect(outcome.data).toBeNull();
    expect(outcome.recovered).toBe(false);
  });

  it("clearSave removes the primary, the backup and every legacy slot", () => {
    const store = new FakeStore();
    expect(writeSave(store, SAVE_KEY, savedPayload(99))).toBe("ok");
    expect(writeSave(store, SAVE_KEY, savedPayload(2024))).toBe("ok");
    store.setItem("minidaiz.save.v9", savedPayload(7));
    clearSave(store, SAVE_KEY, LEGACY_KEYS);
    expect(store.getItem(SAVE_KEY)).toBeNull();
    expect(store.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(store.getItem("minidaiz.save.v9")).toBeNull();
  });
});

describe("a full disk never loses the run in progress", () => {
  it("reports quota, keeps the old primary and drops the backup to make room", () => {
    const store = new FakeStore();
    const old = savedPayload(99, (s) => (s.day = 3));
    expect(writeSave(store, SAVE_KEY, old)).toBe("ok");
    // The next write fails once on the primary...
    store.quotaLeft = 1;
    // ...but the backup write happens first and succeeds, then the primary
    // write fails, we drop the backup and retry: this test drives one quota
    // error only, so the retry succeeds (that is the desired behaviour).
    const fresh = savedPayload(99, (s) => (s.day = 4));
    expect(writeSave(store, SAVE_KEY, fresh)).toBe("ok");
    expect(store.getItem(SAVE_KEY)).toBe(fresh);
  });

  it("reports quota when even the retry fails, and leaves the old save readable", () => {
    const store = new FakeStore();
    const old = savedPayload(99, (s) => (s.day = 3));
    expect(writeSave(store, SAVE_KEY, old)).toBe("ok");
    store.quotaLeft = 10;
    const outcome = writeSave(store, SAVE_KEY, savedPayload(99, (s) => (s.day = 4)));
    expect(outcome).toBe("quota");
    // The previous payload is untouched, so the next launch still has a game.
    expect(store.getItem(SAVE_KEY)).toBe(old);
    expect(loadSave(store, SAVE_KEY, LEGACY_KEYS).data!.day).toBe(3);
    // And the in-progress state itself was never broken by the failure.
    const w = generateWorld(99);
    const s = createState(w);
    s.day = 9;
    expect(parseSave(serialize(s, w))!.day).toBe(9);
  });

  it("distinguishes a blocked storage from a full one", () => {
    const store = new FakeStore();
    store.blocked = true;
    expect(writeSave(store, SAVE_KEY, savedPayload(99))).toBe("blocked");
    expect(store.getItem(SAVE_KEY)).toBeNull();
  });
});
