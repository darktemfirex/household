import { useState } from 'react';
import { cycleKeyOf, summarize } from './calc';
import { md, won } from './format';
import type { Item, Settings } from './types';

export function MonthlyTrend({ items, settings, today }: { items: Item[]; settings: Settings; today: string }) {
  const [selectedKey, setSelectedKey] = useState<string>();
  const throughToday = items.filter(item => (item.kind !== 'income' && item.kind !== 'expense') || item.date <= today);
  const recorded = throughToday.filter(item => item.kind === 'income' || item.kind === 'expense');
  const keys = new Set(recorded.map(item => cycleKeyOf(item.date, settings.cardStartDay)));
  const currentKey = cycleKeyOf(today, settings.cardStartDay);
  const months = [...keys].sort().map(key => {
    const summary = summarize(throughToday, settings, key, today);
    const fixedCost = summary.transferFixed + summary.cardFixed;
    return {
      ...summary,
      fixedCost,
      netIncome: summary.fixedIncome - fixedCost + summary.extraIncome,
      spent: summary.cashSpent + summary.cardVariable,
    };
  });
  const selected = months.find(month => month.key === selectedKey) ?? months[months.length - 1];
  const high = Math.max(1, ...months.map(month => Math.max(month.netIncome, month.spent)));
  const low = Math.min(0, ...months.map(month => month.netIncome));
  const height = (amount: number) => `${Math.abs(amount) / (high - low) * 100}%`;
  const zero = height(low);

  return (
    <>
      <h2>월간 추이</h2>
      <p className="hint">카드 결제 주기 기준 · 수입 = 고정수익 − 고정비용 + 추가수입</p>
      {!selected ? <p className="empty">기록된 수입·지출 내역이 없어요.</p> : (
        <>
          <section className="card" aria-label="카드 결제 주기별 수입과 지출 그래프">
            <div className="trend-legend"><span className="trend-income">수입</span><span className="trend-expense">지출</span></div>
            <div className="trend-scroll">
              <div className="trend-months">
                {months.map(month => (
                  <button className="trend-month" type="button" key={month.key} aria-pressed={month.key === selected.key}
                    aria-label={`${month.key} 수입 ${won(month.netIncome)}, 지출 ${won(month.spent)}`}
                    onClick={() => setSelectedKey(month.key)}>
                    <span className="trend-plot" aria-hidden="true">
                      <span className="trend-zero" style={{ bottom: zero }} />
                      <span className="trend-bar trend-income" style={{ bottom: month.netIncome < 0 ? `calc(${zero} - ${height(month.netIncome)})` : zero, height: height(month.netIncome) }} />
                      <span className="trend-bar trend-expense" style={{ bottom: zero, height: height(month.spent) }} />
                    </span>
                    <span>{month.key.replace('-', '.')}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>
          <section className="card" aria-live="polite">
            <h3>{selected.key.replace('-', '.')} <small>{md(selected.start)}~{md(selected.end)}{selected.key === currentKey && ' · 집계 중'}</small></h3>
            <dl>
              <div><dt>고정수익</dt><dd>{won(selected.fixedIncome)}</dd></div>
              <div><dt>고정비용</dt><dd>{won(selected.fixedCost)}</dd></div>
              <div><dt>추가수입</dt><dd>{won(selected.extraIncome)}</dd></div>
              <div className="total"><dt>수입</dt><dd>{won(selected.netIncome)}</dd></div>
              <div><dt>기록된 지출</dt><dd>{won(selected.spent)}</dd></div>
            </dl>
          </section>
        </>
      )}
    </>
  );
}
