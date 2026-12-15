const STEPS = [.25, .5, 1, 2, 5, 10, 15, 30, 60, 120, 240, 360, 720];
export function listeningScale(data = []) {
  const maximum = Math.max(0, ...data.map(item => Number.isFinite(Number(item?.minutes)) ? Math.max(0, Number(item.minutes)) : 0));
  const step = STEPS.find(value => value * 4 >= maximum) || Math.ceil(maximum / 4 / 100) * 100;
  return { max: step * 4, ticks: Array.from({ length: 5 }, (_, i) => i * step) };
}
export function formatHeardTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (total < 60) return `${total} detik`;
  const minutes = Math.floor(total / 60), remainder = total % 60;
  return remainder ? `${minutes} menit ${remainder} detik` : `${minutes} menit`;
}
