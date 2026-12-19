import { afterEach, describe, expect, it, vi } from "vitest";
import { recordAurotroneVisit } from "../../components/aurotrone-dex.ts";
import { projectAurotronedex } from "./events-browser.ts";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("browser projections", () => {
  it("reads the browser-local dex and retires both storage and local event observers", () => {
    const projection = projectAurotronedex();
    cleanups.push(projection.dispose);
    expect(projection.read().size).toBe(0);
    const changed = vi.fn();
    const release = projection.subscribe(changed);
    recordAurotroneVisit("synthetic-red", { name: "Red" });
    expect(projection.read().get("synthetic-red")?.name).toBe("Red");
    expect(changed).toHaveBeenCalledOnce();
    localStorage.setItem(
      "aurotrone.control.aurotronedex.v1",
      JSON.stringify({ "synthetic-blue": { name: "Blue" } }),
    );
    const storageEvent = new StorageEvent("storage", { key: "aurotrone.control.aurotronedex.v1" });
    Object.defineProperty(storageEvent, "storageArea", { value: localStorage });
    window.dispatchEvent(storageEvent);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(projection.read().get("synthetic-blue")?.name).toBe("Blue");
    release();
    projection.dispose();
    changed.mockClear();
    recordAurotroneVisit("synthetic-green");
    window.dispatchEvent(storageEvent);
    expect(changed).not.toHaveBeenCalled();
    expect(projection.read().has("synthetic-green")).toBe(false);
  });
});
