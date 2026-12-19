import { Type } from "typebox";
import { closedObject } from "./closed-object.js";
import { NonEmptyString } from "./primitives.js";

export const PluginCatalogSkillHubInstallSchema = closedObject({
  source: Type.Literal("skillhub"),
  packageName: NonEmptyString,
});

export const PluginCatalogOfficialInstallSchema = closedObject({
  source: Type.Literal("official"),
  pluginId: NonEmptyString,
});

export const PluginCatalogInstallActionSchema = Type.Union([
  PluginCatalogSkillHubInstallSchema,
  PluginCatalogOfficialInstallSchema,
]);
