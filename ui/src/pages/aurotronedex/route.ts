import { defineSolidPage } from "../../app-route-types.tsx";

export const page = defineSolidPage("aurotronedex", () =>
  import("./aurotronedex-page.tsx").then((module) => module.AurotronedexPage),
);
