// The initial bank draws one question per slot. The existing 3–5 minute
// estimate is guidance only. The initial assessment has no timer.
export const slots = "P1 P2 P3 K1 K2 T1 T2 T3 T4 R1 R2 E1 E2 D1 D2".split(" ");
export function assessmentLength(fa: boolean, count = slots.length) {
  return fa
    ? count.toLocaleString("fa-IR") + " سؤال · حدود ۳ تا ۵ دقیقه"
    : count + " questions · ~3–5 min";
}
