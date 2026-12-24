/**
 * A ref that lets an element fade after React has removed it: a copy stays where the element was
 * in the nearest `data-pill-ghosts`, plays `keyframes` and goes. The copy keeps its distance to
 * the host's bottom center, which holds still while the pill changes size. It is inert, so nothing
 * about it can be clicked or read out.
 */
export function leaveGhost(keyframes: Keyframe[], duration: number) {
  return (element: HTMLElement | null) => {
    if (element === null) return;
    return () => {
      const host = element.parentElement?.closest<HTMLElement>("[data-pill-ghosts]");
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!host || still || document.hidden) return;
      const parent = element.parentElement;
      const from = element.getBoundingClientRect();
      const frame = host.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = element;
      const ghost = element.cloneNode(true) as HTMLElement;
      // A cloned canvas starts empty.
      const drawn = element.querySelectorAll("canvas");
      ghost.querySelectorAll("canvas").forEach((canvas, index) => {
        const source = drawn[index];
        if (source && source.width > 0) canvas.getContext("2d")?.drawImage(source, 0, 0);
      });
      // The element is still in the page here; strict mode also runs this without removing it.
      queueMicrotask(() => {
        if (element.isConnected || width === 0) return;
        // Whatever left with its parent fades as part of the parent's own copy.
        if (!host.isConnected || !parent?.isConnected) return;
        ghost.inert = true;
        ghost.ariaHidden = "true";
        ghost.removeAttribute("data-pill");
        const offCenter = from.left + from.width / 2 - (frame.left + frame.width / 2);
        Object.assign(ghost.style, {
          position: "absolute",
          bottom: `${frame.bottom - from.bottom}px`,
          left: `calc(50% + ${offCenter - width / 2}px)`,
          translate: "none",
          width: `${width}px`,
          height: `${height}px`,
          margin: "0",
          animation: "none",
          transition: "none",
          pointerEvents: "none",
        });
        host.append(ghost);
        ghost.animate(keyframes, { duration, easing: "ease-out", fill: "forwards" });
        // By the clock: a window that draws no frames never finishes an animation, and copies of a
        // busy bot's pill would pile up behind it.
        window.setTimeout(() => ghost.remove(), duration);
      });
    };
  };
}
