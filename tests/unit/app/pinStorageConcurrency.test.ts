import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendStoredPin,
  loadPins,
  mergeAndSavePins,
  PIN_ITEM_KEY_PREFIX,
  PINS_STORAGE_EVENT_KEY,
  removeStoredPin,
  saveRecoveryPin,
} from "../../../src/shared/infra/storage";
import { cloneTheme, defaultTheme, MAX_PIN_COUNT } from "../../../src/shared/model/models";

const createMockStorage = () => {
  const backing = new Map<string, string>();
  const storageMock = {
    get length() {
      return backing.size;
    },
    key: (i: number) => Array.from(backing.keys())[i] ?? null,
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => void backing.set(k, v),
    removeItem: (k: string) => void backing.delete(k),
  };
  return { backing, storageMock };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Multi-tab web pin persistence, migration, and capacity races", () => {
  it("updates a tab's recovery copy at capacity without replacing manual pins", () => {
    const { storageMock } = createMockStorage();
    vi.stubGlobal("window", { localStorage: storageMock });
    for (let i = 0; i < MAX_PIN_COUNT - 1; i++) {
      appendStoredPin({ ...defaultTheme, name: "Manual" });
    }
    const draft = cloneTheme(defaultTheme);
    const id = saveRecoveryPin(draft);
    expect(id).toBeTruthy();
    expect(saveRecoveryPin({ ...draft, name: "Overflow" })).toBeUndefined();
    draft.tokens.comment.color = "#eeeeee";
    expect(saveRecoveryPin(draft, id)).toBe(id);
    const pins = loadPins();
    expect(pins.filter((pin) => pin.name === "Manual")).toHaveLength(MAX_PIN_COUNT - 1);
    expect(pins.find((pin) => pin.meta.pinId === id)?.tokens.comment.color).toBe("#eeeeee");
  });

  it("preserves pins saved from two concurrent Studio tabs without overwriting", () => {
    const backing = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => backing.get(k) ?? null,
        setItem: (k: string, v: string) => void backing.set(k, v),
        removeItem: (k: string) => void backing.delete(k),
      },
    });

    const themeA = { ...cloneTheme(defaultTheme), name: "Tab A Variant" };
    const themeB = { ...cloneTheme(defaultTheme), name: "Tab B Variant" };

    const resA = appendStoredPin(themeA);
    const resB = appendStoredPin(themeB);

    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    expect(resA.pinId).toBeTruthy();
    expect(resB.pinId).toBeTruthy();
    expect(resA.pinId).not.toBe(resB.pinId);

    const loaded = loadPins();
    expect(loaded.map((p) => p.name)).toEqual(["Tab A Variant", "Tab B Variant"]);

    // Removing Tab A's pin by stable ID keeps Tab B's pin intact.
    const removed = removeStoredPin(loaded[0], 0);
    expect(removed.removed).toBe(true);
    expect(loadPins().map((p) => p.name)).toEqual(["Tab B Variant"]);
  });

  it("preserves interleaved multi-tab pins and prevents deleted pins from being resurrected", () => {
    const { backing, storageMock } = createMockStorage();
    vi.stubGlobal("window", { localStorage: storageMock });

    const pinA = appendStoredPin({ ...cloneTheme(defaultTheme), name: "Pin A" });
    const pinB = appendStoredPin({ ...cloneTheme(defaultTheme), name: "Pin B" });
    expect(pinA.ok && pinB.ok).toBe(true);

    // Simulate Tab A having a stale mirror write containing only Pin A — Pin B survives via its per-ID key.
    backing.set("huefy:pins:v1", JSON.stringify(pinA.pins));
    expect(
      loadPins()
        .map((p) => p.name)
        .sort(),
    ).toEqual(["Pin A", "Pin B"]);

    // Delete Pin A -> tombstone prevents a stale tab merge from resurrecting Pin A.
    const current = loadPins();
    const pinAIndex = current.findIndex((p) => p.name === "Pin A");
    const removed = removeStoredPin(current[pinAIndex], pinAIndex);
    expect(removed.removed).toBe(true);
    mergeAndSavePins(current);
    expect(loadPins().map((p) => p.name)).toEqual(["Pin B"]);
  });

  it("migrates legacy pins without pinId, preserves them, and never leaves a hidden 11th pin after delete", () => {
    const { backing, storageMock } = createMockStorage();
    vi.stubGlobal("window", { localStorage: storageMock });

    // Seed 1 legacy pin (no meta.pinId) directly into huefy:pins:v1.
    const legacyTheme = cloneTheme(defaultTheme);
    legacyTheme.name = "Legacy Pin";
    legacyTheme.meta = { createdAt: 1000, updatedAt: 1000 };
    backing.set(PINS_STORAGE_EVENT_KEY, JSON.stringify([legacyTheme]));

    // Add 8 normal pins -> total 9 pins (1 legacy + 8 normal).
    for (let i = 1; i <= MAX_PIN_COUNT - 2; i += 1) {
      const t = cloneTheme(defaultTheme);
      t.name = `Pin ${i}`;
      t.meta = { createdAt: 2000 + i, updatedAt: 2000 + i };
      const res = appendStoredPin(t);
      expect(res.ok && res.kind === "append").toBe(true);
    }
    expect(loadPins()).toHaveLength(MAX_PIN_COUNT - 1);
    expect(loadPins().some((p) => p.name === "Legacy Pin")).toBe(true);

    // Simulate a two-tab race at 9/10 pins: while Tab B writes its 10th pin
    // (createdAt: 3001), Tab A commits an earlier 10th pin (createdAt: 3000) into storage.
    let injectedSibling = false;
    const origSetItem = storageMock.setItem;
    storageMock.setItem = (k: string, v: string) => {
      if (!injectedSibling && k.startsWith("huefy.pin.item.v1.")) {
        injectedSibling = true;
        const sibling = cloneTheme(defaultTheme);
        sibling.name = "Pin 10 Sibling Winner";
        sibling.meta = { createdAt: 3000, updatedAt: 3000, pinId: "pin-00000002bc-0001-sibling" };
        backing.set(`huefy.pin.item.v1.${sibling.meta.pinId}`, JSON.stringify(sibling));
      }
      origSetItem(k, v);
    };

    const t11 = cloneTheme(defaultTheme);
    t11.name = "Pin 11 Race Loser";
    t11.meta = { createdAt: 3001, updatedAt: 3001 };
    const r11 = appendStoredPin(t11);
    storageMock.setItem = origSetItem;
    expect(r11.ok && r11.kind === "limit").toBe(true);

    const atCap = loadPins();
    expect(atCap).toHaveLength(MAX_PIN_COUNT);
    expect(atCap.some((p) => p.name === "Legacy Pin")).toBe(true);
    expect(atCap.some((p) => p.name === "Pin 10 Sibling Winner")).toBe(true);
    expect(atCap.some((p) => p.name === "Pin 11 Race Loser")).toBe(false);

    // Deleting 1 pin must result in 9 pins — no hidden 11th pin may reappear.
    removeStoredPin(atCap[0], 0);
    const afterDelete = loadPins();
    expect(afterDelete).toHaveLength(MAX_PIN_COUNT - 1);
    expect(afterDelete.some((p) => p.name === "Pin 11 Race Loser")).toBe(false);
  });

  it("preserves two legacy pins sharing name/time/bg/fg/keyword that differ only in string color", () => {
    const { backing, storageMock } = createMockStorage();
    vi.stubGlobal("window", { localStorage: storageMock });

    const leg1 = cloneTheme(defaultTheme);
    leg1.name = "Same Legacy";
    leg1.meta = { createdAt: 1000, updatedAt: 1000 };
    leg1.tokens.string.color = "#11aa22";

    const leg2 = cloneTheme(defaultTheme);
    leg2.name = "Same Legacy";
    leg2.meta = { createdAt: 1000, updatedAt: 1000 };
    leg2.tokens.string.color = "#cc3344";

    backing.set(PINS_STORAGE_EVENT_KEY, JSON.stringify([leg1, leg2]));

    const extra = cloneTheme(defaultTheme);
    extra.name = "New Pin";
    const res = appendStoredPin(extra);
    expect(res.ok && res.kind === "append").toBe(true);

    const loaded = loadPins();
    expect(loaded).toHaveLength(3);
    const stringColors = loaded.map((p) => p.tokens.string.color).sort();
    expect(stringColors).toContain("#11aa22");
    expect(stringColors).toContain("#cc3344");
  });

  it("reversed two-tab race at 9 pins never leaves 11 atomic keys or reveals a hidden pin after delete", () => {
    const { backing, storageMock } = createMockStorage();
    vi.stubGlobal("window", { localStorage: storageMock });

    for (let i = 1; i <= MAX_PIN_COUNT - 1; i += 1) {
      const t = cloneTheme(defaultTheme);
      t.name = `Pin ${i}`;
      t.meta = { createdAt: 2000 + i, updatedAt: 2000 + i };
      expect(appendStoredPin(t).kind).toBe("append");
    }

    // Reversed race: while current tab writes Pin A (earlier createdAt), sibling writes a later pinId first.
    let injected = false;
    const origSet = storageMock.setItem;
    storageMock.setItem = (k: string, v: string) => {
      if (!injected && k.startsWith(PIN_ITEM_KEY_PREFIX)) {
        injected = true;
        const sibling = cloneTheme(defaultTheme);
        sibling.name = "Sibling Later PinId";
        sibling.meta = { createdAt: 9999, updatedAt: 9999, pinId: "pin-zzzzzzzzzz-9999-later" };
        backing.set(`${PIN_ITEM_KEY_PREFIX}${sibling.meta.pinId}`, JSON.stringify(sibling));
      }
      origSet(k, v);
    };

    const pinA = cloneTheme(defaultTheme);
    pinA.name = "Pin A Earlier";
    pinA.meta = { createdAt: 1500, updatedAt: 1500 };
    appendStoredPin(pinA);
    storageMock.setItem = origSet;

    const atomicKeys = Array.from(backing.keys()).filter((k) => k.startsWith(PIN_ITEM_KEY_PREFIX));
    expect(atomicKeys).toHaveLength(MAX_PIN_COUNT);

    const visible = loadPins();
    expect(visible).toHaveLength(MAX_PIN_COUNT);
    removeStoredPin(visible[0], 0);
    expect(loadPins()).toHaveLength(MAX_PIN_COUNT - 1);
  });

  it("tombstones pruned overflow keys so stale sibling flush and delayed mirror never resurrect pruned pins", () => {
    const { backing, storageMock } = createMockStorage();
    vi.stubGlobal("window", { localStorage: storageMock });

    for (let i = 1; i <= MAX_PIN_COUNT - 1; i += 1) {
      const t = cloneTheme(defaultTheme);
      t.name = `Pin ${i}`;
      expect(appendStoredPin(t).kind).toBe("append");
    }

    const overflowPin = cloneTheme(defaultTheme);
    overflowPin.name = "Sibling Overflow";
    overflowPin.meta = { createdAt: 9999, updatedAt: 9999, pinId: "pin-zzzzzzzzzz-9999-overflow" };

    // Race: sibling injects overflowPin while current tab adds Pin 10; current tab prunes and tombstones overflowPin.
    let injected = false;
    const origSet = storageMock.setItem;
    storageMock.setItem = (k: string, v: string) => {
      if (!injected && k.startsWith(PIN_ITEM_KEY_PREFIX)) {
        injected = true;
        backing.set(`${PIN_ITEM_KEY_PREFIX}${overflowPin.meta.pinId}`, JSON.stringify(overflowPin));
      }
      origSet(k, v);
    };

    const pin10 = cloneTheme(defaultTheme);
    pin10.name = "Pin 10";
    appendStoredPin(pin10);
    storageMock.setItem = origSet;

    // Stale sibling now runs mergeAndSavePins with overflowPin and writes a delayed mirror containing overflowPin.
    mergeAndSavePins([...loadPins().slice(0, 9), overflowPin]);
    backing.set(PINS_STORAGE_EVENT_KEY, JSON.stringify([...loadPins().slice(0, 9), overflowPin]));

    const visible = loadPins();
    expect(visible).toHaveLength(MAX_PIN_COUNT);
    removeStoredPin(visible[0], 0);
    const afterDelete = loadPins();
    expect(afterDelete).toHaveLength(MAX_PIN_COUNT - 1);
    expect(afterDelete.some((p) => p.name === "Sibling Overflow")).toBe(false);
  });
});
