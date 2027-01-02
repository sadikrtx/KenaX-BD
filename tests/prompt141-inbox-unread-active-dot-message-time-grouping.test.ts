import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACTIVE_PRESENCE_WINDOW_MS,
  MESSAGE_TIME_GROUP_GAP_MS,
  computeActiveChannelsMap,
  computeMessageTimeGroups,
  formatMessageGroupDividerLabel,
  resolveCustomerPresence,
} from '../src/lib/inboxPresenceAndTime';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function run() {
  console.log('Testing Prompt 141 inbox unread, active dots & Messenger-style time grouping...');

  const nowMs = Date.parse('2027-01-02T04:30:00.000Z'); // 10:30 AM Asia/Dhaka

  // 1. Honest presence resolver — NEVER fakes active when no data exists
  assert.equal(ACTIVE_PRESENCE_WINDOW_MS, 5 * 60 * 1000);
  const noData = resolveCustomerPresence({ id: 'c-empty', messages: [] } as any, nowMs);
  assert.equal(noData.isActive, false);
  assert.equal(noData.lastSeenMs, null);
  assert.equal(noData.tooltipBn, '');

  // Bot/staff-only reply does NOT mark customer active
  const botOnly = resolveCustomerPresence(
    {
      id: 'c-bot-only',
      messages: [
        { id: 'm1', sender: 'bot', text: 'hi', timestamp: new Date(nowMs - 60_000).toISOString() },
      ],
    } as any,
    nowMs
  );
  assert.equal(botOnly.isActive, false);
  assert.equal(botOnly.lastSeenMs, null);

  // Active customer within 5 min
  const activeConv = resolveCustomerPresence(
    {
      id: 'c-active',
      channel: 'website',
      lastSeenAt: new Date(nowMs - 2 * 60_000).toISOString(),
    } as any,
    nowMs
  );
  assert.equal(activeConv.isActive, true);
  assert.equal(activeConv.tooltipBn, 'সক্রিয়');

  // Offline after 12 min
  const oldConv = resolveCustomerPresence(
    {
      id: 'c-old',
      channel: 'messenger',
      lastSeenAt: new Date(nowMs - 12 * 60_000).toISOString(),
    } as any,
    nowMs
  );
  assert.equal(oldConv.isActive, false);
  assert.equal(oldConv.tooltipBn, 'শেষ সক্রিয় ১২ মিনিট আগে');

  // Explicit isOnline === false overrides fresh timestamp
  const explicitlyOffline = resolveCustomerPresence(
    {
      id: 'c-off',
      isOnline: false,
      lastSeenAt: new Date(nowMs - 30_000).toISOString(),
    } as any,
    nowMs
  );
  assert.equal(explicitlyOffline.isActive, false);

  // 2. Active channel counts exclude comments
  const activeMap = computeActiveChannelsMap(
    [
      { id: 'w1', channel: 'website', lastSeenAt: new Date(nowMs - 60_000).toISOString() },
      { id: 'm1', channel: 'messenger', lastSeenAt: new Date(nowMs - 120_000).toISOString() },
      { id: 'wa1', channel: 'whatsapp', lastSeenAt: new Date(nowMs - 90_000).toISOString() },
      { id: 'm-old', channel: 'messenger', lastSeenAt: new Date(nowMs - 600_000).toISOString() },
      { id: 'cm1', channel: 'comments', lastSeenAt: new Date(nowMs - 10_000).toISOString() },
    ] as any,
    nowMs
  );
  assert.equal(activeMap.website, 1);
  assert.equal(activeMap.messenger, 1);
  assert.equal(activeMap.whatsapp, 1);
  assert.equal(activeMap.comments, 0);
  assert.equal(activeMap.all, 3);

  // 3. Message time grouping (10 min gap + new day)
  assert.equal(MESSAGE_TIME_GROUP_GAP_MS, 10 * 60 * 1000);
  const t1015 = Date.parse('2027-01-02T04:15:00.000Z'); // 10:15 Dhaka
  const t1016 = Date.parse('2027-01-02T04:16:00.000Z'); // 10:16 Dhaka
  const t1026 = Date.parse('2027-01-02T04:26:00.000Z'); // 10:26 Dhaka (10m gap from 10:16)
  const tYesterday = Date.parse('2027-01-01T14:05:00.000Z'); // গতকাল 20:05 Dhaka
  const tOlder = Date.parse('2026-12-30T06:30:00.000Z'); // 30 ডিসে 2026 12:30 Dhaka

  assert.equal(formatMessageGroupDividerLabel(t1015, nowMs), 'আজ ১০:১৫');
  assert.equal(formatMessageGroupDividerLabel(tYesterday, nowMs), 'গতকাল ২০:০৫');
  assert.ok(formatMessageGroupDividerLabel(tOlder, nowMs).includes('ডিসে'));

  const groups = computeMessageTimeGroups(
    [
      { timestamp: new Date(t1015).toISOString() },
      { timestamp: new Date(t1016).toISOString() },
      { timestamp: new Date(t1026).toISOString() },
    ],
    nowMs
  );
  assert.equal(groups.length, 3);
  assert.equal(groups[0].showDividerAbove, true);
  assert.equal(groups[0].dividerLabel, 'আজ ১০:১৫');
  assert.equal(groups[1].showDividerAbove, false);
  assert.equal(groups[2].showDividerAbove, true);
  assert.equal(groups[2].dividerLabel, 'আজ ১০:২৬');
  assert.equal(groups[0].groupIndex, groups[1].groupIndex);
  assert.notEqual(groups[1].groupIndex, groups[2].groupIndex);

  // Day change triggers new divider even if <10 min apart
  const midnightWrap = computeMessageTimeGroups(
    [
      { timestamp: '2027-01-01T17:58:00.000Z' }, // 23:58 Dhaka Jan 1
      { timestamp: '2027-01-01T18:02:00.000Z' }, // 00:02 Dhaka Jan 2 (only 4 min later, new day!)
    ],
    nowMs
  );
  assert.equal(midnightWrap[0].showDividerAbove, true);
  assert.equal(midnightWrap[1].showDividerAbove, true);
  assert.ok(midnightWrap[0].dividerLabel.startsWith('গতকাল'));
  assert.ok(midnightWrap[1].dividerLabel.startsWith('আজ'));

  // 4. Static UI contract checks
  const rowSrc = read('src/components/admin/chatbot/InboxSortAndRowPrimitives.tsx');
  assert.ok(!rowSrc.includes('chat-conv-handler-dot-'), 'AI/human dots must be removed from inbox rows');
  assert.ok(rowSrc.includes('chat-conv-unread-badge-'), 'Unread count badge must remain');
  assert.ok(rowSrc.includes('active={presence.isActive}'), 'Avatar must receive honest active state');
  assert.ok(rowSrc.includes('unread={false}'), 'Read rows must stay dot-free');

  const avatarSrc = read('src/components/chat/CustomerAvatar.tsx');
  assert.ok(avatarSrc.includes('data-testid="avatar-active-dot"'), 'CustomerAvatar must support active green dot');

  const panelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  assert.ok(panelSrc.includes('chat-channel-active-'), 'Channel filter icons must show green dot when active');
  assert.ok(panelSrc.includes('msg-time-divider-'), 'Centered time divider must render above each group');
  assert.ok(panelSrc.includes('msg-exact-time-'), 'Hover/tap exact time element must exist');
  assert.ok(panelSrc.includes('computeMessageTimeGroups('), 'Thread must use Messenger-style time grouping');

  console.log('✅ ALL PROMPT 141 INVARIANTS PASSED!');
  process.exit(0);
}

run();
