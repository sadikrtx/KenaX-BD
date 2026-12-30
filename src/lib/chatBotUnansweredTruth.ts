import type { ChatBotUnansweredItem } from '../types';
import { APP_ENV } from './appEnv';
import { fetchChatBotUnanswered } from './chatBotApiClient';

/**
 * Single source of truth for unanswered Chat Bot items across ALL admin surfaces:
 * - উত্তর হয়নি subtab badge
 * - উত্তর হয়নি tab heading count ("Nটি বাকি")
 * - জ্ঞান ভান্ডার "উত্তর বাকি" group & filter count
 * - বটের অর্ডার analytics breakdown "উত্তর হয়নি" count
 *
 * Definition: status === 'open', NOT a test message (!isTest), and NOT dismissed by the owner.
 */
export const UNANSWERED_DISMISSED_STORAGE_KEY = `kenax_unanswered_dismissed_v1:${
  APP_ENV === 'production' ? 'production' : 'test'
}`;

export const UNANSWERED_TRUTH_UPDATED_EVENT = 'kx-unanswered-truth-updated';

export function readDismissedUnansweredIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(UNANSWERED_DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function writeDismissedUnansweredIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UNANSWERED_DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage quota errors
  }
}

export function filterActiveUnanswered(
  raw: ChatBotUnansweredItem[],
  dismissedIds: Set<string> = readDismissedUnansweredIds()
): ChatBotUnansweredItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((u) => Boolean(u && u.status === 'open' && !u.isTest && !dismissedIds.has(u.id)));
}

export async function fetchActiveUnansweredTruth(): Promise<ChatBotUnansweredItem[]> {
  const res = await fetchChatBotUnanswered(false);
  const raw = Array.isArray(res?.unanswered) ? res.unanswered : [];
  return filterActiveUnanswered(raw, readDismissedUnansweredIds());
}

export function emitUnansweredTruthUpdated(count?: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(UNANSWERED_TRUTH_UPDATED_EVENT, {
      detail: typeof count === 'number' ? { count } : {},
    })
  );
}
