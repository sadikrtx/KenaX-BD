import React, { useState } from 'react';
import {
  Megaphone,
  CalendarClock,
  CheckCircle2,
  XCircle,
  RotateCcw,
  UserCheck,
  Trash2,
  AlertTriangle,
  Plus,
  Terminal,
} from 'lucide-react';
import type {
  ScheduledTelegramBroadcast,
  StaffUser,
  TelegramBotSettings,
  TelegramStaffChatLink,
  UserRole,
} from '../../../types/index.ts';
import {
  maskTelegramDestination,
  TELEGRAM_PERMANENT_MENU_BUTTONS,
  type TelegramIntegrationDestinations,
} from '../../../lib/telegramAutomationHelpers.ts';

interface TelegramBroadcastAndCommandsPanelProps {
  settings: TelegramBotSettings;
  destinations: TelegramIntegrationDestinations;
  currentRole: UserRole;
  currentActorName: string;
  broadcasts: ScheduledTelegramBroadcast[];
  staffMembers?: StaffUser[];
  onRefreshBroadcasts: () => Promise<void>;
  onChangeSettings: (next: TelegramBotSettings) => void;
  onSaveSettings: (next: TelegramBotSettings) => Promise<void>;
  onNotify: (tone: 'success' | 'error', text: string) => void;
}

const STATUS_BADGE_MAP: Record<
  ScheduledTelegramBroadcast['status'],
  { labelBn: string; cls: string }
> = {
  pending_owner_approval: {
    labelBn: 'মালিকের অনুমোদনের অপেক্ষায়',
    cls: 'bg-amber-50 border-amber-200 text-amber-800',
  },
  approved: {
    labelBn: 'অনুমোদিত (নির্ধারিত সময়ে পোস্ট হবে)',
    cls: 'bg-teal-50 border-teal-200 text-[#0F766E]',
  },
  returned: {
    labelBn: 'সংশোধনের জন্য ফেরত',
    cls: 'bg-orange-50 border-orange-200 text-orange-800',
  },
  discarded: {
    labelBn: 'বাতিল হয়েছে',
    cls: 'bg-slate-100 border-slate-200 text-slate-600',
  },
  posted: {
    labelBn: 'চ্যানেলে পোস্ট হয়েছে',
    cls: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  },
};

export const TelegramBroadcastAndCommandsPanel: React.FC<
  TelegramBroadcastAndCommandsPanelProps
> = ({
  settings,
  destinations,
  currentRole,
  currentActorName,
  broadcasts,
  staffMembers = [],
  onRefreshBroadcasts,
  onChangeSettings,
  onSaveSettings,
  onNotify,
}) => {
  // Broadcast composer state
  const [title, setTitle] = useState('');
  const [messageText, setMessageText] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [submittingBroadcast, setSubmittingBroadcast] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  // Staff Chat Linking state
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<UserRole>('manager');
  const [newStaffChatId, setNewStaffChatId] = useState('');

  const channelReady = Boolean(destinations.connected && destinations.channelId);
  const isOwner = currentRole === 'super_admin';

  const handleCreateBroadcastDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelReady || !messageText.trim()) return;
    setSubmittingBroadcast(true);
    try {
      const resp = await fetch('/api/telegram/broadcasts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: title.trim() || undefined,
          messageHtml: messageText.trim(),
          photoUrl: photoUrl.trim() || undefined,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
          actorName: currentActorName,
          actorRole: currentRole,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'ব্রডকাস্ট ড্রাফট তৈরি করা যায়নি।');
      }
      setTitle('');
      setMessageText('');
      setPhotoUrl('');
      setScheduledAt('');
      onNotify('success', data.messageBn || 'অনুমোদনের জন্য পাঠানো হয়েছে।');
      await onRefreshBroadcasts();
    } catch (err: any) {
      onNotify('error', err?.message || 'ব্রডকাস্ট পাঠানো ব্যর্থ হয়েছে।');
    } finally {
      setSubmittingBroadcast(false);
    }
  };

  const handleBroadcastDecision = async (
    id: string,
    decision: 'approve' | 'return' | 'discard'
  ) => {
    setActingId(id);
    try {
      const resp = await fetch(`/api/telegram/broadcasts/${encodeURIComponent(id)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          decision,
          actorName: currentActorName,
          actorRole: currentRole,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'অ্যাকশন সম্পন্ন করা যায়নি।');
      }
      onNotify(
        'success',
        decision === 'approve'
          ? 'ব্রডকাস্ট অনুমোদিত হয়েছে।'
          : decision === 'return'
            ? 'ব্রডকাস্ট সংশোধনের জন্য ফেরত পাঠানো হয়েছে।'
            : 'ব্রডকাস্ট বাতিল করা হয়েছে।'
      );
      await onRefreshBroadcasts();
    } catch (err: any) {
      onNotify('error', err?.message || 'ত্রুটি হয়েছে।');
    } finally {
      setActingId(null);
    }
  };

  const handleLinkStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim() || !newStaffChatId.trim()) return;
    const existing = Array.isArray(settings.staffChatLinks) ? settings.staffChatLinks : [];
    const entry: TelegramStaffChatLink = {
      staffId: `staff_${Date.now()}`,
      staffName: newStaffName.trim(),
      staffRole: newStaffRole,
      chatId: newStaffChatId.trim(),
      linkedAt: new Date().toISOString(),
      approvedBy: currentActorName,
    };
    const next: TelegramBotSettings = {
      ...settings,
      staffChatLinks: [...existing.filter((x) => x.chatId !== entry.chatId), entry],
    };
    onChangeSettings(next);
    await onSaveSettings(next);
    setNewStaffName('');
    setNewStaffChatId('');
    onNotify('success', `${entry.staffName}-এর টেলিগ্রাম চ্যাট লিংক করা হয়েছে।`);
  };

  const handleUnlinkStaff = async (chatId: string) => {
    const existing = Array.isArray(settings.staffChatLinks) ? settings.staffChatLinks : [];
    const next: TelegramBotSettings = {
      ...settings,
      staffChatLinks: existing.filter((x) => x.chatId !== chatId),
    };
    onChangeSettings(next);
    await onSaveSettings(next);
    onNotify('success', 'স্টাফ চ্যাট লিংক সরানো হয়েছে।');
  };

  const staffLinks = Array.isArray(settings.staffChatLinks) ? settings.staffChatLinks : [];

  return (
    <div className="space-y-5">
      {/* 1. Channel Broadcast Composer + Owner Approval Flow */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#0F766E]" />
            <h3 className="text-sm font-extrabold text-slate-900">চ্যানেল ব্রডকাস্ট</h3>
          </div>
          {destinations.channelId && (
            <span className="text-xs font-mono font-bold text-[#0F766E] bg-[#FFF9EC] border border-[#EAE0C8] px-2.5 py-1 rounded-lg">
              গন্তব্য: {destinations.channelId}
            </span>
          )}
        </div>

        {!channelReady && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              {!destinations.connected
                ? 'Integration ট্যাবে Telegram সংযুক্ত না থাকায় চ্যানেল ব্রডকাস্ট পাঠানো যাবে না।'
                : 'Integration ট্যাবে Public Channel ID বসানো নেই — চ্যানেল আইডি যোগ করলে ব্রডকাস্ট চালু হবে।'}
            </span>
          </div>
        )}

        <form onSubmit={handleCreateBroadcastDraft} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                শিরোনাম (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="যেমন: উইন্টার ফ্ল্যাশ অফার"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                নির্ধারিত সময় (ঐচ্ছিক — ফাঁকা রাখলে অনুমোদনের সাথে সাথে পোস্ট)
              </label>
              <div className="relative flex items-center">
                <CalendarClock className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              ব্রডকাস্ট বার্তা *
            </label>
            <textarea
              rows={4}
              required
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="চ্যানেলের গ্রাহকদের জন্য বাংলা বা ইংরেজিতে বার্তা লিখুন..."
              className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              ছবির লিংক (ঐচ্ছিক HTTPS URL)
            </label>
            <input
              type="url"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-medium text-slate-500">
              সব ব্রডকাস্ট আগে মালিকের চ্যাটে ✅ অনুমোদনের জন্য যায় — অনুমোদন ছাড়া চ্যানেলে পোস্ট হয় না।
            </span>
            <button
              type="submit"
              disabled={!channelReady || submittingBroadcast || !messageText.trim()}
              className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {submittingBroadcast ? 'পাঠানো হচ্ছে...' : 'অনুমোদনের জন্য পাঠান'}
            </button>
          </div>
        </form>

        {/* Broadcast Approval & Schedule Queue */}
        {broadcasts.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-800">ব্রডকাস্ট অনুমোদন ও শিডিউল তালিকা</div>
            <div className="space-y-2">
              {broadcasts.slice(0, 10).map((b) => {
                const badge = STATUS_BADGE_MAP[b.status];
                return (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl bg-[#FFF9EC]/50 border border-[#EAE0C8] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {b.title || 'চ্যানেল ব্রডকাস্ট'}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${badge.cls}`}
                        >
                          {badge.labelBn}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 line-clamp-2">
                        {b.messageHtml.replace(/<[^>]+>/g, '')}
                      </p>
                      <div className="text-[11px] text-slate-500">
                        তৈরি করেছেন: {b.createdBy}
                        {b.scheduledAt ? ` · সময়: ${new Date(b.scheduledAt).toLocaleString('bn-BD')}` : ''}
                      </div>
                    </div>

                    {isOwner && b.status === 'pending_owner_approval' && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={actingId === b.id}
                          onClick={() => handleBroadcastDecision(b.id, 'approve')}
                          className="h-8 px-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>অনুমোদন</span>
                        </button>
                        <button
                          type="button"
                          disabled={actingId === b.id}
                          onClick={() => handleBroadcastDecision(b.id, 'return')}
                          className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>ফেরত</span>
                        </button>
                        <button
                          type="button"
                          disabled={actingId === b.id}
                          onClick={() => handleBroadcastDecision(b.id, 'discard')}
                          className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>বাতিল</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. Two-Way Staff Commands & Permanent Menu Buttons */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#0F766E]" />
            <h3 className="text-sm font-extrabold text-slate-900">টু-ওয়ে স্টাফ কমান্ড ও চ্যাট লিংকিং</h3>
          </div>
          <span className="text-[11px] font-bold text-[#0F766E] bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-lg">
            অচেনা চ্যাট নীরবে উপেক্ষা করা হয়
          </span>
        </div>

        {/* Permanent Menu Buttons Preview */}
        <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3.5 space-y-2">
          <div className="text-xs font-extrabold text-slate-800">
            স্থায়ী মেনু বাটন (লিংক করা স্টাফের চ্যাটে)
          </div>
          <div className="flex flex-wrap gap-2">
            {TELEGRAM_PERMANENT_MENU_BUTTONS.flat().map((btn) => (
              <span
                key={btn}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#EAE0C8] text-xs font-bold text-slate-800"
              >
                [{btn}]
              </span>
            ))}
          </div>
          <p className="text-[11px] text-slate-600">
            অর্ডার নম্বর (যেমন #KNX-1001) পাঠালে শুধু বৈধ পরবর্তী স্ট্যাটাস বাটন দেখাবে — কুরিয়ার বুকিং এখানে নেই। মালিকের জন্য ৫ মিনিটের "ফিরিয়ে নিন" বাটন চালু থাকে।
          </p>
        </div>

        {/* Link Verified Staff Form */}
        <form onSubmit={handleLinkStaff} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <div>
            <input
              type="text"
              required
              list="kenax-staff-datalist"
              value={newStaffName}
              onChange={(e) => {
                setNewStaffName(e.target.value);
                const matched = staffMembers.find((s) => s.name === e.target.value);
                if (matched) setNewStaffRole(matched.role);
              }}
              placeholder="স্টাফের নাম"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
            />
            <datalist id="kenax-staff-datalist">
              {staffMembers.map((s) => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
          </div>

          <select
            value={newStaffRole}
            onChange={(e) => setNewStaffRole(e.target.value as UserRole)}
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
          >
            <option value="super_admin">Super Admin</option>
            <option value="admin">Admin</option>
            <option value="manager">Manager</option>
            <option value="moderator">Moderator</option>
            <option value="staff">Staff</option>
          </select>

          <input
            type="text"
            required
            value={newStaffChatId}
            onChange={(e) => setNewStaffChatId(e.target.value)}
            placeholder="Telegram Chat ID"
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-900"
          />

          <button
            type="submit"
            className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>স্টাফ লিংক করুন</span>
          </button>
        </form>

        {/* Linked Staff List */}
        {staffLinks.length === 0 ? (
          <p className="text-xs text-slate-500">
            এখনো কোনো অতিরিক্ত স্টাফ চ্যাট লিংক করা হয়নি (Integration-এ দেওয়া মালিকের Chat ID স্বয়ংক্রিয়ভাবে Super Admin হিসেবে কাজ করে)।
          </p>
        ) : (
          <div className="space-y-2">
            {staffLinks.map((link) => (
              <div
                key={link.chatId}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {link.staffName}{' '}
                      <span className="text-slate-500 font-semibold">({link.staffRole})</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Chat ID: {maskTelegramDestination(link.chatId)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUnlinkStaff(link.chatId)}
                  aria-label="লিংক সরান"
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
