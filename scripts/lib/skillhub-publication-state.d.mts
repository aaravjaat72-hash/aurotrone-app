export type SkillHubPublicationState =
  | { state: "published" | "absent" }
  | { state: "pending"; stage: "staging"; attemptId?: never }
  | { state: "pending"; stage: "checks" | "finalization"; attemptId: string }
  | { state: "failed"; attemptId?: string; recoverable: boolean };

export function isSkillHubPublishAttemptId(value: unknown): value is string;
export function classifySkillHubPublication(
  body: unknown,
  expected: { name: string; version: string },
): SkillHubPublicationState | null;

export function waitForSkillHubPublicVersion(
  entry: { name: string; version: string; attemptId?: string },
  options: {
    deadline: number;
    fetchImpl: typeof fetch;
    onState: (publication: SkillHubPublicationState) => void;
  },
): Promise<void>;
