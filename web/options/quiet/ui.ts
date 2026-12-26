import type { Mount } from "/src/ui/contract.ts"; export const mount: Mount = (root) => (s) => { root.textContent = s.kind; };
