import { emptyInput, type InputState } from "../sim/sim";

export interface StickState {
  active: boolean;
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  dist: number;
}

export interface AimInput {
  x: number;
  y: number;
}

export interface InputSource {
  read(): InputState;
  readAim(): AimInput | null;
  sticks(): { move: StickState; aim: StickState };
  consumeInteract(): boolean;
  consumeHeal(): boolean;
  consumeUse(): "eat" | "drink" | "bandage" | "meds" | null;
  consumeReload(): boolean;
  consumeSlot(): number | null;
  consumeBuild(): boolean;
  consumeVehicle(): boolean;
  consumeRefuel(): boolean;
  consumeLight(): boolean;
  triggerAttack(): void;
  triggerMelee(): void;
  triggerHeal(): void;
  triggerUse(what: "eat" | "drink" | "bandage" | "meds"): void;
  reset(): void;
}

interface Stick extends StickState {
  id: number;
}

const STICK_RADIUS = 42;
const DEAD_ZONE = 5;
const SPRINT_AT = 36;

const freshStick = (): Stick => ({ active: false, id: -1, ox: 0, oy: 0, dx: 0, dy: 0, dist: 0 });

export function createInput(target: HTMLElement): InputSource {
  const keys = new Set<string>();
  let interact = false;
  let attackQueued = false;
  let meleeQueued = false;
  let healQueued = false;
  let useQueued: "eat" | "drink" | "bandage" | "meds" | null = null;
  let reloadQueued = false;
  let slotQueued: number | null = null;
  let buildQueued = false;
  let vehicleQueued = false;
  let refuelQueued = false;
  let lightQueued = false;
  let mouseDown = false;
  const move = freshStick();
  const aim = freshStick();

  const onKeyDown = (e: KeyboardEvent): void => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
    keys.add(e.key.toLowerCase());
    if ((e.key === "e" || e.key === "E") && !e.repeat) interact = true;
    if ((e.key === "q" || e.key === "Q" || e.key === "c" || e.key === "C") && !e.repeat) healQueued = true;
    if (!e.repeat) {
      const k = e.key.toLowerCase();
      if (k === "z") useQueued = "eat";
      else if (k === "x") useQueued = "drink";
      else if (k === "v") useQueued = "meds";
      else if (k === "r") reloadQueued = true;
      else if (k === "b") buildQueued = true;
      else if (k === "t") vehicleQueued = true;
      else if (k === "g") refuelQueued = true;
      else if (k === "l") lightQueued = true;
      else if (k === "1") slotQueued = 0;
      else if (k === "2") slotQueued = 1;
      else if (k === "3") slotQueued = 2;
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.key.toLowerCase());
  };
  const clearStick = (s: Stick): void => {
    s.active = false;
    s.id = -1;
    s.dx = 0;
    s.dy = 0;
    s.dist = 0;
  };
  const onBlur = (): void => {
    keys.clear();
    mouseDown = false;
    clearStick(move);
    clearStick(aim);
  };

  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  const onDown = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") {
      mouseDown = true;
      return;
    }
    const rect = target.getBoundingClientRect();
    const s = e.clientX - rect.left < rect.width / 2 ? move : aim;
    if (s.active) return;
    s.active = true;
    s.id = e.pointerId;
    s.ox = e.clientX;
    s.oy = e.clientY;
    s.dx = 0;
    s.dy = 0;
    s.dist = 0;
    target.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent): void => {
    const s = e.pointerId === move.id ? move : e.pointerId === aim.id ? aim : null;
    if (!s || !s.active) return;
    const dx = e.clientX - s.ox;
    const dy = e.clientY - s.oy;
    const d = Math.hypot(dx, dy);
    const k = d > STICK_RADIUS ? STICK_RADIUS / d : 1;
    s.dx = dx * k;
    s.dy = dy * k;
    s.dist = Math.min(d, STICK_RADIUS);
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") {
      if (mouseDown) attackQueued = true;
      mouseDown = false;
      return;
    }
    const s = e.pointerId === move.id ? move : e.pointerId === aim.id ? aim : null;
    if (!s) return;
    if (s === aim && s.active && s.dist <= 10) attackQueued = true;
    clearStick(s);
    try {
      target.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };
  const onCancel = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") {
      mouseDown = false;
      return;
    }
    const s = e.pointerId === move.id ? move : e.pointerId === aim.id ? aim : null;
    if (!s) return;
    clearStick(s);
    try {
      target.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  target.addEventListener("pointerdown", onDown);
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", onUp);
  target.addEventListener("pointercancel", onCancel);

  return {
    read(): InputState {
      const inp = emptyInput();
      if (keys.has("w") || keys.has("arrowup")) inp.up = true;
      if (keys.has("s") || keys.has("arrowdown")) inp.down = true;
      if (keys.has("a") || keys.has("arrowleft")) inp.left = true;
      if (keys.has("d") || keys.has("arrowright")) inp.right = true;
      if (keys.has("shift")) inp.sprint = true;
      if (keys.has(" ")) inp.attack = true;
      if (keys.has("j") || keys.has("f")) inp.melee = true;
      if (meleeQueued) {
        inp.melee = true;
        meleeQueued = false;
      }
      if (attackQueued) {
        inp.attack = true;
        attackQueued = false;
      }
      if (move.active && move.dist > DEAD_ZONE) {
        inp.moveX = move.dx / STICK_RADIUS;
        inp.moveY = move.dy / STICK_RADIUS;
        inp.right = inp.moveX > 0.3;
        inp.left = inp.moveX < -0.3;
        inp.down = inp.moveY > 0.3;
        inp.up = inp.moveY < -0.3;
        if (move.dist > SPRINT_AT) inp.sprint = true;
      }
      if (aim.active && aim.dist > 9) inp.attack = true;
      return inp;
    },
    readAim(): AimInput | null {
      if (!aim.active || aim.dist < 10) return null;
      return { x: aim.dx / aim.dist, y: aim.dy / aim.dist };
    },
    sticks(): { move: StickState; aim: StickState } {
      return { move, aim };
    },
    consumeInteract(): boolean {
      if (!interact) return false;
      interact = false;
      return true;
    },
    consumeHeal(): boolean {
      if (!healQueued) return false;
      healQueued = false;
      return true;
    },
    consumeUse(): "eat" | "drink" | "bandage" | "meds" | null {
      const what = useQueued;
      useQueued = null;
      return what;
    },
    consumeReload(): boolean {
      if (!reloadQueued) return false;
      reloadQueued = false;
      return true;
    },
    consumeSlot(): number | null {
      const slot = slotQueued;
      slotQueued = null;
      return slot;
    },
    consumeBuild(): boolean {
      if (!buildQueued) return false;
      buildQueued = false;
      return true;
    },
    consumeVehicle(): boolean {
      if (!vehicleQueued) return false;
      vehicleQueued = false;
      return true;
    },
    consumeRefuel(): boolean {
      if (!refuelQueued) return false;
      refuelQueued = false;
      lightQueued = false;
      return true;
    },
    consumeLight(): boolean {
      if (!lightQueued) return false;
      lightQueued = false;
      return true;
    },
    triggerAttack(): void {
      attackQueued = true;
    },
    triggerMelee(): void {
      meleeQueued = true;
    },
    triggerHeal(): void {
      healQueued = true;
    },
    triggerUse(what): void {
      if (what === "bandage") healQueued = true;
      else useQueued = what;
    },
    reset(): void {
      keys.clear();
      mouseDown = false;
      clearStick(move);
      clearStick(aim);
      interact = false;
      attackQueued = false;
      meleeQueued = false;
      healQueued = false;
      useQueued = null;
      reloadQueued = false;
      slotQueued = null;
      buildQueued = false;
      vehicleQueued = false;
      refuelQueued = false;
      lightQueued = false;
    },
  };
}
