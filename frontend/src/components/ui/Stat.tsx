import type { ReactNode } from 'react';

/** A labelled figure. Label sits below the value, as in the reference design. */
export function Stat({ value, label, icon, note }: { value: ReactNode; label: string; icon?: ReactNode; note?: ReactNode }) {
  return (
    <div className="stat">
      {icon && <div className="stat__icon">{icon}</div>}
      <div className="stat__value">{value}</div>
      <div className="stat__label">{label}</div>
      {note && <div className="stat__note">{note}</div>}
    </div>
  );
}
