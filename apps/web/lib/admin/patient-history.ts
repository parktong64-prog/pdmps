export function incompleteReason({ consultations, reservations }: {
  consultations: { id: string; status: string }[];
  reservations: { consultation_id: string; status: string; payments: { status: string }[] }[];
}) {
  if (!reservations.length) return consultations.length ? null : "상담·예약 이력 없음";
  // 기존 환자가 재예약을 시도해도 기존 상담, 취소, 확정, 수기 예약 이력을 우선한다.
  if (reservations.some(r => r.status !== "pending_payment" ||
      r.payments.some(p => p.status === "paid" || p.status === "refunded"))) return null;
  const pending = new Set(reservations.map(r => r.consultation_id));
  if (consultations.some(c => !pending.has(c.id) || c.status !== "reserved")) return null;
  return "결제 대기";
}
