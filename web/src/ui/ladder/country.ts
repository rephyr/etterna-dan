const names = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code: string | null): string {
  if (!code) return "No country";
  try { return names.of(code) ?? code; } catch { return code; }
}
