import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { cycleKeyOf, daysBetween, shiftKey, summarize, todayStr, type Summary } from './calc';
import { comma, digits, md, mdw, uid, won, workTime } from './format';
import { notify, onNotify } from './notify';
import { MonthlyTrend } from './MonthlyTrend';
import { readReceipt } from './receipt';
import { createCloudStore, readLocalItems, signInGoogle, signOutUser, watchAuth, type Store } from './store';
import { CATEGORIES, DEFAULT_SETTINGS, type Expense, type ExpenseRating, type Fixed, type FixedIncome, type Income, type Item, type Method, type Settings } from './types';

type Tab = 'home' | 'ledger' | 'fixed' | 'settings' | 'trend';
type Status = 'loading' | 'signedout' | 'connecting' | 'cloud' | 'error';

const ME_KEY = 'household:me';
const getMe = () => localStorage.getItem(ME_KEY) || '나';

function useItems() {
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const [err, setErr] = useState('');
  const [store, setStore] = useState<Store | null>(null);
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    let off = () => {};
    watchAuth(u => { setUser(u); setStatus(u ? 'connecting' : 'signedout'); if (!u) { setStore(null); setItems([]); } })
      .then(f => { off = f; })
      .catch(e => { setStatus('error'); setErr(String(e)); });
    return () => off();
  }, []);

  useEffect(() => {
    if (!user) return;
    let dead = false;
    let unsub = () => {};
    createCloudStore().then(s => {
      if (dead) return;
      setStore(s);
      unsub = s.subscribe(
        v => { setItems(v); setStatus('cloud'); setErr(''); },
        e => {
          setStatus('error');
          const msg = String(e);
          setErr(msg.includes('permission') ? '허용되지 않은 계정입니다. 등록된 구글 계정으로 로그인해 주세요.' : msg);
        },
      );
    }).catch(e => { if (!dead) { setStatus('error'); setErr(String(e)); } });
    return () => { dead = true; unsub(); };
  }, [user]);

  return { items, status, err, store, user };
}

function Toast() {
  const [msg, setMsg] = useState('');
  useEffect(() => onNotify(m => { setMsg(m); setTimeout(() => setMsg(''), 3000); }), []);
  return msg ? <div className="toast">{msg}</div> : null;
}

/** 삭제: 1번 누르면 '정말 삭제' 로 바뀌고, 한 번 더 누르면 삭제 (confirm() 대체) */
function DeleteButton({ onDelete }: { onDelete: () => void }) {
  const [ask, setAsk] = useState(false);
  return <button className="danger" onClick={() => (ask ? onDelete() : setAsk(true))}>{ask ? '정말 삭제' : '삭제'}</button>;
}

function Login({ status, err }: { status: Status; err: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const go = async () => {
    setBusy(true); setMsg('');
    try { await signInGoogle(); } catch (e) { setMsg('로그인 실패: ' + String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="app login">
      <div className="logo">₩</div>
      <h2>우리집 가계부</h2>
      {status === 'loading' ? <p className="hint">불러오는 중…</p> : (
        <>
          <p className="hint">등록된 구글 계정으로 로그인하면<br />부부가 같은 가계부를 함께 사용해요.</p>
          <button className="primary wide" disabled={busy} onClick={go}>Google 계정으로 로그인</button>
        </>
      )}
      {(msg || err) && <div className="banner err">{msg || err}</div>}
    </div>
  );
}

export default function App() {
  const { items, status, err, store, user } = useItems();
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<null | { type: 'expense' | 'income'; item?: Expense | Income }>(null);
  const today = todayStr();

  const settings = useMemo<Settings>(
    () => (items.find(i => i.kind === 'settings') as Settings | undefined) ?? DEFAULT_SETTINGS, [items]);
  const curKey = cycleKeyOf(today, settings.cardStartDay);
  const [key, setKey] = useState(curKey);
  useEffect(() => { setKey(curKey); }, [curKey]); // 14일이 되면 자동으로 새 주기로 전환(초기화)

  const sum = useMemo(() => summarize(items, settings, key, today), [items, settings, key, today]);
  const save = (i: Item) => store ? store.save(i) : notify('서버에 연결 중입니다. 잠시 후 다시 시도해 주세요.');
  const remove = (id: string) => store?.remove(id);

  if (!user) return <Login status={status} err={err} />;

  return (
    <div className="app">
      <Toast />
      {status === 'connecting' && <div className="banner">서버에 연결 중…</div>}
      {status === 'error' && (
        <div className="banner err">연결 오류: {err} <button className="link" onClick={() => signOutUser()}>다른 계정으로 로그인</button></div>
      )}
      <main>
        {tab === 'home' && <Home sum={sum} settings={settings} curKey={curKey} setKey={setKey} goSettings={() => setTab('settings')} />}
        {tab === 'ledger' && <Ledger sum={sum} today={today} sharedHourlyRate={settings.sharedHourlyRate ?? 0} setKey={setKey} onEdit={it => setSheet({ type: it.kind as 'expense' | 'income', item: it })} />}
        {tab === 'fixed' && <FixedTab items={items} save={save} remove={remove} />}
        {tab === 'settings' && <IncomeTab items={items} settings={settings} save={save} remove={remove} status={status} user={user} store={store} />}
        {tab === 'trend' && <MonthlyTrend items={items} settings={settings} today={today} />}
      </main>
      {(tab === 'home' || tab === 'ledger') && <button className="fab" onClick={() => setSheet({ type: 'expense' })}>＋ 입력</button>}
      <nav>
        {([['home', '홈'], ['ledger', '내역'], ['fixed', '고정비용'], ['settings', '고정수익'], ['trend', '월간 추이']] as [Tab, string][]).map(([t, l]) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{l}</button>
        ))}
      </nav>
      {sheet && <EntrySheet init={sheet} onClose={() => setSheet(null)} save={save} remove={remove} />}
    </div>
  );
}

/* ---------------- 홈 ---------------- */
function CycleNav({ sum, curKey, setKey }: { sum: Summary; curKey?: string; setKey: (k: string) => void }) {
  return (
    <div className="cyclenav">
      <button onClick={() => setKey(shiftKey(sum.key, -1))}>◀</button>
      <div>
        <b>{Number(sum.key.slice(5))}월 소비동향</b>
        <small>카드 주기 {md(sum.start)} ~ {md(sum.end)}{sum.isCurrent ? ' · 진행 중' : sum.isPast ? ' · 종료' : ' · 예정'}</small>
      </div>
      <button onClick={() => setKey(shiftKey(sum.key, 1))}>▶</button>
      {curKey && sum.key !== curKey && <button className="chip" onClick={() => setKey(curKey)}>이번 주기</button>}
    </div>
  );
}

function Home({ sum, settings, curKey, setKey, goSettings }: { sum: Summary; settings: Settings; curKey: string; setKey: (k: string) => void; goSettings: () => void }) {
  const over = sum.cardRemaining < 0;
  const maxCat = sum.byCategory[0]?.amount || 1;
  return (
    <>
      <CycleNav sum={sum} curKey={curKey} setKey={setKey} />
      {sum.fixedIncome === 0 && (
        <div className="card notice">고정수익(월급)이 아직 없어요. <button className="link" onClick={goSettings}>고정수익에서 등록 →</button></div>
      )}
      <section className={'card hero' + (over ? ' over' : '')}>
        <div className="lbl">{sum.isPast ? '주기 종료 시 남은 카드 한도' : '이번 주기 남은 카드 한도'}</div>
        <div className="big">{won(sum.cardRemaining)}</div>
        <div className="bar"><i style={{ width: sum.usedPct + '%' }} /></div>
        <div className="row"><span>카드 사용 {won(sum.cardUsed)}</span><span>한도 {won(sum.cardBudget)} ({sum.usedPct}%)</span></div>
        {sum.isCurrent && (
          <div className="meta">
            새 주기(초기화)까지 <b>{sum.daysLeft}일</b> · 하루 <b>{won(Math.max(0, sum.dailyAllowance))}</b> 사용 가능
          </div>
        )}
      </section>

      <section className="card">
        <h3>카드 한도 계산</h3>
        <dl>
          {sum.fixedIncomes.map((f, i) => (
            <div key={i}><dt>{f.name} <small>({md(f.date)}{f.received ? '' : ' 예정'})</small></dt><dd className="pos">+{won(f.amount)}</dd></div>
          ))}
          <div><dt>기타 수입</dt><dd className="pos">+{won(sum.extraIncome)}</dd></div>
          <div><dt>고정비 (계좌이체·현금)</dt><dd className="neg">-{won(sum.transferFixed)}</dd></div>
          <div><dt>현금·이체 지출</dt><dd className="neg">-{won(sum.cashSpent)}</dd></div>
          <div><dt>저축 목표</dt><dd className="neg">-{won(sum.savingGoal)}</dd></div>
          <div className="total"><dt>카드로 쓸 수 있는 총액</dt><dd>{won(sum.cardBudget)}</dd></div>
        </dl>
      </section>

      <section className="card">
        <h3>카드 사용 내역</h3>
        <dl>
          <div><dt>카드 고정비</dt><dd>{won(sum.cardFixed)}</dd></div>
          <div><dt>카드 변동 지출</dt><dd>{won(sum.cardVariable)}</dd></div>
          <div className="total"><dt>카드 사용 합계</dt><dd>{won(sum.cardUsed)}</dd></div>
        </dl>
      </section>

      {sum.byCategory.length > 0 && (
        <section className="card">
          <h3>카테고리별 지출</h3>
          {sum.byCategory.map(c => (
            <div className="cat" key={c.category}>
              <span>{c.category}</span>
              <div className="bar sm"><i style={{ width: (c.amount / maxCat) * 100 + '%' }} /></div>
              <b>{won(c.amount)}</b>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

/* ---------------- 내역 ---------------- */
const expenseRatingLabels: Record<ExpenseRating, string> = {
  '+': '+ 늘리기',
  '0': '0 유지하기',
  '-': '− 줄이기',
};
const expenseRatings: ExpenseRating[] = ['+', '0', '-'];

function Ledger({ sum, today, sharedHourlyRate, setKey, onEdit }: { sum: Summary; today: string; sharedHourlyRate: number; setKey: (k: string) => void; onEdit: (i: Expense | Income) => void }) {
  const [filter, setFilter] = useState<'all' | Method | 'income'>('all');
  const [sortByAmount, setSortByAmount] = useState(false);
  const [reduceOnly, setReduceOnly] = useState(false);
  const showWorkTime = Number.isSafeInteger(sharedHourlyRate) && sharedHourlyRate > 0;
  const rows: (Expense | Income)[] = [
    ...(filter === 'income' ? [] : sum.expenses.filter(e => filter === 'all' || e.method === filter)),
    ...(filter === 'all' || filter === 'income' ? sum.incomes : []),
  ].filter(r => !reduceOnly || (r.kind === 'expense' && r.rating === '-'))
    .sort((a, b) => (sortByAmount ? b.amount - a.amount : 0)
    || b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const groups = new Map<string | null, (Expense | Income)[]>();
  rows.forEach(r => {
    const date = sortByAmount ? null : r.date;
    const group = groups.get(date);
    if (group) group.push(r);
    else groups.set(date, [r]);
  });
  const dday = sum.isCurrent ? daysBetween(today, sum.end) : null;
  const spent = sum.expenses.reduce((a, b) => a + b.amount, 0);
  const spentCard = sum.expenses.filter(e => e.method === 'card').reduce((a, b) => a + b.amount, 0);
  return (
    <>
      <CycleNav sum={sum} setKey={setKey} />
      <section className="card">
        <dl>
          {dday !== null && <div><dt>카드 주기 종료({md(sum.end)})까지</dt><dd className="dday">{dday === 0 ? 'D-DAY' : `D-${dday}`}</dd></div>}
          <div className="total"><dt>{Number(sum.key.slice(5))}월 지출 합계</dt><dd className="neg">{won(spent)}</dd></div>
          <div><dt>카드 {won(spentCard)}</dt><dd>현금/이체 {won(spent - spentCard)}</dd></div>
        </dl>
      </section>
      <div className="seg">
        {([['all', '전체'], ['card', '카드'], ['cash', '현금/이체'], ['income', '수입']] as const).map(([v, l]) => (
          <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>{l}</button>
        ))}
      </div>
      <div className="ledger-sort">
        <button type="button" aria-pressed={sortByAmount} onClick={() => setSortByAmount(active => !active)}>
          높은 금액순
        </button>
        <button type="button" data-expense-rating="-" aria-pressed={reduceOnly} onClick={() => setReduceOnly(active => !active)}>
          줄이기만 보기
        </button>
      </div>
      {reduceOnly && (
        <section className="card" aria-live="polite">
          <dl>
            <div>
              <dt>줄이기 지출 합계</dt>
              <dd data-expense-rating="-">{won(rows.reduce((total, row) => total + row.amount, 0))}</dd>
            </div>
          </dl>
        </section>
      )}
      {rows.length === 0 && (
        <p className="empty" role="status">
          {filter !== 'all' || reduceOnly
            ? '조건에 맞는 내역이 없어요.'
            : <>이 기간에 입력된 내역이 없어요.<br />아래 ＋ 입력 버튼으로 추가하세요.</>}
        </p>
      )}
      {[...groups].map(([d, list]) => (
        <section className="card" key={d ?? 'amount'}>
          {d !== null && <h4>{mdw(d)}</h4>}
          {list.map(r => (
            <button className="item" key={r.id} onClick={() => onEdit(r)}>
              <div>
                <b>{r.kind === 'expense' ? (r.memo || r.category) : r.title}</b>
                <small>
                  {sortByAmount && `${mdw(r.date)} · `}
                  {r.kind === 'expense' ? `${r.category} · ${r.method === 'card' ? '카드' : '현금/이체'}` : '수입'} · {r.who}
                </small>
              </div>
              <span className={r.kind === 'income' ? 'pos' : 'ledger-expense-amount'}>
                <span>{r.kind === 'income' ? '+' : '-'}{won(r.amount)}</span>
                {r.kind === 'expense' && showWorkTime && (
                  <small>약 {workTime(r.amount, sharedHourlyRate)}</small>
                )}
                {r.kind === 'expense' && r.rating && (
                  <small data-expense-rating={r.rating}>{expenseRatingLabels[r.rating]}</small>
                )}
              </span>
            </button>
          ))}
        </section>
      ))}
    </>
  );
}

/* ---------------- 입력 시트 ---------------- */
function AmountInput({ value, onChange, placeholder }: { value: number; onChange: (n: number) => void; placeholder?: string }) {
  return (
    <div className="amt">
      <input inputMode="numeric" value={comma(value)} placeholder={placeholder ?? '0'} onChange={e => onChange(digits(e.target.value))} />
      <span>원</span>
    </div>
  );
}

/** 일자 선택: 1~31일만 선택 가능 (0·빈 값 입력 불가) */
function DaySelect({ value, onChange, max = 31 }: { value: number; onChange: (n: number) => void; max?: number }) {
  const v = Math.min(max, Math.max(1, value || 1));
  return (
    <select value={v} onChange={e => onChange(Number(e.target.value))}>
      {Array.from({ length: max }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}일</option>)}
    </select>
  );
}

function EntrySheet({ init, onClose, save, remove }: {
  init: { type: 'expense' | 'income'; item?: Expense | Income };
  onClose: () => void; save: (i: Item) => void; remove: (id: string) => void;
}) {
  const ex = init.item?.kind === 'expense' ? init.item : undefined;
  const inc = init.item?.kind === 'income' ? init.item : undefined;
  const [type, setType] = useState(init.type);
  const [date, setDate] = useState(init.item?.date ?? todayStr());
  const [amount, setAmount] = useState(init.item?.amount ?? 0);
  const [category, setCategory] = useState(ex?.category ?? CATEGORIES[0]);
  const [method, setMethod] = useState<Method>(ex?.method ?? 'card');
  const [rating, setRating] = useState<ExpenseRating | null>(ex?.rating ?? null);
  const [memo, setMemo] = useState(ex?.memo ?? inc?.title ?? '');
  const editing = !!init.item;
  const [scanMsg, setScanMsg] = useState('');
  const [ocrText, setOcrText] = useState('');

  const scan = async (file: File) => {
    try {
      const r = await readReceipt(file, setScanMsg);
      setOcrText(r.text);
      if (r.amount > 0) setAmount(r.amount);
      if (r.date) setDate(r.date);
      if (r.merchant) setMemo(r.merchant);
      if (r.method) setMethod(r.method);
      notify(r.amount > 0 ? '인식했어요. 금액·날짜를 꼭 확인해 주세요.' : '금액을 찾지 못했어요. 직접 입력해 주세요.');
    } catch (e) {
      notify('영수증 인식 실패: ' + String(e));
    } finally {
      setScanMsg('');
    }
  };

  const submit = () => {
    if (amount <= 0) return notify('금액을 입력해 주세요.');
    const base = { id: init.item?.id ?? uid(), date, amount, who: init.item?.who ?? getMe(), createdAt: init.item?.createdAt ?? Date.now() };
    if (type === 'expense') save({ ...base, kind: 'expense', category, memo: memo.trim(), method, rating });
    else save({ ...base, kind: 'income', title: memo.trim() || '수입' });
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="seg">
          <button className={type === 'expense' ? 'on' : ''} disabled={editing} onClick={() => setType('expense')}>지출</button>
          <button className={type === 'income' ? 'on' : ''} disabled={editing} onClick={() => setType('income')}>수입</button>
        </div>
        {type === 'expense' && !editing && (
          <div className="scan">
            <div className="scanrow">
              <label className="scanbtn">
                📷 영수증 촬영
                <input type="file" accept="image/*" capture="environment" hidden disabled={!!scanMsg} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) scan(f); }} />
              </label>
              <label className="scanbtn alt">
                🖼 사진 선택
                <input type="file" accept="image/*" hidden disabled={!!scanMsg} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) scan(f); }} />
              </label>
            </div>
            {scanMsg && <small>{scanMsg}</small>}
            {ocrText && !scanMsg && (
              <details className="ocr">
                <summary>인식된 글자 보기 (금액이 틀리면 여기서 확인)</summary>
                <pre>{ocrText}</pre>
              </details>
            )}
          </div>
        )}
        <label>금액<AmountInput value={amount} onChange={setAmount} /></label>
        <div className="quick">
          {[1000, 10000, 50000, 100000].map(n => <button key={n} onClick={() => setAmount(amount + n)}>+{comma(n)}</button>)}
          <button onClick={() => setAmount(0)}>지우기</button>
        </div>
        <label>날짜<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        {type === 'expense' && (
          <>
            <label>결제수단
              <div className="seg">
                <button className={method === 'card' ? 'on' : ''} onClick={() => setMethod('card')}>카드</button>
                <button className={method === 'cash' ? 'on' : ''} onClick={() => setMethod('cash')}>현금/이체</button>
              </div>
            </label>
            <label>카테고리
              <div className="chips">
                {CATEGORIES.map(c => <button key={c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>{c}</button>)}
              </div>
            </label>
          </>
        )}
        <label>{type === 'expense' ? '메모' : '수입 내용'}
          <input value={memo} placeholder={type === 'expense' ? '예) 마트 장보기' : '예) 상여금, 용돈'} onChange={e => setMemo(e.target.value)} />
        </label>
        {type === 'expense' && (
          <div role="group" aria-label="지출 평가">
            <p className="hint">들인 시간과 얻은 만족을 생각하면, 이런 지출을 앞으로 어떻게 하고 싶나요?</p>
            <div className="seg">
              {expenseRatings.map(value => (
                <button type="button" key={value} data-expense-rating={value} aria-pressed={rating === value}
                  onClick={() => setRating(current => current === value ? null : value)}>
                  {expenseRatingLabels[value]}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="actions">
          {editing && <DeleteButton onDelete={() => { remove(init.item!.id); onClose(); }} />}
          <button onClick={onClose}>취소</button>
          <button className="primary" onClick={submit}>{editing ? '수정' : '저장'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 고정비 ---------------- */
function FixedTab({ items, save, remove }: { items: Item[]; save: (i: Item) => void; remove: (id: string) => void }) {
  const list = items.filter((i): i is Fixed => i.kind === 'fixed').sort((a, b) => a.day - b.day);
  const [edit, setEdit] = useState<Fixed | 'new' | null>(null);
  const total = (m: Method) => list.filter(f => f.active && f.method === m).reduce((a, b) => a + b.amount, 0);
  return (
    <>
      <h2>고정비용</h2>
      <p className="hint">한 번 등록하면 매월 자동 반영돼요. 금액이 바뀔 때만 항목을 눌러 수정하세요.</p>
      <section className="card">
        <dl>
          <div><dt>카드 자동결제 (카드 사용액에 포함)</dt><dd>{won(total('card'))}</dd></div>
          <div><dt>계좌이체·현금 (카드 한도에서 차감)</dt><dd>{won(total('cash'))}</dd></div>
          <div className="total"><dt>월 고정비용 합계</dt><dd className="neg">{won(total('card') + total('cash'))}</dd></div>
        </dl>
      </section>
      {list.length === 0 && <p className="empty">등록된 고정비가 없어요. 월세·통신비·보험료 등을 추가해 보세요.</p>}
      <section className="card">
        {list.map(f => (
          <button className={'item' + (f.active ? '' : ' off')} key={f.id} onClick={() => setEdit(f)}>
            <div><b>{f.name}</b><small>매월 {f.day}일 · {f.method === 'card' ? '카드' : '계좌이체/현금'}{f.active ? '' : ' · 중지'}</small></div>
            <span>{won(f.amount)}</span>
          </button>
        ))}
      </section>
      <button className="primary wide" onClick={() => setEdit('new')}>＋ 고정비 추가</button>
      {edit && <FixedSheet init={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} save={save} remove={remove} />}
    </>
  );
}

function FixedSheet({ init, onClose, save, remove }: { init?: Fixed; onClose: () => void; save: (i: Item) => void; remove: (id: string) => void }) {
  const [name, setName] = useState(init?.name ?? '');
  const [amount, setAmount] = useState(init?.amount ?? 0);
  const [day, setDay] = useState(init?.day ?? 1);
  const [method, setMethod] = useState<Method>(init?.method ?? 'cash');
  const [active, setActive] = useState(init?.active ?? true);
  const submit = () => {
    if (!name.trim() || amount <= 0) return notify('이름과 금액을 입력해 주세요.');
    save({ id: init?.id ?? uid(), kind: 'fixed', name: name.trim(), amount, day: Math.min(31, Math.max(1, day)), method, active, createdAt: init?.createdAt ?? Date.now() });
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <label>항목명<input value={name} placeholder="예) 월세, 통신비, 보험료" onChange={e => setName(e.target.value)} /></label>
        <label>월 금액<AmountInput value={amount} onChange={setAmount} /></label>
        <label>매월 결제일<DaySelect value={day} onChange={setDay} /></label>
        <label>결제 방식
          <div className="seg">
            <button className={method === 'card' ? 'on' : ''} onClick={() => setMethod('card')}>카드</button>
            <button className={method === 'cash' ? 'on' : ''} onClick={() => setMethod('cash')}>계좌이체/현금</button>
          </div>
        </label>
        <label className="check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> 적용 중</label>
        <div className="actions">
          {init && <DeleteButton onDelete={() => { remove(init.id); onClose(); }} />}
          <button onClick={onClose}>취소</button>
          <button className="primary" onClick={submit}>저장</button>
        </div>
      </div>
    </div>
  );
}

function IncomeSheet({ init, onClose, save, remove }: { init?: FixedIncome; onClose: () => void; save: (i: Item) => void; remove: (id: string) => void }) {
  const [name, setName] = useState(init?.name ?? '');
  const [amount, setAmount] = useState(init?.amount ?? 0);
  const [day, setDay] = useState(init?.day ?? 21);
  const [active, setActive] = useState(init?.active ?? true);
  const submit = () => {
    if (!name.trim() || amount <= 0) return notify('이름과 금액을 입력해 주세요.');
    save({ id: init?.id ?? uid(), kind: 'fixedIncome', name: name.trim(), amount, day: Math.min(31, Math.max(1, day)), active, createdAt: init?.createdAt ?? Date.now() });
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <label>항목명<input value={name} placeholder="예) 내 월급, 아내 월급, 임대수입" onChange={e => setName(e.target.value)} /></label>
        <label>월 금액<AmountInput value={amount} onChange={setAmount} /></label>
        <label>매월 입금일<DaySelect value={day} onChange={setDay} /></label>
        <label className="check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> 적용 중</label>
        <div className="actions">
          {init && <DeleteButton onDelete={() => { remove(init.id); onClose(); }} />}
          <button onClick={onClose}>취소</button>
          <button className="primary" onClick={submit}>저장</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 고정수익·설정 ---------------- */
function IncomeTab({ items, settings, save, remove, status, user, store }: {
  items: Item[]; settings: Settings; save: (i: Item) => void; remove: (id: string) => void; status: Status; user: User; store: Store | null;
}) {
  const [d, setD] = useState(settings);
  useEffect(() => setD(settings), [settings]);
  const [me, setMe] = useState(getMe());
  const list = items.filter((i): i is FixedIncome => i.kind === 'fixedIncome').sort((a, b) => a.day - b.day);
  const [edit, setEdit] = useState<FixedIncome | 'new' | null>(null);
  const total = list.filter(f => f.active).reduce((a, b) => a + b.amount, 0);

  // 이전 버전의 단일 월급 설정을 고정수익 항목으로 1회 이전 (고정 id 로 중복 방지)
  useEffect(() => {
    if (status !== 'cloud' || settings.salary <= 0 || list.length > 0) return;
    save({ id: 'fi-salary', kind: 'fixedIncome', name: '월급', amount: settings.salary, day: settings.salaryDay, active: true, createdAt: Date.now() });
    save({ ...settings, salary: 0, updatedAt: Date.now() });
  }, [status, settings, list.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const clamp = (n: number, max: number) => Math.min(max, Math.max(1, n || 1));
  const saveSettings = () => {
    if (!Number.isSafeInteger(d.sharedHourlyRate ?? 0)) return notify('공동 환산 시급을 확인해 주세요.');
    save({ ...d, cardStartDay: clamp(d.cardStartDay, 28), updatedAt: Date.now() });
    localStorage.setItem(ME_KEY, me.trim() || '나');
    notify('저장했어요.');
  };
  const uploadLocal = () => {
    const local = readLocalItems();
    if (!store || local.length === 0) return notify('올릴 이 기기 데이터가 없어요.');
    local.forEach(i => store.save(i));
    localStorage.removeItem('household:items');
  };

  return (
    <>
      <h2>고정수익</h2>
      <p className="hint">월급·부수입 등을 여러 개 등록할 수 있어요. 한 번 등록하면 매월 자동 반영되고, 금액이 바뀔 때만 수정하세요.</p>
      <section className="card">
        <dl><div className="total"><dt>월 고정수익 합계</dt><dd className="pos">+{won(total)}</dd></div></dl>
      </section>
      {list.length === 0 && <p className="empty">등록된 고정수익이 없어요. 월급을 추가해 보세요.</p>}
      <section className="card">
        {list.map(f => (
          <button className={'item' + (f.active ? '' : ' off')} key={f.id} onClick={() => setEdit(f)}>
            <div><b>{f.name}</b><small>매월 {f.day}일{f.active ? '' : ' · 중지'}</small></div>
            <span className="pos">+{won(f.amount)}</span>
          </button>
        ))}
      </section>
      <button className="primary wide" onClick={() => setEdit('new')}>＋ 고정수익 추가</button>
      {edit && <IncomeSheet init={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} save={save} remove={remove} />}

      <section className="card form" style={{ marginTop: 16 }}>
        <h3>가계부 설정</h3>
        <label>카드 주기 시작일 <small>(14 → 14일~다음달 13일)</small><DaySelect max={28} value={d.cardStartDay} onChange={n => setD({ ...d, cardStartDay: n })} /></label>
        <label>월 저축 목표<AmountInput value={d.savingGoal} onChange={n => setD({ ...d, savingGoal: n })} /></label>
        <label>공동 환산 시급 <small>(시간당)</small>
          <AmountInput value={d.sharedHourlyRate ?? 0} onChange={n => setD({ ...d, sharedHourlyRate: n })} placeholder="미설정" />
        </label>
        <p className="hint">두 분이 같은 시급을 사용해 지출 금액을 일한 시간으로 환산해요. 비워두면 시간을 표시하지 않아요.</p>
        <label>이 기기 사용자 이름 <small>(내역에 표시)</small><input value={me} onChange={e => setMe(e.target.value)} placeholder="나 / 아내" /></label>
        <button className="primary wide" onClick={saveSettings}>저장</button>
      </section>

      <section className="card form">
        <h3>계정 <small>{status === 'cloud' ? '🟢 동기화 중' : status === 'error' ? '🔴 오류' : '🟡 연결 중'}</small></h3>
        <p className="hint">{user.email} 로 로그인됨</p>
        {readLocalItems().length > 0 && <button className="wide" onClick={uploadLocal} disabled={status !== 'cloud'}>이 기기에 남은 예전 데이터를 서버로 올리기</button>}
        <button className="wide" onClick={() => signOutUser()}>로그아웃</button>
      </section>
    </>
  );
}
