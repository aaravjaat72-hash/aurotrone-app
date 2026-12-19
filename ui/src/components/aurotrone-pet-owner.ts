import { isAurotroneDay } from "../../../src/shared/aurotrone-day.js";
import { patchSettings } from "../app/settings.ts";
import { listen } from "../lib/reactive/listener.ts";
import * as dex from "./aurotrone-dex.ts";
import * as contract from "./aurotrone-pet-contract.ts";
import type { AurotronePetDismissMenuPosition } from "./aurotrone-pet-dismiss-menu.tsx";
import * as aurotroneLook from "./aurotrone-pet-identity.ts";
import { AurotronePetInteractions } from "./aurotrone-pet-interactions.ts";
import * as plans from "./aurotrone-pet-plans.ts";
import {
  AurotroneComposerGeometry,
  aurotroneTravelDuration,
  type AurotroneSceneTravel,
  type AurotroneSceneMove,
} from "./aurotrone-pet-scene.ts";
import { AurotronePetTimers } from "./aurotrone-pet-timers.ts";
import { AurotroneLedgeTraffic } from "./aurotrone-pet-traffic.ts";

type ResidentTimer =
  | "idleTimer"
  | "actEndTimer"
  | "enterTimer"
  | "visitTimer"
  | "leaveTimer"
  | "shellTimer"
  | "vigilTimer";

export class AurotronePetOwner {
  private act: plans.AurotronePetAct | null = null;
  private spotPct = 80;
  private facing: 1 | -1 = 1;
  private entering = false;
  private entrance: contract.AurotronePetEntrance = "walk";
  private presence: "out" | "in" | "leaving" = "out";
  private anchor: plans.AurotronePetAnchor = "top";
  private readonly geometry = new AurotroneComposerGeometry(
    this.host,
    () => this.host.composerElements?.() ?? null,
    () => this.inputs.residentEnabled && this.twinPlanned,
    () => this.refresh(),
  );
  private travel: AurotroneSceneTravel | null = null;
  private travelScene = this.geometry.scene;
  private motionRng: () => number = aurotroneLook.mulberry32(0);
  private passerAnchor: plans.AurotronePetAnchor = "top";
  private passerHops = false;
  private shellAnchor: plans.AurotronePetAnchor = "top";
  private scheduledVisiting = false;
  private dismissed = false;
  private dismissMenuPosition: AurotronePetDismissMenuPosition | null = null;
  private grumpy = false;
  private vigil = false;
  private outcomePresenceOwner: "vigil" | null = null;
  private movingDay = false;
  private movingDayChecked = false;
  private anniversary = false;
  private sailorDay = false;
  private identity: plans.AurotroneLoadIdentity | null = null;
  private entranceRng: () => number = aurotroneLook.mulberry32(0);
  private readonly traffic = new AurotroneLedgeTraffic(() => this.refresh(), {
    visitsEnabled: () => this.inputs.visitsEnabled && !this.dismissed,
    passerOptions: () => ({
      critters: this.inputs.critters,
      strangers: this.inputs.residentEnabled,
      critterArtwork: this.inputs.critterArtwork,
    }),
    onPasserStart: (plan) => {
      this.passerAnchor =
        plan.floor && this.inputs.floorEnabled && this.geometry.scene.floor ? "floor" : "top";
      this.passerHops =
        this.passerAnchor === "floor" && plan.hops && this.geometry.scene.passage !== null;
    },
    onPasserFacing: (facing) => {
      if (this.presence === "in" && this.act !== "scuttle" && !this.vigil) {
        this.facing = facing;
      }
    },
    onPasserMidCross: () => {
      const reaction =
        this.familiarity.tier === "friend"
          ? "wave"
          : this.familiarity.tier === "shy"
            ? "peek"
            : null;
      if (
        reaction === null ||
        this.presence !== "in" ||
        this.act !== null ||
        this.vigil ||
        this.inputs.mode !== "idle" ||
        plans.prefersReducedMotion()
      ) {
        return;
      }
      this.performAct(reaction);
    },
    onPasserDone: () => this.scheduleNextAct(),
  });
  private readonly interactions = new AurotronePetInteractions({
    soundsEnabled: () => this.inputs.soundsEnabled,
    canHuff: () => this.inputs.mode !== "offline",
    canGaze: () => this.presence === "in" && this.act === null && !this.vigil,
    onGrumpyChange: (grumpy) => {
      this.grumpy = grumpy;
      this.refresh();
    },
    onAct: (act) => {
      this.performAct(act);
      this.refresh();
    },
    onFacing: (facing) => {
      this.facing = facing;
      this.refresh();
    },
    onHuff: () => {
      this.timers.clear("visitTimer", "leaveTimer");
      this.scheduledVisiting = false;
      this.armArrival(
        aurotroneLook.randomBetween(this.visitRng, plans.VISIT_GAP_MS[0], plans.VISIT_GAP_MS[1]),
      );
      this.refresh();
    },
  });
  private shellVisible = false;
  private shellSpotPct = 50;
  private shellScale = 2;
  private molted = false;
  private moltPlanned = false;
  private twinPlanned = false;
  private familiarity: dex.AurotroneFamiliarity = {
    tier: "regular",
    wary: false,
    visits: 0,
    shoos: 0,
  };
  private greetedThisLoad = false;

  private look: contract.AurotronePetLook | null = null;
  private rng: () => number = aurotroneLook.mulberry32(0);
  private visitRng: () => number = aurotroneLook.mulberry32(0);
  private readonly timers = new AurotronePetTimers<ResidentTimer>(() => this.refresh());
  private restartPending = false;

  private active = false;
  private stopVisibility?: () => void;
  private render?: () => void;

  constructor(
    private readonly host: HTMLElement & Pick<contract.AurotronePetProps, "composerElements">,
    private readonly disableVisits: () => void,
    private inputs: Readonly<contract.AurotronePetProps>,
  ) {}

  connect() {
    this.look = null;
    this.active = true;
    this.geometry.connect();
    this.traffic.connect();
    this.interactions.connect();
    this.stopVisibility = listen(document, "visibilitychange", this.handleVisibilityChange);
  }

  dispose() {
    this.active = false;
    this.stopVisibility?.();
    this.stopVisibility = undefined;
    this.clearActTimers();
    this.restartPending = false;
    this.scheduledVisiting = false;
    this.presence = "out";
    this.act = null;
    this.timers.clear("visitTimer", "leaveTimer", "shellTimer", "vigilTimer");
    this.geometry.dispose();
    this.traffic.dispose();
    this.interactions.dispose();
  }

  subscribe(listener: () => void) {
    this.render = listener;
    return () => {
      this.render = undefined;
    };
  }

  private publish() {
    this.render?.();
  }

  update(props: contract.AurotronePetProps) {
    const previous = this.inputs;
    this.inputs = props;
    this.reconcile(previous);
    if (this.active) {
      this.publish();
    }
  }

  private refresh() {
    if (!this.active) {
      return;
    }
    this.reconcile();
    this.publish();
  }

  private wantsVisible(): boolean {
    return (
      this.inputs.visitsEnabled &&
      this.inputs.residentEnabled &&
      !this.dismissed &&
      (this.inputs.mode === "offline" ||
        this.vigil ||
        this.outcomePresenceOwner !== null ||
        this.scheduledVisiting)
    );
  }

  private reconcile(previous = this.inputs) {
    if (!this.active) {
      return;
    }
    const seedChanged = this.look === null || !Object.is(previous.seed, this.inputs.seed);
    if (seedChanged) {
      this.look = aurotroneLook.createAurotronePetLook(this.inputs.seed);
      this.rng = aurotroneLook.mulberry32(this.inputs.seed ^ 0x9e3779b9);
      this.motionRng = aurotroneLook.mulberry32(this.inputs.seed ^ 0xf1002);
      this.visitRng = aurotroneLook.mulberry32(this.inputs.seed ^ 0x5eaf00d);
      this.entranceRng = aurotroneLook.mulberry32((this.inputs.seed ^ 0xe27a) >>> 0);
      this.identity = plans.resolveAurotroneLoadIdentity(this.inputs.seed, this.look);
      this.look = this.identity.look;
      this.spotPct = this.look.spotPct;
      this.facing = this.look.facing;
      this.clearActTimers();
      this.act = null;
      this.dismissed = false;
      this.dismissMenuPosition = null;
      this.presence = "out";
      this.molted = false;
      this.shellVisible = false;
      this.timers.clear("shellTimer");
      this.moltPlanned = plans.isAurotroneMoltLoad(this.inputs.seed) && !this.identity.elder;
      this.twinPlanned = plans.isAurotroneTwinLoad(this.inputs.seed);
      this.geometry.scheduleMeasure();
      this.familiarity = dex.getAurotroneFamiliarity();
      this.sailorDay = isAurotroneDay(new Date());
      this.greetedThisLoad = false;
      this.scheduleVisits();
      this.traffic.reset(this.inputs.seed);
      this.vigil = false;
      this.outcomePresenceOwner = null;
      this.trackVigil();
    } else if (previous.mode !== this.inputs.mode) {
      const finished = previous.mode === "busy" && this.inputs.mode === "idle";
      const presenceOwner = finished && this.vigil ? "vigil" : null;
      this.trackVigil();
      if (this.presence === "in" && !plans.prefersReducedMotion()) {
        const finishAct = plans.resolveAurotroneFinishAct(this.inputs.runOutcome);
        this.performAct(finished ? finishAct : "startle", presenceOwner);
      }
    }
    if (
      previous.visitsEnabled !== this.inputs.visitsEnabled ||
      previous.residentEnabled !== this.inputs.residentEnabled
    ) {
      if (this.inputs.visitsEnabled && !previous.visitsEnabled) {
        this.dismissed = false;
        this.traffic.reset(this.inputs.seed);
      }
      if (!this.inputs.visitsEnabled || !this.inputs.residentEnabled) {
        this.clearActTimers();
        this.timers.clear("visitTimer", "leaveTimer");
        this.interactions.suspend();
        this.timers.clear("shellTimer", "vigilTimer");
        this.shellVisible = false;
        this.vigil = false;
        this.outcomePresenceOwner = null;
        this.dismissMenuPosition = null;
        this.scheduledVisiting = false;
        this.presence = "out";
        this.act = null;
        this.entering = false;
        this.restartPending = false;
      } else if (!previous.visitsEnabled || !previous.residentEnabled) {
        this.scheduleVisits();
        this.trackVigil();
      }
    }
    const previousCritters = previous.critters ?? [];
    const critters = this.inputs.critters ?? [];
    const crittersChanged =
      previous.critters !== this.inputs.critters &&
      (previousCritters.length !== critters.length ||
        previousCritters.some((kind, index) => kind !== critters[index]));
    if (
      !seedChanged &&
      (previous.residentEnabled !== this.inputs.residentEnabled || crittersChanged)
    ) {
      this.traffic.replanPasser(this.inputs.seed);
      this.geometry.scheduleMeasure();
    }
    if (this.inputs.residentEnabled && !this.movingDayChecked && this.inputs.gatewayVersion) {
      this.movingDayChecked = true;
      this.movingDay = plans.detectAurotroneMovingDay(this.inputs.gatewayVersion);
    }
    this.host.toggleAttribute(
      "data-dex-complete",
      (this.identity?.dexComplete ?? false) &&
        this.inputs.visitsEnabled &&
        this.inputs.residentEnabled &&
        !this.dismissed,
    );
    if (
      ((!this.inputs.floorEnabled || !this.geometry.scene.floor) && this.anchor === "floor") ||
      (this.travel && this.travelScene !== this.geometry.scene)
    ) {
      this.clearActTimers();
      this.act = null;
      this.anchor = "top";
      this.restartPending = this.presence === "in";
    }
    this.host.setAttribute("data-spot", this.anchor);
    this.host.toggleAttribute("data-floor-enabled", this.inputs.floorEnabled);
    this.reconcilePresence();
    this.traffic.update();
    if (!this.active || !this.restartPending) {
      return;
    }
    this.restartPending = false;
    this.timers.schedule("enterTimer", plans.AUROTRONE_PET_ENTRANCE_MS[this.entrance], () => {
      this.entering = false;
      if (
        !this.greetedThisLoad &&
        (this.familiarity.tier === "friend" || this.identity?.oldFriend === true) &&
        this.presence === "in" &&
        !plans.prefersReducedMotion()
      ) {
        this.greetedThisLoad = true;
        this.performAct("wave");
      }
    });
    this.scheduleNextAct();
  }

  private reconcilePresence() {
    const visible = this.wantsVisible();
    if (visible && this.presence !== "in") {
      this.timers.clear("leaveTimer");
      if (this.presence === "out") {
        this.anchor = "top";
        this.spotPct = Math.round(aurotroneLook.randomBetween(this.visitRng, 12, 88));
        this.facing = this.visitRng() < 0.5 ? 1 : -1;
        this.entrance = plans.pickAurotroneEntrance(this.entranceRng());
        if (this.look) {
          this.anniversary = dex.isAurotroneFirstVisitAnniversary(
            dex.getAurotronedexEntries().get(this.look.palette.id)?.firstSeenAt ?? null,
            new Date(),
          );
          dex.recordAurotroneVisit(this.look.palette.id, {
            name: this.identity
              ? plans.aurotroneLoadDisplayName(this.identity, this.inputs.seed)
              : aurotroneLook.aurotronePetName(this.look, this.inputs.seed),
            shiny: this.look.shiny,
          });
          dex.recordAurotroneArrivalStats();
        }
      }
      this.presence = "in";
      this.entering = !plans.prefersReducedMotion();
      this.restartPending = true;
      return;
    }
    if (!visible && this.presence === "in") {
      this.dismissMenuPosition = null;
      this.outcomePresenceOwner = null;
      this.clearActTimers();
      this.act = null;
      this.entering = false;
      this.presence = "leaving";
      this.timers.schedule("leaveTimer", plans.LEAVE_MS, () => {
        this.presence = "out";
      });
    }
  }

  private readonly handleVisibilityChange = () => {
    if (document.hidden) {
      this.outcomePresenceOwner = null;
      this.clearActTimers();
      this.act = null;
    } else {
      this.scheduleNextAct();
    }
    this.refresh();
  };

  private trackVigil() {
    this.timers.clear("vigilTimer");
    if (
      this.inputs.mode === "busy" &&
      this.inputs.visitsEnabled &&
      this.inputs.residentEnabled &&
      !this.dismissed
    ) {
      this.timers.schedule("vigilTimer", 600_000, () => {
        this.vigil = true;
        this.clearActTimers();
        this.act = null;
      });
    } else {
      this.vigil = false;
    }
  }

  private readonly openDismissMenu = (event: MouseEvent) => {
    if (!this.inputs.residentEnabled || !this.inputs.visitsEnabled) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.interactions.handleHoldCancel();
    this.dismissMenuPosition = { x: event.clientX, y: event.clientY };
    this.refresh();
  };

  dismiss(permanently: boolean) {
    this.dismissMenuPosition = null;
    this.dismissed = true;
    dex.recordAurotroneShoo();
    if (permanently) {
      this.inputs = { ...this.inputs, visitsEnabled: false };
      this.disableVisits();
      patchSettings({ aurotronePetVisits: false });
      this.inputs.onVisitsDisabled();
    }
    this.refresh();
  }

  private clearActTimers() {
    this.travel = null;
    this.timers.clear("idleTimer", "actEndTimer", "enterTimer");
  }

  private scheduleVisits() {
    this.timers.clear("visitTimer", "leaveTimer");
    this.scheduledVisiting = false;
    if (!this.inputs.visitsEnabled || !this.inputs.residentEnabled) {
      return;
    }
    if (this.visitRng() < plans.VISIT_SHY_CHANCE) {
      return;
    }
    const tuning = dex.AUROTRONE_FAMILIARITY_TUNING[this.familiarity.tier];
    this.armArrival(
      aurotroneLook.randomBetween(
        this.visitRng,
        plans.VISIT_FIRST_DELAY_MS[0],
        plans.VISIT_FIRST_DELAY_MS[1],
      ) * tuning.firstDelayMul,
    );
  }

  private armArrival(delayMs: number) {
    if (!this.active || !this.inputs.visitsEnabled || !this.inputs.residentEnabled) {
      return;
    }
    this.timers.schedule("visitTimer", delayMs, () => {
      this.scheduledVisiting = true;
      const stayMs =
        aurotroneLook.randomBetween(this.visitRng, plans.VISIT_STAY_MS[0], plans.VISIT_STAY_MS[1]) *
        dex.AUROTRONE_FAMILIARITY_TUNING[this.familiarity.tier].stayMul;
      this.timers.schedule("visitTimer", stayMs, () => {
        this.scheduledVisiting = false;
        const tuning = dex.AUROTRONE_FAMILIARITY_TUNING[this.familiarity.tier];
        const waryMul = this.familiarity.wary ? dex.AUROTRONE_FAMILIARITY_TUNING.waryGapMul : 1;
        this.armArrival(
          aurotroneLook.randomBetween(this.visitRng, plans.VISIT_GAP_MS[0], plans.VISIT_GAP_MS[1]) *
            tuning.gapMul *
            waryMul,
        );
      });
    });
  }

  private scheduleNextAct() {
    if (
      !this.active ||
      !this.inputs.visitsEnabled ||
      !this.inputs.residentEnabled ||
      !this.look ||
      this.presence !== "in" ||
      this.vigil ||
      this.traffic.passer !== null ||
      this.timers.has("idleTimer") ||
      this.timers.has("actEndTimer") ||
      plans.prefersReducedMotion()
    ) {
      return;
    }
    const profile = plans.resolveAurotroneActProfile(this.inputs.mode, this.look.personality);
    if (!profile) {
      return;
    }
    const delay = aurotroneLook.randomBetween(this.rng, profile.delayMs[0], profile.delayMs[1]);
    this.timers.schedule("idleTimer", delay, () => {
      const nextProfile = plans.resolveAurotroneActProfile(
        this.inputs.mode,
        this.look?.personality ?? null,
      );
      if (
        !nextProfile ||
        document.hidden ||
        this.presence !== "in" ||
        this.traffic.passer !== null
      ) {
        return;
      }
      if (this.moltPlanned && !this.molted && this.inputs.mode === "idle") {
        this.performAct("molt");
        return;
      }
      this.performAct(aurotroneLook.pickWeighted(this.rng, nextProfile.acts));
    });
  }

  private performAct(act: plans.AurotronePetAct, presenceOwner: "vigil" | null = null) {
    if (!this.inputs.visitsEnabled || !this.inputs.residentEnabled || this.presence !== "in") {
      return;
    }
    this.clearActTimers();
    this.outcomePresenceOwner = presenceOwner;
    this.entering = false;
    if (act === "hop") {
      this.startFloorHop();
    } else if (act === "scuttle") {
      this.applyMove(this.geometry.planWalk(this.anchor, this.spotPct, this.rng()));
    }
    const duration = this.travel
      ? aurotroneTravelDuration(this.travel)
      : plans.AUROTRONE_PET_ACT_DURATION_MS[act];
    this.act = this.travel && !this.travel.hop ? "scuttle" : act;
    this.timers.schedule("actEndTimer", duration + (this.twinPlanned ? 180 : 0), () => {
      this.act = null;
      this.travel = null;
      if (act === "molt") {
        this.molted = true;
        if (this.look) {
          this.shellScale = this.look.scale;
          this.look = {
            ...this.look,
            scale: this.look.scale < 2 ? 2 : 2.5,
          };
        }
        this.shellSpotPct = this.spotPct;
        this.shellAnchor = this.anchor;
        this.shellVisible = true;
        this.spotPct = Math.min(100, Math.max(0, this.spotPct + this.facing * 9));
        this.timers.clear("shellTimer");
        this.timers.schedule("shellTimer", 60_000, () => {
          this.shellVisible = false;
        });
      }
      if (act === "droop") {
        this.performAct("sweep", presenceOwner);
        return;
      }
      this.outcomePresenceOwner = null;
      if (this.wantsVisible()) {
        this.scheduleNextAct();
      }
    });
  }

  private applyMove(move: AurotroneSceneMove | null) {
    if (!move) {
      return;
    }
    this.anchor = move.anchor;
    this.spotPct = move.spotPct;
    this.facing = move.facing;
    this.travel = move.travel;
    this.travelScene = this.geometry.scene;
  }

  private startFloorHop() {
    if (
      !this.inputs.floorEnabled ||
      this.identity?.elder ||
      (this.anchor === "top" && this.motionRng() >= 0.45)
    ) {
      return;
    }
    this.applyMove(this.geometry.planHop(this.anchor, this.spotPct));
  }

  private scene() {
    const look = this.look;
    if (!look) {
      return null;
    }
    const identity = this.identity;
    const flavor = identity?.elder
      ? "old as the tides"
      : identity?.oldFriend
        ? "an old friend"
        : null;
    return {
      look,
      mode: this.inputs.mode,
      presence: this.presence,
      shellVisible: this.shellVisible,
      shellAnchor: this.shellAnchor,
      scene: this.geometry.scene,
      travel: this.travel,
      floorEnabled: this.inputs.floorEnabled,
      visitsEnabled: this.inputs.visitsEnabled,
      residentEnabled: this.inputs.residentEnabled,
      critterArtwork: this.inputs.critterArtwork,
      dismissed: this.dismissed,
      passer: this.traffic.passer
        ? {
            kind: this.traffic.passer.kind,
            direction: this.traffic.passer.direction,
            crossMs: this.traffic.passerCrossMs(),
            anchor: this.passerAnchor,
            hops: this.passerHops,
          }
        : null,
      twinPlanned: this.twinPlanned,
      anniversary: this.anniversary,
      entering: this.entering,
      entrance: this.entrance,
      grumpy: this.grumpy,
      vigil: this.vigil,
      elder: identity?.elder ?? false,
      act: this.act,
      spotPct: this.spotPct,
      facing: this.facing,
      anchor: this.anchor,
      shellScale: this.shellScale,
      shellSpotPct: this.shellSpotPct,
      familiarityVisits: this.familiarity.visits,
      seed: this.inputs.seed,
      movingDay: this.movingDay,
      sailorDay: this.sailorDay,
      nameOverride: identity ? plans.aurotroneLoadDisplayName(identity, this.inputs.seed) : null,
      flavor,
      bottle: this.traffic.bottle,
      onPointerDown: this.interactions.handleHoldStart,
      onSprite: this.interactions.bindSprite,
      onPointerUp: this.interactions.handleHoldEnd,
      onPointerCancel: this.interactions.handleHoldCancel,
      onContextMenu: this.openDismissMenu,
      onBottleOpen: this.traffic.openBottle,
    };
  }

  snapshot() {
    return { scene: this.scene(), menuPosition: this.dismissMenuPosition };
  }

  closeMenu() {
    this.dismissMenuPosition = null;
    this.refresh();
  }
}
