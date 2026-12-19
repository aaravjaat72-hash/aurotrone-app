import { z } from "zod";

const InstallSourceSchema = z.union([
  z.literal("npm"),
  z.literal("archive"),
  z.literal("path"),
  z.literal("skillhub"),
  z.literal("git"),
]);

const InstallRecordShape = {
  source: InstallSourceSchema,
  spec: z.string().optional(),
  sourcePath: z.string().optional(),
  installPath: z.string().optional(),
  version: z.string().optional(),
  resolvedName: z.string().optional(),
  resolvedVersion: z.string().optional(),
  resolvedSpec: z.string().optional(),
  integrity: z.string().optional(),
  shasum: z.string().optional(),
  resolvedAt: z.string().optional(),
  installedAt: z.string().optional(),
  skillhubUrl: z.string().optional(),
  skillhubPackage: z.string().optional(),
  skillhubFamily: z.union([z.literal("code-plugin"), z.literal("bundle-plugin")]).optional(),
  skillhubChannel: z
    .union([z.literal("official"), z.literal("community"), z.literal("private")])
    .optional(),
  skillhubTrustDisposition: z
    .union([
      z.literal("clean"),
      z.literal("review-recommended"),
      z.literal("review-required"),
      z.literal("blocked"),
    ])
    .optional(),
  skillhubTrustScanStatus: z.string().optional(),
  skillhubTrustModerationState: z.string().optional(),
  skillhubTrustReasons: z.array(z.string()).optional(),
  skillhubTrustPending: z.boolean().optional(),
  skillhubTrustStale: z.boolean().optional(),
  skillhubTrustCheckedAt: z.string().optional(),
  skillhubTrustAcknowledgedAt: z.string().optional(),
  artifactKind: z.union([z.literal("legacy-zip"), z.literal("npm-pack")]).optional(),
  artifactFormat: z.union([z.literal("zip"), z.literal("tgz")]).optional(),
  npmIntegrity: z.string().optional(),
  npmShasum: z.string().optional(),
  npmTarballName: z.string().optional(),
  auropackSha256: z.string().optional(),
  auropackSpecVersion: z.number().int().nonnegative().optional(),
  auropackManifestSha256: z.string().optional(),
  auropackSize: z.number().int().nonnegative().optional(),
  gitUrl: z.string().optional(),
  gitRef: z.string().optional(),
  gitCommit: z.string().optional(),
} as const;

const InstallRecordSchema = z.object(InstallRecordShape);
export type InstallRecordBase = z.infer<typeof InstallRecordSchema>;

const SourceSnapshotDigestSchema = z.strictObject({
  contentDigest: z.string().regex(/^[a-f0-9]{64}$/),
  dependencyClosureDigest: z.string().regex(/^[a-f0-9]{64}$/),
});
const SourceSnapshotDigestRecordShape = z.record(z.string(), z.unknown());
const SourceSnapshotDigestsSchema = z
  .custom<Record<string, unknown>>(
    (value) => SourceSnapshotDigestRecordShape.safeParse(value).success,
  )
  .transform((value) => Object.entries(value))
  .pipe(z.array(z.tuple([z.string().min(1), SourceSnapshotDigestSchema])))
  .transform((entries) => Object.fromEntries(entries));

export const StrictPluginInstallRecordSchema = z.object({
  ...InstallRecordShape,
  source: z.union([InstallSourceSchema, z.literal("marketplace")]),
  contextEngineIdsByPlugin: z.record(z.string().min(1), z.array(z.string().min(1))).optional(),
  marketplaceName: z.string().optional(),
  marketplaceSource: z.string().optional(),
  marketplacePlugin: z.string().optional(),
  acceptedSurface: z
    .strictObject({
      channels: z.array(z.string().min(1)),
      providers: z.array(z.string().min(1)),
      tools: z.array(z.string().min(1)),
      contracts: z.array(z.string().min(1)),
      hooks: z.array(z.string().min(1)),
      mcpServers: z.array(z.string().min(1)),
      cliCommands: z.array(z.string().min(1)),
      cliBackends: z.array(z.string().min(1)),
      skills: z.array(z.string().min(1)),
      dangerousConfigFlags: z.array(z.string().min(1)),
    })
    .optional(),
  acceptedSurfaceHash: z.string().optional(),
  acceptedSurfaceAt: z.string().optional(),
  acceptedSurfaceIntegrity: z.string().optional(),
  sourceSnapshotDigests: SourceSnapshotDigestsSchema.optional(),
} as const);
export type PluginInstallRecord = z.infer<typeof StrictPluginInstallRecordSchema>;
export type PluginAcceptedDeclaredSurface = NonNullable<PluginInstallRecord["acceptedSurface"]>;
