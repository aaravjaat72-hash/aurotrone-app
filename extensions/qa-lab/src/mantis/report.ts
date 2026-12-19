import path from "node:path";

type MantisReportLine = string | undefined;

export type MantisTaskboxReportSummary = {
  artifacts: {
    reportPath: string;
    screenshotPath?: string;
    summaryPath: string;
    videoPath?: string;
  };
  taskbox: {
    bin: string;
    createdLease: boolean;
    id: string;
    provider: string;
    recoveryLeaseCandidates?: string[];
    slug?: string;
    state?: string;
    vncCommand: string;
  };
  error?: string;
  finishedAt: string;
  outputDir: string;
  startedAt: string;
  status: "pass" | "fail";
};

export type MantisTaskboxRunResult = MantisTaskboxReportSummary["artifacts"] &
  Pick<MantisTaskboxReportSummary, "outputDir" | "status">;

export function renderMantisTaskboxReport(params: {
  afterArtifacts?: MantisReportLine[];
  artifactRows: MantisReportLine[];
  beforeArtifacts?: MantisReportLine[];
  taskboxRows?: MantisReportLine[];
  headerRows: MantisReportLine[];
  summary: MantisTaskboxReportSummary;
  title: string;
}) {
  const { summary } = params;
  const { taskbox } = summary;
  const lines = [
    `# ${params.title}`,
    "",
    `Status: ${summary.status}`,
    ...params.headerRows,
    `Output: ${summary.outputDir}`,
    `Started: ${summary.startedAt}`,
    `Finished: ${summary.finishedAt}`,
    "",
    "## Taskbox",
    "",
    `- Provider: ${taskbox.provider}`,
    `- Lease: ${taskbox.id}${taskbox.slug ? ` (${taskbox.slug})` : ""}`,
    `- Created by run: ${taskbox.createdLease}`,
    `- State: ${taskbox.state ?? "unknown"}`,
    ...(taskbox.recoveryLeaseCandidates?.length
      ? [
          `- Recovery candidates (inspect before cleanup): ${taskbox.recoveryLeaseCandidates.join(", ")}`,
        ]
      : []),
    `- VNC: \`${taskbox.vncCommand}\``,
    ...(params.taskboxRows ?? []),
    "",
    ...(params.beforeArtifacts ?? []),
    "## Artifacts",
    "",
    summary.artifacts.screenshotPath
      ? `- Screenshot: \`${path.basename(summary.artifacts.screenshotPath)}\``
      : "- Screenshot: missing",
    summary.artifacts.videoPath
      ? `- Video: \`${path.basename(summary.artifacts.videoPath)}\``
      : "- Video: missing",
    ...params.artifactRows,
    "",
    ...(params.afterArtifacts ?? []),
  ].filter((line) => line !== undefined);
  return `${lines.join("\n")}\n`;
}
