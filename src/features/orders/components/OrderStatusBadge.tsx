import { cn } from "@/lib/utils";

import { ORDER_STATUS_LABELS, type OrderStatus } from "../schemas";

const STATUS_STYLES: Record<OrderStatus, string> = {
  received: "border-slate-300/80 bg-slate-100 text-slate-800",
  in_progress: "border-amber-300/80 bg-amber-50 text-amber-900",
  ready: "border-emerald-300/80 bg-emerald-50 text-emerald-900",
  delivered: "border-sky-300/80 bg-sky-50 text-sky-900",
};

export function OrderStatusBadge({
  status,
  className,
}: {
  status: OrderStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        STATUS_STYLES[status],
        className,
      )}
    >
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}
