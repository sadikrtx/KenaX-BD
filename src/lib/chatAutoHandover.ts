// Shared Auto AI Handover state calculation for Admin Inbox, Storefront Widget, and Server Routes

export interface ChatBotAutoHandoverConfig {
  enabled: boolean;
  timeoutMinutes: number;
}

export const DEFAULT_AUTO_HANDOVER_CONFIG: ChatBotAutoHandoverConfig = {
  enabled: true,
  timeoutMinutes: 6,
};

export interface HandoverMessageLike {
  sender?: string;
  senderType?: string;
  createdAt?: string;
  timestamp?: string;
}

export interface HandoverConversationLike {
  humanTakeover?: boolean;
  takenOverAt?: string;
  updatedAt?: string;
  customerBlocked?: boolean;
  isBlockedIp?: boolean;
  messages?: HandoverMessageLike[];
}

export interface ResolveAutoAiHandoverOptions {
  aiGloballyEnabled?: boolean;
}

export interface AutoAiHandoverState {
  mode: 'ai' | 'human';
  enabled: boolean;
  timeoutMinutes: number;
  isTimerActive: boolean;
  waitingForCustomer: boolean;
  expired: boolean;
  anchorMs: number | null;
  deadlineMs: number | null;
  remainingMs: number;
  reason: 'ai_active' | 'handover_disabled' | 'awaiting_first_staff_reply' | 'customer_replied' | 'waiting_for_customer';
}

export function normalizeAutoHandoverConfig(
  raw?: Partial<ChatBotAutoHandoverConfig> | null
): ChatBotAutoHandoverConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AUTO_HANDOVER_CONFIG };
  }
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_AUTO_HANDOVER_CONFIG.enabled;
  const parsedMinutes = Number(raw.timeoutMinutes);
  const timeoutMinutes = Number.isFinite(parsedMinutes)
    ? Math.max(1, Math.min(60, Math.round(parsedMinutes)))
    : DEFAULT_AUTO_HANDOVER_CONFIG.timeoutMinutes;
  return { enabled, timeoutMinutes };
}

function parseTimestampMs(value: unknown): number {
  if (!value || typeof value !== 'string') return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function isStaffHandoverMessage(msg: HandoverMessageLike): boolean {
  return msg.sender === 'staff' || msg.senderType === 'staff';
}

function isCustomerHandoverMessage(msg: HandoverMessageLike): boolean {
  return msg.sender === 'customer' || msg.senderType === 'customer';
}

/**
 * Resolves live Auto AI Handover state and countdown from conversation timestamps.
 *
 * Rules:
 * 1. If conversation is blocked or global AI is OFF -> NEVER auto-enable AI (`expired: false`, `isTimerActive: false`).
 * 2. If not in humanTakeover -> AI active (`mode: 'ai'`).
 * 3. If auto handover disabled -> human active with no countdown (`isTimerActive: false`).
 * 4. Staff took over and has not replied since taking over -> countdown from `takenOverAt` (or latest customer msg / updatedAt).
 * 5. Staff replied AFTER customer's latest message -> timer resets & waits (`waitingForCustomer: true`, `isTimerActive: false`).
 * 6. Customer sent a message AFTER staff's latest reply -> fresh countdown starts from that customer message timestamp.
 * 7. When `nowMs >= anchorMs + timeoutMinutes * 60_000` -> `expired: true`.
 */
export function resolveAutoAiHandoverState(
  conv: HandoverConversationLike | null | undefined,
  rawConfig?: Partial<ChatBotAutoHandoverConfig> | null,
  nowMs: number = Date.now(),
  options?: ResolveAutoAiHandoverOptions
): AutoAiHandoverState {
  const config = normalizeAutoHandoverConfig(rawConfig);
  const timeoutMs = config.timeoutMinutes * 60_000;

  if (conv?.customerBlocked || conv?.isBlockedIp || options?.aiGloballyEnabled === false) {
    return {
      mode: conv?.humanTakeover ? 'human' : 'ai',
      enabled: false,
      timeoutMinutes: config.timeoutMinutes,
      isTimerActive: false,
      waitingForCustomer: false,
      expired: false,
      anchorMs: null,
      deadlineMs: null,
      remainingMs: 0,
      reason: 'handover_disabled',
    };
  }

  if (!conv || !conv.humanTakeover) {
    return {
      mode: 'ai',
      enabled: config.enabled,
      timeoutMinutes: config.timeoutMinutes,
      isTimerActive: false,
      waitingForCustomer: false,
      expired: false,
      anchorMs: null,
      deadlineMs: null,
      remainingMs: 0,
      reason: 'ai_active',
    };
  }

  if (!config.enabled) {
    return {
      mode: 'human',
      enabled: false,
      timeoutMinutes: config.timeoutMinutes,
      isTimerActive: false,
      waitingForCustomer: false,
      expired: false,
      anchorMs: null,
      deadlineMs: null,
      remainingMs: 0,
      reason: 'handover_disabled',
    };
  }

  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  let lastStaffMs = 0;
  let lastCustomerMs = 0;

  for (const msg of messages) {
    if (!msg) continue;
    const msgMs = parseTimestampMs(msg.createdAt || msg.timestamp);
    if (!msgMs) continue;
    if (isStaffHandoverMessage(msg)) {
      if (msgMs > lastStaffMs) lastStaffMs = msgMs;
    } else if (isCustomerHandoverMessage(msg)) {
      if (msgMs > lastCustomerMs) lastCustomerMs = msgMs;
    }
  }

  const takenOverMs = parseTimestampMs(conv.takenOverAt);
  const updatedMs = parseTimestampMs(conv.updatedAt);

  let anchorMs = 0;
  let reason: AutoAiHandoverState['reason'] = 'awaiting_first_staff_reply';

  if (lastStaffMs === 0 || (takenOverMs > 0 && lastStaffMs < takenOverMs)) {
    // Staff opened/took over chat and has not replied since taking control
    anchorMs = takenOverMs || lastCustomerMs || updatedMs || nowMs;
    reason = 'awaiting_first_staff_reply';
  } else if (lastCustomerMs > lastStaffMs) {
    // Staff replied earlier, then customer replied -> fresh countdown from customer reply
    anchorMs = lastCustomerMs;
    reason = 'customer_replied';
  } else {
    // Staff has replied after the customer's latest message -> waiting for customer
    return {
      mode: 'human',
      enabled: true,
      timeoutMinutes: config.timeoutMinutes,
      isTimerActive: false,
      waitingForCustomer: true,
      expired: false,
      anchorMs: null,
      deadlineMs: null,
      remainingMs: timeoutMs,
      reason: 'waiting_for_customer',
    };
  }

  const effectiveAnchorMs = Math.min(anchorMs, nowMs);
  const deadlineMs = effectiveAnchorMs + timeoutMs;
  const remainingMs = Math.max(0, deadlineMs - nowMs);
  const expired = nowMs >= deadlineMs;

  return {
    mode: 'human',
    enabled: true,
    timeoutMinutes: config.timeoutMinutes,
    isTimerActive: true,
    waitingForCustomer: false,
    expired,
    anchorMs: effectiveAnchorMs,
    deadlineMs,
    remainingMs,
    reason,
  };
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaCountdownDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] || d);
}

export function formatHandoverCountdownBn(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return toBanglaCountdownDigits(`${mm}:${ss}`);
}
