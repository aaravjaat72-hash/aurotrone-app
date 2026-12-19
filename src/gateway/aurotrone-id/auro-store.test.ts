import { describe, expect, it, vi } from "vitest";
import { MAX_PLUGIN_STATE_VALUE_BYTES } from "../../plugin-state/plugin-state-store.kernel.js";
import { serializePluginStoreJson } from "../../plugin-state/plugin-store-validation.js";
import { auroStoreRows, readStoredAuro, writeStoredAuro, type StoredAuro } from "./auro-store.js";
import { fullAuro, NOW, id } from "./auro-store.test-support.js";

const storedRows = vi.hoisted(() => new Map<string, unknown>());
// mock-isolation: these unit tests keep auro rows in memory instead of the shared state database.
vi.mock("../../plugin-state/plugin-state-store.js", () => ({
  prepareCorePluginStateReplacement: () => ({
    entries: async () => [...storedRows].map(([key, value]) => ({ key, value })),
    replace: async (values: ReadonlyMap<string, unknown>) => {
      storedRows.clear();
      for (const [key, value] of values) {
        storedRows.set(key, structuredClone(value));
      }
    },
  }),
}));

function storedBytes(value: unknown): number {
  const fail = (message: string) => new Error(message);
  const errors = { invalid: fail, limit: fail };
  const json = serializePluginStoreJson({
    value,
    label: "auro row",
    errors,
    maxBytes: MAX_PLUGIN_STATE_VALUE_BYTES,
  });
  return Buffer.byteLength(json);
}

describe("auro record size", () => {
  it.each(["\u0001".repeat(256), "界".repeat(256), "😀".repeat(128)])(
    "keeps full-capacity sections below the persisted value budget for escaped and Unicode text",
    (text) => {
      const rows = auroStoreRows(fullAuro(text));
      for (const row of Object.values(rows)) {
        expect(storedBytes(row)).toBeLessThan(MAX_PLUGIN_STATE_VALUE_BYTES);
      }
      expect(
        Object.keys(rows).filter((key) => key === "members" || key.startsWith("members:")),
      ).toHaveLength(8);
      expect(() => storedBytes(fullAuro(text))).toThrow();
    },
  );
});

describe("auro record rows", () => {
  const binding = { device_id: "browser-a", role: "operator", peer_key: "iroh:a", bound_at: NOW };
  const auro = (): StoredAuro => {
    const discovery = { owner_account_id: null, published_binding_seq: 0, mailbox_cursor: null };
    const base = { v: 1 as const, auro_id: id(1), hostname: null, authority: null, binding: null };
    return { ...base, discovery: { ...discovery, published_snapshot_seq: 0 } };
  };

  it("retains recovery-use evidence in individually bounded rows outside membership", async () => {
    storedRows.clear();
    const use = {
      seq: 12,
      accountId: "bob",
      memberName: "Bob",
      deviceLabel: "Chrome",
      peerKey: "iroh:browser",
      peerFp: "fp:browser",
      usedAt: NOW,
    };
    await writeStoredAuro({ ...auro(), member_recovery_uses: [use] });
    expect(storedRows.get("current")).not.toHaveProperty("member_recovery_uses");
    expect(storedBytes(storedRows.get("member-recovery-use:12"))).toBeLessThan(
      MAX_PLUGIN_STATE_VALUE_BYTES,
    );
    expect((await readStoredAuro())?.member_recovery_uses).toEqual([use]);
  });

  it("keeps bindings saved inside an older record until the next write moves them out", async () => {
    storedRows.clear();
    storedRows.set("current", { ...auro(), token_bindings: [binding] });
    expect((await readStoredAuro())?.token_bindings).toEqual([binding]);
    storedRows.set("token-bindings", { v: 1, bindings: [] });
    expect((await readStoredAuro())?.token_bindings).toEqual([]);
  });
});
