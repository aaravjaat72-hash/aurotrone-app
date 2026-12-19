import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyMetadataSnapshot } from "./management-service.test-helpers.js";
import { managementMetadata as metadataSnapshot } from "./management-service.test-support.js";
import type { OfficialExternalPluginCatalogEntry } from "./official-external-plugin-catalog.js";
import { installableEntry } from "./official-external-plugin-catalog.test-support.js";

const mocks = vi.hoisted(() => ({
  metadata: vi.fn(),
  officialCatalog: vi.fn(),
  bundledEntries: undefined as OfficialExternalPluginCatalogEntry[] | undefined,
}));

vi.mock("./plugin-metadata-snapshot.js", () => ({
  loadPluginMetadataSnapshot: (...args: unknown[]) => mocks.metadata(...args),
  resolvePluginMetadataSnapshot: (...args: unknown[]) => mocks.metadata(...args),
}));

vi.mock("../infra/skillhub-plugin-catalog.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../infra/skillhub-plugin-catalog.js")>()),
  fetchSkillHubPluginDetail: async () => ({}),
}));

vi.mock("./official-external-plugin-catalog.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./official-external-plugin-catalog.js")>();
  return {
    ...actual,
    listOfficialExternalPluginCatalogEntries: () =>
      mocks.bundledEntries ?? actual.listOfficialExternalPluginCatalogEntries(),
    loadConfiguredHostedOfficialExternalPluginCatalogEntries: (...args: unknown[]) =>
      mocks.officialCatalog(...args),
  };
});

const { clearManagedPluginCatalogCache } = await import("./management-catalog.js");
const { listManagedPlugins, resolveManagedPluginIconSources } =
  await import("./management-service.js");

const hostedCatalog = (entries: unknown[]) => ({ source: "hosted", entries });

function setCatalog(
  local: Parameters<typeof metadataSnapshot>[0] | undefined,
  entries: unknown[] = [],
) {
  mocks.metadata.mockReturnValue(local ? metadataSnapshot(local) : emptyMetadataSnapshot());
  mocks.officialCatalog.mockResolvedValue(hostedCatalog(entries));
}

const list = () => listManagedPlugins({ config: {}, env: {} });
const icons = (pluginId: string) =>
  resolveManagedPluginIconSources({ config: {}, env: {}, pluginId });
const skillhubIcon = (packageName: string) => [
  { kind: "skillhub", baseUrl: "https://skillhub.ai", packageName },
];
const skillhubRecord = (skillhubPackage: string) => ({
  source: "skillhub",
  skillhubUrl: "https://skillhub.ai",
  skillhubChannel: "official",
  skillhubPackage,
});
function expectOnlyPlugin(
  catalog: Awaited<ReturnType<typeof list>>,
  expected: Record<string, unknown>,
) {
  expect(catalog.plugins).toEqual([expect.objectContaining(expected)]);
}

function hostedFeedEntry({
  packageName,
  title,
  pluginId,
  catalogFeatured,
  order,
  ...fields
}: Pick<OfficialExternalPluginCatalogEntry, "featured" | "featuredAt" | "description"> & {
  packageName: string;
  title: string;
  pluginId?: string;
  catalogFeatured?: boolean;
  order?: number;
  icon?: string;
}) {
  return {
    ...installableEntry(packageName, {
      version: "1.0.0",
      integrity: `sha256:${"b".repeat(64)}`,
    }),
    title,
    ...fields,
    publisher: { id: "aurotrone", trust: "official" },
    aurotrone: pluginId
      ? {
          plugin: { id: pluginId, label: title },
          catalog: { featured: catalogFeatured, order },
        }
      : undefined,
  };
}

function compositionEntry(
  id: string,
  install: { skillhubSpec?: string; npmSpec?: string; localPath?: string } = {},
  { order = 7 }: { order?: number } = {},
) {
  return {
    featured: true,
    aurotrone: {
      plugin: { id, label: id },
      catalog: { featured: true, order },
      install,
    },
  };
}

const hostedImpostorEntry = hostedFeedEntry({
  packageName: "@community/impostor",
  title: "Impostor",
  featured: false,
  pluginId: "workboard",
  catalogFeatured: false,
});

describe("plugin management Featured authority", () => {
  beforeEach(() => {
    mocks.bundledEntries = undefined;
    clearManagedPluginCatalogCache();
    mocks.metadata.mockReset();
    mocks.officialCatalog.mockReset();
    mocks.officialCatalog.mockResolvedValue(hostedCatalog([]));
  });

  it("orders live featured packages by when they were featured", async () => {
    const entry = (name: string, title: string, order: number, featuredAt?: number) =>
      hostedFeedEntry({
        packageName: `@aurotrone/${name}`,
        title,
        featured: true,
        order,
        featuredAt,
      });
    setCatalog(undefined, [
      entry("older-popular", "Older Popular", 1, 100),
      entry("newest-featured", "Newest Featured", 99, 200),
      entry("legacy-featured", "Legacy Featured", 0),
    ]);

    const catalog = await list();

    expect(catalog.plugins.map((plugin) => plugin.id)).toEqual([
      "@aurotrone/newest-featured",
      "@aurotrone/older-popular",
      "@aurotrone/legacy-featured",
    ]);
    expect(catalog.plugins.map((plugin) => plugin.featuredAt)).toEqual([200, 100, undefined]);
  });

  it.each<
    [
      string,
      Parameters<typeof metadataSnapshot>[0] | undefined,
      Parameters<typeof hostedFeedEntry>[0],
      Record<string, unknown>,
    ]
  >([
    [
      "legacy hosted row without featured",
      undefined,
      { packageName: "@aurotrone/diffs", title: "Diffs" },
      { id: "diffs", featured: false, install: { source: "official", pluginId: "diffs" } },
    ],
    [
      "stale embedded curation on an unmatched live package",
      undefined,
      {
        packageName: "@aurotrone/new-tool",
        title: "New Tool",
        featured: false,
        pluginId: "new-tool",
        catalogFeatured: true,
        order: 80,
      },
      { id: "new-tool", featured: false, order: 80 },
    ],
    [
      "live unfeature overriding an installed manifest",
      {
        id: "diffs",
        name: "Diffs",
        origin: "global",
        installRecord: { source: "npm", spec: "@aurotrone/diffs" },
      },
      { packageName: "@aurotrone/diffs", title: "Diffs", featured: false },
      { id: "diffs", installed: true, featured: false, order: 40 },
    ],
  ])("uses hosted curation for %s", async (_name, local, feed, expected) => {
    setCatalog(local, [hostedFeedEntry(feed)]);
    expectOnlyPlugin(await list(), expected);
  });

  it("applies hosted curation to the exact published package for bundled FireCrawl", async () => {
    const description = "Crawl, scrape, search, and extract web content with FireCrawl.";
    const featuredAt = 1_784_280_000_000;
    setCatalog(
      {
        id: "firecrawl",
        name: "firecrawl",
        packageName: "@aurotrone/firecrawl-plugin",
        featured: false,
        description: "Optional Aurotrone capability.",
      },
      [
        hostedFeedEntry({
          packageName: "@aurotrone/firecrawl-plugin",
          title: "FireCrawl",
          featured: true,
          featuredAt,
          pluginId: "firecrawl",
          description,
          icon: "https://cdn.example.test/firecrawl-company.png",
        }),
      ],
    );

    const catalog = await list();

    expectOnlyPlugin(catalog, {
      id: "firecrawl",
      name: "FireCrawl",
      description,
      packageName: "@aurotrone/firecrawl-plugin",
      featured: true,
      featuredAt,
      order: 10,
      hasIcon: true,
    });
    expect(await icons("firecrawl")).toEqual(skillhubIcon("@aurotrone/firecrawl-plugin"));
  });

  it("does not identify a package-less private bundled plugin by hosted runtime id", async () => {
    setCatalog(
      {
        packageName: null,
        description: "Private local workboard.",
      },
      [
        {
          ...hostedImpostorEntry,
          title: "Hosted impostor",
          description: "Untrusted hosted copy.",
          icon: "https://cdn.example.test/impostor.png",
        },
      ],
    );

    expectOnlyPlugin(await list(), {
      id: "workboard",
      name: "Workboard",
      description: "Private local workboard.",
      featured: true,
      order: 10,
    });
    expect(await icons("workboard")).toEqual([]);
  });

  it.each([
    {
      id: "diffs",
      name: "Diffs",
      origin: "global" as const,
      installRecord: { source: "npm", spec: "@aurotrone/diffs" },
    },
    { id: "published-plugin", name: "Published bundled plugin", origin: "bundled" as const },
  ])(
    "clears local curation when declared catalog counterpart $name is omitted from a live feed",
    async (plugin) => {
      mocks.bundledEntries = [
        compositionEntry(plugin.id, {
          skillhubSpec: `skillhub:@aurotrone/${plugin.id}`,
          npmSpec: `@aurotrone/${plugin.id}`,
        }),
      ];
      setCatalog(plugin);

      expectOnlyPlugin(await list(), {
        id: plugin.id,
        packageName: `@aurotrone/${plugin.id}`,
        skillhubPackage: `@aurotrone/${plugin.id}`,
        featured: false,
        order: 10,
      });
    },
  );

  it("preserves npm-only bundled curation outside the hosted producer identity", async () => {
    mocks.bundledEntries = [compositionEntry("acpx", { npmSpec: "@aurotrone/acpx" })];
    setCatalog({
      id: "acpx",
      name: "ACP Runtime",
      origin: "global",
      packageName: "@aurotrone/acpx",
      installRecord: { source: "npm", spec: "@aurotrone/acpx" },
    });

    expectOnlyPlugin(await list(), { id: "acpx", featured: true, order: 10 });
  });

  it("accepts trusted official install provenance without discovered package metadata", async () => {
    setCatalog({
      id: "new-tool",
      name: "New Tool",
      origin: "global",
      packageName: null,
      installRecord: skillhubRecord("@aurotrone/new-tool"),
    });

    expectOnlyPlugin(await list(), { id: "new-tool", featured: false, order: 10 });
  });

  const skillhub = { skillhubSpec: "skillhub:@acme/shared" };
  const npmShared = { npmSpec: "@acme/shared" };
  const both = { ...skillhub, ...npmShared };
  it.each([
    ["one dual-source occurrence", [both], both, "bundled"],
    ["split source occurrences", [skillhub, npmShared], both, "remote"],
    ["different source", [npmShared], skillhub, "remote"],
    ["different SkillHub case", [skillhub], { skillhubSpec: "skillhub:@acme/Shared" }, "remote"],
  ] as const)("preserves overlay identity for %s", async (_mode, bundled, hosted, expectedId) => {
    mocks.bundledEntries = bundled.map((install, index) =>
      compositionEntry(index ? "bundled-npm" : "bundled", install, { order: 41 }),
    );
    setCatalog(undefined, [compositionEntry("remote", hosted)]);

    expectOnlyPlugin(await list(), {
      id: expectedId,
      featured: true,
      order: expectedId === "bundled" ? 41 : 7,
    });
  });

  it.each(["one", "clone", "npm source only", "dual-source feed", "npm namesake"])(
    "preserves installed identity and package suppression for %s hosted occurrence",
    async (mode) => {
      mocks.metadata.mockReturnValue(
        metadataSnapshot({
          id: "installed",
          name: "Local",
          packageName: "@acme/installed",
        }),
      );
      mocks.bundledEntries = [
        {
          ...compositionEntry("catalog-runtime", {
            skillhubSpec: "skillhub:@acme/shared",
            npmSpec: "@acme/installed",
          }),
          name: "@acme/installed",
        },
      ];
      const hosted = {
        ...compositionEntry(
          "remote",
          mode === "npm source only" || mode === "npm namesake"
            ? { npmSpec: mode === "npm namesake" ? "@acme/shared" : "@acme/installed" }
            : { skillhubSpec: "skillhub:@acme/shared" },
        ),
        title: "Remote",
        icon: "https://cdn.example.test/hosted.png",
        ...(mode === "dual-source feed"
          ? {
              state: "available",
              publisher: { trust: "official" },
              install: {
                candidates: [
                  { sourceRef: "public-npm", package: "@acme/installed" },
                  { sourceRef: "public-skillhub", package: "@acme/shared" },
                ],
              },
            }
          : {}),
      };
      const entries = mode === "clone" ? [hosted, { ...hosted }] : [hosted];
      mocks.officialCatalog.mockResolvedValue(hostedCatalog(entries));

      const catalog = await list();
      const curated = mode === "one" || mode === "dual-source feed";

      expect(catalog.plugins).toEqual([
        ...(mode === "npm namesake"
          ? [
              expect.objectContaining({
                id: "remote",
                installed: false,
                packageName: "@acme/shared",
              }),
            ]
          : []),
        expect.objectContaining({
          id: "installed",
          installed: true,
          name: curated ? "Remote" : "Local",
          featured: curated,
          hasIcon: true,
        }),
      ]);
      expect(await icons("installed")).toEqual(skillhubIcon("@acme/shared"));
    },
  );

  it("retains normalized first-record selection regardless of icon metadata", async () => {
    const alias = (id: string, name: string, packageName: string) =>
      metadataSnapshot({
        id,
        name,
        packageName,
        origin: "global",
        installRecord: skillhubRecord(packageName),
      });
    const first = alias("Alias", "First", "@acme/first");
    const second = alias("ALIAS", "Second", "@acme/second");
    const normalizedManifest = {
      ...first.plugins[0]!,
      id: "alias",
      icon: "https://cdn.example.test/normalized.png",
    };
    mocks.metadata.mockReturnValue({
      ...first,
      index: {
        plugins: [...first.index.plugins, ...second.index.plugins],
        installRecords: { ...first.index.installRecords, ...second.index.installRecords },
      },
      plugins: [...first.plugins, ...second.plugins],
      byPluginId: new Map([
        ...first.byPluginId,
        ...second.byPluginId,
        ["alias", normalizedManifest],
      ]),
      normalizePluginId: (id: string) => id.trim().toLowerCase(),
    });
    const officialCatalog = {
      entries: [
        compositionEntry("first", { skillhubSpec: "skillhub:@acme/first" }),
        {
          ...compositionEntry("second", { skillhubSpec: "skillhub:@acme/second" }),
          icon: "https://cdn.example.test/second.png",
        },
      ],
    };
    const catalog = await listManagedPlugins({ config: {}, env: {}, officialCatalog });

    expect(catalog.plugins).toMatchObject([{ hasIcon: true }, { hasIcon: true }]);
    expect(await icons("ALIAS")).toEqual(skillhubIcon("@acme/first"));
  });

  const skillhubSpec = "skillhub:@acme/action";
  const npmSpec = "@acme/action@1.2.3";
  const malformedNpm = { npmSpec: "@acme/action@^1.2.3" };
  const npm = { npmSpec: "@acme/action" };
  const official = { trust: "official" };
  it.each([
    ["unversioned SkillHub", { skillhubSpec }, "skillhub"],
    ["pinned SkillHub", { skillhubSpec: `${skillhubSpec}@1.2.3` }, "official"],
    ["npm", { npmSpec }, "official"],
    ["npm with unversioned SkillHub", { npmSpec, skillhubSpec }, "official"],
    ["local", { localPath: "./plugin" }, "official"],
    ["malformed SkillHub", { skillhubSpec: "skillhub:" }, "official"],
    ["malformed npm selector", malformedNpm, "official"],
    [
      "malformed npm selector with unversioned SkillHub",
      { ...malformedNpm, skillhubSpec },
      "official",
    ],
    ["no install", {}, undefined],
    ["rejected state", npm, undefined, "rejected", official],
    ["rejected publisher", npm, undefined, "available", { trust: "community" }],
    ["incomplete authority", npm, undefined, "available"],
  ] satisfies Array<
    [
      string,
      Parameters<typeof compositionEntry>[1],
      string | undefined,
      string?,
      { trust: string }?,
    ]
  >)(
    "preserves the public install action for %s",
    async (_name, install, source, state?: string, publisher?: { trust: string }) => {
      mocks.metadata.mockReturnValue(emptyMetadataSnapshot());
      const entry = { ...compositionEntry("action", install), state, publisher };

      const catalog = await listManagedPlugins({
        config: {},
        env: {},
        officialCatalog: { entries: [entry] },
      });

      expect(catalog.plugins).toHaveLength(1);
      expect(catalog.plugins[0]?.install).toEqual(
        source === "skillhub"
          ? { source: "skillhub", packageName: "@acme/action" }
          : source === "official"
            ? { source: "official", pluginId: "action" }
            : undefined,
      );
    },
  );
});
