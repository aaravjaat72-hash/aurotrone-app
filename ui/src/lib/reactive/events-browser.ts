import { getAurotronedexEntries, subscribeAurotronedex } from "../../components/aurotrone-dex.ts";
import { projectSource } from "./projection.ts";

export function projectAurotronedex() {
  return projectSource(
    { read: getAurotronedexEntries, subscribe: subscribeAurotronedex },
    {
      read: (source) => source.read(),
      subscribe: (source, notify) => source.subscribe(notify),
      equality: "revision",
    },
  );
}
