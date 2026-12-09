import type { SessionStatus } from "@/types/session";

const STATUS_STYLES: Record<SessionStatus, string> = {
  waiting: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  active: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  ended: "border-slate-600 bg-slate-800 text-slate-400",
};

export default function StatusBadge({ status }: { status: SessionStatus }) {
  return (
    <span
      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
