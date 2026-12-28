import type { PriceBreakdown as P } from "@/contracts";
import { formatINR } from "@/lib/pricing";

/** Wireframe 12 price card: item line, fees, rule, bold total. */
export function PriceBreakdown({ price, coupon, itemsLabel = "Subtotal" }: { price: P; coupon?: string | null; itemsLabel?: string }) {
  return (
    <dl className="flex flex-col gap-2 text-sm text-ink-2">
      <Row label={itemsLabel} value={formatINR(price.subtotal)} />
      {price.discount > 0 && <Row label={price.discountRule ? price.discountRule.name : `Coupon ${coupon ?? ""}`} value={`− ${formatINR(price.discount)}`} className="text-free" />}
      {(price.gstOnTickets ?? 0) > 0 && <Row label="GST" value={formatINR(price.gstOnTickets!)} />}
      {price.convenienceFee > 0 && <Row label="Convenience fee" value={formatINR(price.convenienceFee)} />}
      {price.gstOnFee > 0 && <Row label="GST on fee (18%)" value={formatINR(price.gstOnFee)} />}
      <div className="h-px bg-line" />
      <div className="flex items-baseline justify-between text-[18px] font-semibold text-ink">
        <dt>Total</dt>
        <dd className="tabular-nums">{formatINR(price.total, { free: "Free" })}</dd>
      </div>
      {(price.gstInTickets ?? 0) > 0 && <Row label="GST included in ticket price" value={formatINR(price.gstInTickets!)} className="text-xs text-muted" />}
    </dl>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={`flex justify-between gap-4 ${className ?? ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
