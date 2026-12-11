export type Method = 'card' | 'cash';
export type ExpenseRating = '+' | '0' | '-';

export interface Expense {
  id: string; kind: 'expense'; date: string; amount: number;
  category: string; memo: string; method: Method; who: string; createdAt: number;
  rating?: ExpenseRating | null;
}
export interface Income {
  id: string; kind: 'income'; date: string; amount: number;
  title: string; who: string; createdAt: number;
}
export interface Fixed {
  id: string; kind: 'fixed'; name: string; amount: number;
  day: number; method: Method; active: boolean; createdAt: number;
}
export interface FixedIncome {
  id: string; kind: 'fixedIncome'; name: string; amount: number;
  day: number; active: boolean; createdAt: number;
}
export interface Settings {
  id: 'settings'; kind: 'settings';
  salary: number; salaryDay: number; cardStartDay: number; savingGoal: number; updatedAt: number;
  sharedHourlyRate?: number;
}
export type Item = Expense | Income | Fixed | FixedIncome | Settings;

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings', kind: 'settings', salary: 0, salaryDay: 21, cardStartDay: 14, savingGoal: 0, updatedAt: 0,
};

export const CATEGORIES = ['식비', '카페/간식', '교통', '쇼핑', '생활', '의료', '육아/교육', '문화/여가', '경조사', '기타'];
