export function formatBytes(value) {
  if (!Number.isFinite(value)) return "—";
  const unit = Math.min(4, Math.floor(Math.log(Math.max(1, value)) / Math.log(1024)));
  return (value / 1024 ** unit).toFixed(unit ? 1 : 0) + " " + ["B","KB","MB","GB","TB"][unit];
}
