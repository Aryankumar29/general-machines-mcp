import type { IControl, Map as MapLibreMap } from "maplibre-gl";

const ROTATE_STEP_DEG = 18;
const TILT_STEP_DEG = 10;
const MIN_PITCH = 0;
const MAX_PITCH = 60; // MapLibre's own default maxPitch; beyond it rendering is documented as experimental.
const ORBIT_DEG_PER_SEC = 360 / 24; // one full hands-free loop every ~24s

/**
 * Discoverable look-around controls: rotate/tilt buttons plus a hands-free
 * "Orbit" toggle, so a user can inspect a loaded plot from any angle without
 * already knowing MapLibre's default right-click-drag rotate gesture (which
 * still works unchanged alongside this).
 */
export class OrbitControl implements IControl {
  private map?: MapLibreMap;
  private container?: HTMLDivElement;
  private orbitButton?: HTMLButtonElement;
  private orbiting = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;

  private readonly onManualMoveStart = (e: { originalEvent?: unknown }): void => {
    // `originalEvent` is only set on camera moves that came from real pointer/
    // touch/wheel input, never on this control's own programmatic setBearing
    // calls — so dragging, scroll-zooming or the default rotate gesture stops
    // auto-orbit, but orbit's own per-frame bearing updates don't stop themselves.
    if (e.originalEvent) this.stopOrbit();
  };

  onAdd(map: MapLibreMap): HTMLElement {
    this.map = map;
    const container = document.createElement("div");
    container.className = "maplibregl-ctrl maplibregl-ctrl-group orbit-control";

    const rotateLeft = this.makeButton("↺ 18°", "Rotate left", () =>
      this.rotateBy(-ROTATE_STEP_DEG),
    );
    const rotateRight = this.makeButton("↻ 18°", "Rotate right", () =>
      this.rotateBy(ROTATE_STEP_DEG),
    );
    const tiltUp = this.makeButton("Tilt ↑", "Tilt up", () => this.tiltBy(TILT_STEP_DEG));
    const tiltDown = this.makeButton("Tilt ↓", "Tilt down", () =>
      this.tiltBy(-TILT_STEP_DEG),
    );
    const orbit = this.makeButton("▶ Orbit", "Orbit: view the building from every angle", () =>
      this.toggleOrbit(),
    );
    orbit.classList.add("orbit-toggle-btn");
    this.orbitButton = orbit;

    container.append(rotateLeft, rotateRight, tiltUp, tiltDown, orbit);
    this.container = container;

    map.on("movestart", this.onManualMoveStart);

    return container;
  }

  onRemove(): void {
    this.stopOrbit();
    this.map?.off("movestart", this.onManualMoveStart);
    this.container?.remove();
    this.map = undefined;
  }

  private makeButton(label: string, title: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  private rotateBy(deltaDeg: number): void {
    if (!this.map) return;
    this.stopOrbit();
    this.map.easeTo({ bearing: this.map.getBearing() + deltaDeg, duration: 300 });
  }

  private tiltBy(deltaDeg: number): void {
    if (!this.map) return;
    this.stopOrbit();
    const next = Math.min(MAX_PITCH, Math.max(MIN_PITCH, this.map.getPitch() + deltaDeg));
    this.map.easeTo({ pitch: next, duration: 300 });
  }

  private toggleOrbit(): void {
    if (this.orbiting) this.stopOrbit();
    else this.startOrbit();
  }

  private startOrbit(): void {
    if (!this.map || this.orbiting) return;
    this.orbiting = true;
    this.orbitButton?.classList.add("orbit-active");
    if (this.orbitButton) this.orbitButton.textContent = "⏸ Stop";
    this.lastFrameTime = performance.now();

    const step = (now: number): void => {
      if (!this.map || !this.orbiting) return;
      const dtSec = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const nextBearing = this.map.getBearing() + ORBIT_DEG_PER_SEC * dtSec;
      this.map.setBearing(((nextBearing + 180) % 360) - 180);
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private stopOrbit(): void {
    if (!this.orbiting) return;
    this.orbiting = false;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.orbitButton?.classList.remove("orbit-active");
    if (this.orbitButton) this.orbitButton.textContent = "▶ Orbit";
  }
}
