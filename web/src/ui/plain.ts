import type { Mount } from "./contract.ts";
export const mount: Mount = (root, actions) => {
  Object.assign(window, { actions });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => { e.preventDefault(); actions.openDrop(e.dataTransfer!); });
  return (s) => { root.textContent = s.kind; Object.assign(window, { state: s, states: ((window as any).states ?? 0) + 1 }); };
};
