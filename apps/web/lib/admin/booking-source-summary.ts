import { channels, isBookingSource } from "@/lib/funnel/booking-source";

export type SourceRow = {
  patient_id: string;
  booking_source: string | null;
  consultations: { source: string } | { source: string }[] | null;
};

function labelFor(row: SourceRow) {
  const origin = Array.isArray(row.consultations) ? row.consultations[0] : row.consultations;
  if (origin?.source === "admin") return "관리자 직접 등록";
  if (origin?.source === "app") return "앱";
  if (isBookingSource(row.booking_source)) return channels[row.booking_source];
  return origin?.source === "web" ? "웹 · 세부 경로 미기록" : "경로 미기록";
}

export function summarizeSources(rows: SourceRow[]) {
  const groups = new Map<string, { patients: Set<string>; count: number }>();
  const patients = new Set<string>();
  for (const row of rows) {
    const label = labelFor(row);
    const group = groups.get(label) ?? { patients: new Set<string>(), count: 0 };
    group.count++;
    group.patients.add(row.patient_id);
    patients.add(row.patient_id);
    groups.set(label, group);
  }
  return {
    patients: patients.size,
    total: rows.length,
    groups: Array.from(groups, ([label, group]) => ({
      label, count: group.count, patients: group.patients.size,
      share: Math.round(1000 * group.count / rows.length) / 10,
    })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ko")),
  };
}
