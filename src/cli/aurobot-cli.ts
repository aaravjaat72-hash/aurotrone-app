import type { Command } from "commander";
import { formatDocsHelp } from "./help-format.js";
import { registerQrCli } from "./qr-cli.js";

export function registerAurobotCli(program: Command) {
  const aurobot = program
    .command("aurobot")
    .description("Legacy aurobot command aliases")
    .addHelpText("after", () => formatDocsHelp("/cli/aurobot"));
  registerQrCli(aurobot);
}
