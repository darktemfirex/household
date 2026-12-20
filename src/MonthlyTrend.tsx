import { won } from './format';
import type { Item } from './types';

export function MonthlyTrend({ items, today }: { items: Item[]; today: string }) {
  const totals = new Map<string, { income: number; expense: number }>();
  for (const item of items) {
    if ((item.kind !== 'income' && item.kind !== 'expense') || item.date > today) continue;
    const month = item.date.slice(0, 7);
    const total = totals.get(month) ?? { income: 0, expense: 0 };
    total[item.kind] += item.amount;
    totals.set(month, total);
  }
  const months = [...totals].sort(([a], [b]) => b.localeCompare(a));
  const max = months.reduce((highest, [, total]) => Math.max(highest, total.income, total.expense), 1);

  return (
    <>
      <h2>월간 추이</h2>
      <p className="hint">날짜가 기록된 수입과 지출을 매월 1일부터 말일까지 합산해요.</p>
      {months.length === 0 && <p className="empty">기록된 수입·지출 내역이 없어요.</p>}
      {months.map(([month, total]) => (
        <section className="card" key={month}>
          <h3>{month.slice(0, 4)}년 {Number(month.slice(5))}월
            {month === today.slice(0, 7) && <small>집계 중</small>}
          </h3>
          <dl><div><dt>수입</dt><dd>{won(total.income)}</dd></div></dl>
          <div className="monthly-track" aria-hidden="true"><span style={{ width: `${total.income / max * 100}%` }} /></div>
          <dl><div><dt>지출</dt><dd>{won(total.expense)}</dd></div></dl>
          <div className="monthly-track monthly-track-expense" aria-hidden="true"><span style={{ width: `${total.expense / max * 100}%` }} /></div>
        </section>
      ))}
    </>
  );
}
