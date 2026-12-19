import type { Element } from "solid-js";

export function ChatSkillHubCardRow(props: { id: string; busy: boolean; children: Element }) {
  return (
    <div
      class="card row chat-skillhub-card"
      data-skillhub-id={props.id}
      aria-busy={props.busy ? "true" : "false"}
      onFocusIn={(event) => {
        if (
          event.target instanceof HTMLElement &&
          event.currentTarget.scrollWidth > event.currentTarget.clientWidth
        ) {
          event.target.scrollIntoView({
            block: "nearest",
            inline: "nearest",
            behavior: "instant",
          });
        }
      }}
    >
      {props.children}
    </div>
  );
}
