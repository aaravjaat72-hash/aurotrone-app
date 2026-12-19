import { dynamic, type JSX } from "@solidjs/web";
import { createMemo, Show } from "solid-js";
import { isThemeCritterId } from "../../../packages/gateway-protocol/src/theme.ts";
import { aurotroneHonorific } from "./aurotrone-dex.ts";
import { AurotroneSvg } from "./aurotrone-pet-artwork.tsx";
import type {
  AurotronePasserKind,
  AurotronePetLook,
  AurotronePetPaletteId,
} from "./aurotrone-pet-contract.ts";
import { createAurotronePetLook, aurotroneLookStyle, aurotronePetName } from "./aurotrone-pet-identity.ts";
import type { AurotronePetOwner } from "./aurotrone-pet-owner.ts";
import { aurotroneLanePoint, aurotroneTravelDuration } from "./aurotrone-pet-scene.ts";
import { Balloon, BottleSvg, PASSER_SPRITES, PASSER_TITLES } from "./aurotrone-pet-sprites.tsx";
import { PluginThemeArtwork } from "./plugin-theme-artwork.tsx";
import {
  THEME_CRITTER_SPRITES,
  THEME_CRITTER_TITLES,
  themeCritterBaseStyle,
} from "./theme-flair-artwork.tsx";

const PASSER_SPRITES_BY_KIND: Partial<Record<string, () => JSX.Element>> = {
  ...PASSER_SPRITES,
  ...THEME_CRITTER_SPRITES,
};
const PASSER_LABELS: Partial<Record<string, string>> = {
  ...PASSER_TITLES,
  ...THEME_CRITTER_TITLES,
};

function strangerLookFor(seed: number, own: AurotronePetPaletteId): AurotronePetLook {
  for (let offset = 1; offset <= 24; offset++) {
    const look = createAurotronePetLook((seed + offset * 7919) >>> 0);
    if (look.palette.id !== own) {
      return look;
    }
  }
  return createAurotronePetLook((seed + 1) >>> 0);
}

function aurotronePetSpriteStyle(
  look: AurotronePetLook,
  scale: number,
  spotPct: number,
  facing: 1 | -1,
) {
  return [
    aurotroneLookStyle(look),
    `--lob-scale:${scale}`,
    `--lob-x:${spotPct}%`,
    `--lob-face:${facing}`,
  ].join(";");
}

export type AurotronePetSceneProps = NonNullable<ReturnType<AurotronePetOwner["snapshot"]>["scene"]>;

export function AurotronePetScene(props: { scene: AurotronePetSceneProps | null }) {
  return <Show when={props.scene}>{(scene) => <Scene {...scene()} />}</Show>;
}

function Sprite(props: AurotronePetSceneProps & { twin: boolean }) {
  const visual = createMemo(() => {
    const args = props;
    const twin = props.twin;
    const lane = args.scene[args.anchor] ?? args.scene.top!;
    const dressed =
      args.anniversary && args.look.accessory !== "party"
        ? { ...args.look, accessory: "party" as const }
        : args.look;
    const classes = [
      "aurotrone-pet",
      `aurotrone-pet--${args.mode}`,
      `aurotrone-pet--palette-${args.look.palette.id}`,
      twin ? "aurotrone-pet--twin" : "",
      dressed.accessory === "party" ? "aurotrone-pet--party" : "",
      args.look.shiny ? "aurotrone-pet--shiny" : "",
      args.elder ? "aurotrone-pet--elder" : "",
      args.presence === "leaving" ? "aurotrone-pet--away" : "",
      args.entering ? "aurotrone-pet--entering" : "",
      args.entering && args.entrance !== "walk" ? `aurotrone-pet--enter-${args.entrance}` : "",
      args.grumpy ? "aurotrone-pet--grumpy" : "",
      args.vigil ? "aurotrone-pet--vigil" : "",
      args.act ? `aurotrone-pet--act-${args.act}` : "",
    ];
    const point = aurotroneLanePoint(lane, args.spotPct);
    if (twin) {
      point.x = Math.max(lane.start, Math.min(lane.end, point.x - args.facing * 28));
    }
    const scale = twin ? args.look.scale * 0.55 : args.look.scale;
    const style = `${aurotronePetSpriteStyle(args.look, scale, args.spotPct, args.facing)};--lob-x:${point.x}px;--lob-y:${point.y}px${twin ? ";--lob-act-delay:0.18s" : ""}`;
    const travel = args.travel;
    const travelStyle = travel
      ? `--lob-from-x:${travel.from.x - travel.to.x}px;--lob-from-y:${travel.from.y - travel.to.y}px;--lob-travel-ms:${aurotroneTravelDuration(travel)}ms${twin ? ";animation-delay:0.18s" : ""}`
      : "";
    const honorific = aurotroneHonorific(args.familiarityVisits);
    const baseName = args.nameOverride ?? aurotronePetName(args.look, args.seed);
    const titled = honorific ? `${honorific} ${baseName}` : baseName;
    const name = args.look.shiny ? `✦ ${titled}` : titled;
    const bindle = args.movingDay && !twin;
    const title = twin
      ? `${name} Jr.`
      : bindle
        ? `${name} · just moved in`
        : args.flavor
          ? `${name} · ${args.flavor}`
          : name;
    return { dressed, classes, style, travel, travelStyle, bindle, title };
  });
  return (
    <div
      class={[
        "aurotrone-pet__motion",
        visual().travel && `aurotrone-pet__motion--${visual().travel?.hop ? "hop" : "walk"}`,
      ]}
      style={visual().travelStyle}
    >
      <div
        ref={(element) => {
          if (!props.twin) {
            props.onSprite?.(element);
          }
        }}
        class={visual().classes}
        style={visual().style}
        aria-hidden="true"
        title={visual().title}
        onPointerDown={(event) => {
          if (event.button === 2) {
            event.preventDefault();
          }
          props.onPointerDown(event);
        }}
        onPointerUp={(event) => props.onPointerUp(event)}
        onPointerCancel={() => props.onPointerCancel()}
        onPointerLeave={() => props.onPointerCancel()}
        onContextMenu={(event) => props.onContextMenu(event)}
      >
        <div class="aurotrone-pet__body">
          <AurotroneSvg
            look={visual().dressed}
            grumpy={props.grumpy}
            bindle={visual().bindle}
            sailorCap={props.sailorDay}
          />
          <Show when={props.entering && props.entrance === "balloon"}>
            <Balloon />
          </Show>
          <Show when={props.entering && props.entrance === "bubble"}>
            <span class="aurotrone-pet__entry-bubble" />
          </Show>
          <Show when={props.look.shiny}>
            <span class="aurotrone-pet__sparkle" style="--i:0;left:12%;bottom:64%">
              ✦
            </span>
            <span class="aurotrone-pet__sparkle" style="--i:1;left:76%;bottom:82%">
              ✦
            </span>
          </Show>
          <span class="aurotrone-pet__z" style="--i:0">
            z
          </span>
          <span class="aurotrone-pet__z" style="--i:1">
            z
          </span>
          <span class="aurotrone-pet__z" style="--i:2">
            Z
          </span>
          <span class="aurotrone-pet__bubble" style="--i:0" />
          <span class="aurotrone-pet__bubble" style="--i:1" />
          <span class="aurotrone-pet__bubble" style="--i:2" />
          <span class="aurotrone-pet__heart">♥</span>
          <svg class="aurotrone-pet__broom" viewBox="0 0 24 40" aria-hidden="true">
            <path d="M12 2 L12 24" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round" />
            <path d="M6 24 L18 24 L21 38 L3 38 Z" fill="#e8b04b" />
            <path
              d="M7.5 28 L6.5 36 M12 28 L12 36 M16.5 28 L17.5 36"
              stroke="#b6791f"
              stroke-width="1.5"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

function Scene(args: AurotronePetSceneProps) {
  const view = createMemo(() => {
    const showSprites = args.residentEnabled && args.presence !== "out";
    const showShell =
      args.residentEnabled &&
      args.shellVisible &&
      args.visitsEnabled &&
      !args.dismissed &&
      (args.shellAnchor === "top" || (args.floorEnabled && args.scene.floor !== null));
    const passerArtwork =
      args.passer && !isThemeCritterId(args.passer.kind)
        ? args.critterArtwork?.[args.passer.kind]
        : undefined;
    const stranger = args.passer?.kind === "stranger" && !passerArtwork;
    const showPasser =
      args.passer !== null &&
      args.visitsEnabled &&
      (args.residentEnabled || !stranger) &&
      !args.dismissed &&
      (args.passer.anchor === "top" || (args.floorEnabled && args.scene.floor !== null));
    const showBottle = args.bottle !== null && args.visitsEnabled && !args.dismissed;
    const shellStyle = aurotronePetSpriteStyle(
      args.look,
      args.shellScale,
      args.shellSpotPct,
      args.facing,
    );
    const shellPoint = aurotroneLanePoint(args.scene[args.shellAnchor], args.shellSpotPct);
    const passerLook = stranger ? strangerLookFor(args.seed, args.look.palette.id) : args.look;
    const passerClasses = args.passer
      ? [
          "aurotrone-pet aurotrone-pet--passer",
          stranger
            ? `aurotrone-pet--palette-${passerLook.palette.id}`
            : `aurotrone-pet--${args.passer.kind}`,
          stranger && passerLook.shiny ? "aurotrone-pet--shiny" : "",
          args.passer.direction === 1 ? "aurotrone-pet--passer-ltr" : "aurotrone-pet--passer-rtl",
          args.passer.hops && args.scene.passage ? "aurotrone-pet--passer-hop" : "",
        ]
      : "";
    const passerLane = args.passer ? args.scene[args.passer.anchor] : null;
    const passingGap =
      args.passer?.hops && args.scene.passage
        ? args.scene.passage
        : [passerLane?.start ?? 0, passerLane?.end ?? 0];
    const fromX = args.passer?.direction === 1 ? passingGap[0] : passingGap[1];
    const toX = args.passer?.direction === 1 ? passingGap[1] : passingGap[0];
    const passerStyle = args.passer
      ? `${passerBaseStyle(args.passer.kind, args.passer.direction, passerLook, Boolean(passerArtwork))};--lob-cross:${args.passer.crossMs}ms;--lob-cross-from:${fromX}px;--lob-cross-to:${toX}px;--lob-y:${passerLane?.y ?? 0}px`
      : "";
    const passerSprite =
      args.passer && Object.hasOwn(PASSER_SPRITES_BY_KIND, args.passer.kind)
        ? PASSER_SPRITES_BY_KIND[args.passer.kind]
        : undefined;
    const passerTitle =
      args.passer && Object.hasOwn(PASSER_LABELS, args.passer.kind)
        ? PASSER_LABELS[args.passer.kind]
        : undefined;
    const bottlePoint = aurotroneLanePoint(args.scene.top, args.bottle?.spotPct ?? 50);
    return {
      showSprites,
      showShell,
      showPasser,
      showBottle,
      shellStyle,
      shellPoint,
      passerLook,
      passerArtwork,
      stranger,
      passerClasses,
      passerStyle,
      passerSprite,
      passerTitle,
      bottlePoint,
    };
  });
  const Passer = dynamic(() => view().passerSprite);
  return (
    <Show when={args.scene.top}>
      <Show when={view().showShell}>
        <div
          class="aurotrone-pet aurotrone-pet--shell"
          style={`${view().shellStyle};--lob-x:${view().shellPoint.x}px;--lob-y:${view().shellPoint.y}px`}
          aria-hidden="true"
        >
          <div class="aurotrone-pet__body">
            <AurotroneSvg look={args.look} shell />
          </div>
        </div>
      </Show>
      <Show when={view().showBottle && args.bottle}>
        {(bottle) => (
          <div
            class={["aurotrone-bottle", { "aurotrone-bottle--open": bottle().opened }]}
            style={`--lob-x:${view().bottlePoint.x}px`}
            title={bottle().opened ? bottle().fortune : "a message in a bottle"}
            aria-hidden="true"
            onPointerDown={() => args.onBottleOpen()}
          >
            <BottleSvg opened={bottle().opened} />
          </div>
        )}
      </Show>
      <Show when={view().showSprites}>
        <Sprite {...args} twin={false} />
      </Show>
      <Show when={view().showSprites && args.twinPlanned}>
        <Sprite {...args} twin />
      </Show>
      <Show when={view().showPasser}>
        <div
          class={view().passerClasses}
          style={view().passerStyle}
          aria-hidden="true"
          title={view().passerArtwork?.title ?? view().passerTitle ?? args.passer?.kind}
        >
          <div class="aurotrone-pet__body">
            <Show
              when={view().passerArtwork}
              fallback={
                <Show when={view().stranger} fallback={<Passer />}>
                  <AurotroneSvg look={view().passerLook} standalone />
                </Show>
              }
            >
              {(artwork) => <PluginThemeArtwork url={artwork().url} class="aurotrone-pet__svg" />}
            </Show>
          </div>
        </div>
      </Show>
    </Show>
  );
}

function passerBaseStyle(
  kind: AurotronePasserKind,
  direction: 1 | -1,
  passerLook: AurotronePetLook,
  pluginArtwork: boolean,
): string {
  if (pluginArtwork) {
    return `--lob-scale:1.8;--lob-w:1;--lob-h:1;--lob-face:${direction}`;
  }
  if (kind === "stranger") {
    return aurotronePetSpriteStyle(passerLook, Math.min(passerLook.scale, 2), 0, direction);
  }
  if (isThemeCritterId(kind)) {
    return themeCritterBaseStyle(kind, direction);
  }
  const fixed: Partial<Record<string, string>> = {
    crab: "--lob-scale:2;--lob-w:1;--lob-h:0.82;--lob-face:1",
    snail: `--lob-scale:1.7;--lob-w:1;--lob-h:0.9;--lob-face:${direction}`,
    duck: `--lob-scale:1.9;--lob-w:1;--lob-h:1;--lob-face:${direction}`,
    jellyfish: "--lob-scale:1.7;--lob-w:0.9;--lob-h:1.1;--lob-face:1",
  };
  return (
    (Object.hasOwn(fixed, kind) ? fixed[kind] : undefined) ??
    `--lob-scale:1.8;--lob-w:1;--lob-h:1;--lob-face:${direction}`
  );
}
