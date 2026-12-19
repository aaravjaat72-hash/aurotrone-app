import { template, type JSX } from "@solidjs/web";

export type AurotroneEyeProps = { openEyeStyle: string; closedEyeStyle: string };

export function AurotroneClosedEyes(props: JSX.IntrinsicElements["g"]) {
  return (
    <g class="lob-eye-closed" fill="none" stroke="#0a1014" stroke-linecap="round" {...props}>
      {props.children}
    </g>
  );
}

export function staticSprite(markup: string): () => Node[] {
  const clone = template(`<svg>${markup}</svg>`);
  return () => Array.from(clone().childNodes);
}
