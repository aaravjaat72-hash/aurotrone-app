import { listen } from "../lib/reactive/listener.ts";
import { playAurotronePetChirp, type AurotronePetChirpKind } from "./aurotrone-pet-audio.ts";
import { prefersReducedMotion } from "./aurotrone-pet-plans.ts";
import { AurotronePetTimers } from "./aurotrone-pet-timers.ts";

type AurotroneInteractionHooks = {
  soundsEnabled: () => boolean;
  canHuff: () => boolean;
  canGaze: () => boolean;
  onGrumpyChange: (grumpy: boolean) => void;
  onAct: (act: "pet" | "startle") => void;
  onFacing: (facing: 1 | -1) => void;
  onHuff: () => void;
};

export class AurotronePetInteractions {
  private readonly timers = new AurotronePetTimers<"grumpyTimer" | "holdTimer">();
  private audioCtx: AudioContext | null = null;
  private pokeTimes: number[] = [];
  private lastGazeAt = 0;
  private sprite: HTMLElement | undefined;
  private stopGaze?: () => void;

  constructor(private readonly hooks: AurotroneInteractionHooks) {}

  readonly bindSprite = (element: HTMLElement) => {
    this.sprite = element;
  };

  connect() {
    this.stopGaze = listen(document, "pointermove", this.handleGaze, { passive: true });
  }

  dispose() {
    this.stopGaze?.();
    this.stopGaze = undefined;
    this.sprite = undefined;
    this.handleHoldCancel();
    this.timers.clear("grumpyTimer");
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  suspend() {
    this.handleHoldCancel();
    this.timers.clear("grumpyTimer");
    this.hooks.onGrumpyChange(false);
  }

  readonly handleHoldStart = (event: PointerEvent) => {
    if (event.button !== 0 || prefersReducedMotion()) {
      return;
    }
    this.handleHoldCancel();
    this.timers.schedule("holdTimer", 600, () => {
      this.hooks.onGrumpyChange(false);
      this.playChirp("pet");
      this.hooks.onAct("pet");
    });
  };

  readonly handleHoldEnd = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    if (this.timers.has("holdTimer")) {
      this.handleHoldCancel();
      this.playChirp("poke");
      const now = Date.now();
      this.pokeTimes = [...this.pokeTimes.filter((at) => now - at < 6000), now];
      if (this.pokeTimes.length >= 10 && this.hooks.canHuff()) {
        this.pokeTimes = [];
        this.hooks.onGrumpyChange(false);
        this.hooks.onHuff();
        return;
      }
      if (this.pokeTimes.length >= 3) {
        this.hooks.onGrumpyChange(true);
        this.timers.clear("grumpyTimer");
        this.timers.schedule("grumpyTimer", 60_000, () => {
          this.hooks.onGrumpyChange(false);
        });
      }
      this.hooks.onAct("startle");
    }
  };

  readonly handleHoldCancel = () => this.timers.clear("holdTimer");

  private playChirp(kind: AurotronePetChirpKind) {
    this.audioCtx = playAurotronePetChirp(this.audioCtx, this.hooks.soundsEnabled(), kind);
  }

  private readonly handleGaze = (event: PointerEvent) => {
    if (!this.hooks.canGaze() || prefersReducedMotion()) {
      return;
    }
    const now = Date.now();
    if (now - this.lastGazeAt < 120) {
      return;
    }
    this.lastGazeAt = now;
    const sprite = this.sprite;
    if (!sprite?.isConnected) {
      return;
    }
    const rect = sprite.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    this.hooks.onFacing(event.clientX < centerX ? -1 : 1);
  };
}
