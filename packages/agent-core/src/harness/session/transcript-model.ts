export const AUROTRONE_TRANSCRIPT_ARTIFACT_PROVIDER = "aurotrone" as const;

export function isTranscriptArtifactProvider(provider: unknown): boolean {
  return provider === AUROTRONE_TRANSCRIPT_ARTIFACT_PROVIDER;
}
