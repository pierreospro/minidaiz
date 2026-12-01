import { emptyInput, type InputState } from "../sim/sim";

export interface InputSource {
  read(): InputState;
  consumeInteract(): boolean;
  consumeHeal(): boolean;
  triggerAttack(): void;
  triggerHeal(): void;
}

export function createInput(target: HTMLElement): InputSource {
  const keys = new Set<string>();
  let interact = false;
  let attackQueued = false;
  let healQueued = false;
  const touch = { active: false, id: -1, ox: 0, oy: 0, dx: 0, dy: 0, dist: 0 };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
    keys.add(e.key.toLowerCase());
    if ((e.key === "e" || e.key === "E") && !e.repeat) interact = true;
    if ((e.key === "q" || e.key === "Q") && !e.repeat) healQueued = true;
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.key.toLowerCase());
  };
  const onBlur = (): void => {
    keys.clear();
    touch.active = false;
  };

  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  const onDown = (e: PointerEvent): void => {
    if (touch.active) return;
    touch.active = true;
    touch.id = e.pointerId;
    touch.ox = e.clientX;
    touch.oy = e.clientY;
    touch.dx = 0;
    touch.dy = 0;
    touch.dist = 0;
    target.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent): void => {
    if (!touch.active || e.pointerId !== touch.id) return;
    const dx = e.clientX - touch.ox;
    const dy = e.clientY - touch.oy;
    const d = Math.hypot(dx, dy);
    if (d > 14) {
      touch.ox = e.clientX - (dx / d) * 14;
      touch.oy = e.clientY - (dy / d) * 14;
    }
    touch.dx = e.clientX - touch.ox;
    touch.dy = e.clientY - touch.oy;
    touch.dist = Math.hypot(touch.dx, touch.dy);
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerId !== touch.id) return;
    if (touch.active && touch.dist <= 10) attackQueued = true;
    touch.active = false;
    touch.dist = 0;
    touch.dx = 0;
    touch.dy = 0;
    try {
      target.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  target.addEventListener("pointerdown", onDown);
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", onUp);
  target.addEventListener("pointercancel", onUp);

  return {
    read(): InputState {
      const inp = emptyInput();
      if (keys.has("w") || keys.has("arrowup")) inp.up = true;
      if (keys.has("s") || keys.has("arrowdown")) inp.down = true;
      if (keys.has("a") || keys.has("arrowleft")) inp.left = true;
      if (keys.has("d") || keys.has("arrowright")) inp.right = true;
      if (keys.has("shift")) inp.sprint = true;
      if (keys.has(" ") || keys.has("j") || keys.has("f")) inp.attack = true;
      if (attackQueued) {
        inp.attack = true;
        attackQueued = false;
      }
      if (touch.active && touch.dist > 12) {
        if (touch.dx > 12) inp.right = true;
        if (touch.dx < -12) inp.left = true;
        if (touch.dy > 12) inp.down = true;
        if (touch.dy < -12) inp.up = true;
        if (touch.dist > 78) inp.sprint = true;
      }
      return inp;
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
    triggerAttack(): void {
      attackQueued = true;
    },
    triggerHeal(): void {
      healQueued = true;
    },
  };
}
