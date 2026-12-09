export function decisionDisposition(checks) {
  const required = checks.filter(({ hard }) => hard);
  if (required.some(({ state }) => state === "conflict")) return "excluded";
  return required.length && required.every(({ state }) => state === "supported")
    ? "recommended" : "needs_confirmation";
}
