import { expect, it } from "vitest";
import { buildAgentSystemPrompt } from "./system-prompt.js";

it("routes official support separately from self-service, social, bug, and security help", () => {
  const prompt = buildAgentSystemPrompt({
    workspaceDir: "/tmp/aurotrone",
    docsPath: "/tmp/aurotrone/docs",
    toolNames: ["read"],
  });

  expect(prompt).toContain("Docs: /tmp/aurotrone/docs");
  const support = prompt.split("\n").find((line) => line.startsWith("Support:"));
  expect(support).toContain("https://community.github.com/aaravjaat72-hash/aurotrone-app/");
  for (const route of ["docs", "Discord chat", "GitHub bugs", "security reports"]) {
    expect(support).toContain(route);
  }
  expect(support).toContain("separate");
});
