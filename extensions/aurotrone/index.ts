import { definePluginEntry } from "aurotrone/plugin-sdk/plugin-entry";
import { createAurotroneTool } from "./src/aurotrone-tool.js";

export default definePluginEntry({
  id: "aurotrone",
  name: "Aurotrone",
  description: "Optional local shell helper tools",
  register(api) {
    api.registerTool(
      (ctx) => {
        if (ctx.sandboxed) {
          return null;
        }
        return createAurotroneTool();
      },
      { optional: true, workspaceAccess: "execute" },
    );
  },
});
