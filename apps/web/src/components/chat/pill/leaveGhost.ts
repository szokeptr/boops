/**
 * A ref that lets an element fade after React has removed it: a copy stays at the bottom center
 * of the nearest `data-pill-ghosts`, plays `keyframes` and goes. The copy is inert, so nothing
 * about it can be clicked or read out.
 */
export function leaveGhost(keyframes: Keyframe[], duration: number) {
  return (element: HTMLElement | null) => {
    if (element === null) return;
    return () => {
      const host = element.parentElement?.closest<HTMLElement>("[data-pill-ghosts]");
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!host || still || document.hidden) return;
      const { offsetWidth: width, offsetHeight: height } = element;
      const ghost = element.cloneNode(true) as HTMLElement;
      // The element is still in the page here; strict mode also runs this without removing it.
      queueMicrotask(() => {
        if (element.isConnected || !host.isConnected) return;
        ghost.inert = true;
        ghost.ariaHidden = "true";
        ghost.removeAttribute("data-pill");
        Object.assign(ghost.style, {
          position: "absolute",
          bottom: "0",
          left: "50%",
          translate: "-50%",
          width: `${width}px`,
          height: `${height}px`,
          animation: "none",
          transition: "none",
          pointerEvents: "none",
        });
        host.append(ghost);
        const leaving = ghost.animate(keyframes, {
          duration,
          easing: "ease-out",
          fill: "forwards",
        });
        leaving.onfinish = () => ghost.remove();
        leaving.oncancel = () => ghost.remove();
      });
    };
  };
}
