import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileText,
  History,
  Loader2,
  Mail,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import type {
  NewsletterSubscriber,
  StaffUser,
  SubscriberCampaignRecord,
  SubscriberEmailTemplate,
} from '../../../types';
import { auth, db, waitForFirebaseAuthUser } from '../../../lib/firebase';
import { getActiveGmailSettings } from '../../../lib/emailService';
import {
  applyNameToken,
  buildDuplicateSubscriberEmailSet,
  formatCustDateTime,
  formatCustNum,
} from './customersUtils';

const DRAFT_STORAGE_KEY = 'kenax_subscriber_campaign_draft_v1';
const LOCAL_TEMPLATES_KEY = 'kenax_subscriber_custom_templates_v1';
const LOCAL_CAMPAIGNS_KEY = 'kenax_subscriber_campaign_history_v1';

interface ReadyTemplate {
  id: string;
  label: string;
  subject: string;
  body: string;
}

const READY_TEMPLATES_BN: ReadyTemplate[] = [
  {
    id: 'eid_offer',
    label: 'ঈদ অফার',
    subject: 'ঈদ স্পেশাল অফার: KenaX BD-তে আকর্ষণীয় মূল্যছাড়!',
    body: `প্রিয় {নাম},

ঈদের আনন্দ আরও বাড়িয়ে দিতে KenaX BD নিয়ে এসেছে বিশেষ ছাড়। আমাদের সেরা গ্যাজেট ও প্রিমিয়াম পণ্যে পাচ্ছেন আকর্ষণীয় অফার এবং সারাদেশে দ্রুত হোম ডেলিভারি।

অর্ডার করতে ভিজিট করুন: https://kenaxbd.com

শুভেচ্ছান্তে,
KenaX BD`,
  },
  {
    id: 'new_collection',
    label: 'নতুন কালেকশন',
    subject: 'নতুন কালেকশন এসেছে — এখনই দেখে নিন!',
    body: `প্রিয় {নাম},

আমাদের স্টোরে যুক্ত হয়েছে একদম নতুন কালেকশন। সীমিত স্টক থাকতেই আপনার পছন্দের পণ্যটি সংগ্রহ করুন।

বিস্তারিত দেখতে ভিজিট করুন: https://kenaxbd.com

ধন্যবাদ,
KenaX BD`,
  },
  {
    id: 'special_discount',
    label: 'বিশেষ ডিসকাউন্ট',
    subject: 'শুধু আপনার জন্য বিশেষ ডিসকাউন্ট!',
    body: `প্রিয় {নাম},

আপনার জন্য থাকছে বিশেষ মূল্যে কেনাকাটার সুযোগ। চেকআউটের সময় প্রোমো কোড ব্যবহার করে অতিরিক্ত ছাড় উপভোগ করুন।

শপিং করতে ভিজিট করুন: https://kenaxbd.com

ভালো থাকবেন,
KenaX BD`,
  },
  {
    id: 'thank_you',
    label: 'ধন্যবাদ বার্তা',
    subject: 'KenaX BD-এর সাথে থাকার জন্য আন্তরিক ধন্যবাদ!',
    body: `প্রিয় {নাম},

আমাদের নিউজলেটার ও পরিবারের অংশ হওয়ার জন্য আপনাকে আন্তরিক ধন্যবাদ। নিয়মিত নতুন পণ্য ও এক্সক্লুসিভ অফারের খবর সবার আগে আপনার কাছে পৌঁছে যাবে।

যেকোনো প্রয়োজনে আমাদের সাথে যোগাযোগ করুন: https://kenaxbd.com

শুভকামনায়,
KenaX BD`,
  },
];

const SOFT_AVATAR_TONES = [
  'bg-teal-100 text-[#0F766E]',
  'bg-amber-100 text-[#B45309]',
  'bg-slate-200 text-slate-800',
  'bg-emerald-100 text-[#15803D]',
  'bg-sky-100 text-sky-800',
];

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return SOFT_AVATAR_TONES[Math.abs(hash) % SOFT_AVATAR_TONES.length];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildCampaignEmailHtml(subject: string, personalizedBody: string): string {
  const safeSubject = escapeHtml(subject);
  const safeBody = escapeHtml(personalizedBody).replace(/\n/g, '<br/>');
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; color: #1e293b;">
      <div style="padding-bottom: 16px; border-bottom: 2px solid #0F766E; text-align: center;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #0F766E;">KenaX BD</h1>
      </div>
      <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin: 18px 0 12px;">${safeSubject}</h2>
      <div style="font-size: 14px; line-height: 1.75; color: #334155;">
        ${safeBody}
      </div>
      <div style="margin-top: 24px; text-align: center;">
        <a href="https://kenaxbd.com" style="display: inline-block; background: #0F766E; color: #ffffff; padding: 11px 24px; border-radius: 999px; text-decoration: none; font-weight: 700; font-size: 13px;">
          ভিজিট করুন — kenaxbd.com
        </a>
      </div>
      <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #64748b;">
        KenaX BD • Dhaka, Bangladesh
      </div>
    </div>
  `;
}

interface SubscriberSectionProps {
  subscribers: NewsletterSubscriber[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onDeleteSubscriber: (subId: string) => Promise<void>;
  isBn: boolean;
  currentStaff: StaffUser | null;
  storeEmail?: string;
}

export const SubscriberSection: React.FC<SubscriberSectionProps> = ({
  subscribers,
  searchQuery,
  onSearchChange,
  onDeleteSubscriber,
  isBn,
  currentStaff,
  storeEmail,
}) => {
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] =
    useState<NewsletterSubscriber | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);

  // Composer State (S2 + S3)
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerTarget, setComposerTarget] = useState<NewsletterSubscriber | 'ALL'>('ALL');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Custom Saved Templates & Campaign History
  const [customTemplates, setCustomTemplates] = useState<SubscriberEmailTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<SubscriberCampaignRecord[]>([]);
  const [showSaveTemplateInput, setShowSaveTemplateInput] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  // Send Confirmation & Dispatch Status
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [isDispatching, setIsDispatching] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const [ownerEmailResolved, setOwnerEmailResolved] = useState<string>(storeEmail || '');

  // Load owner store email, custom templates & campaign history cleanly
  useEffect(() => {
    getActiveGmailSettings()
      .then((gs) => {
        const resolved = storeEmail || gs.superAdminEmail || gs.senderEmail || currentStaff?.email || '';
        if (resolved) setOwnerEmailResolved(resolved);
      })
      .catch(() => {});
  }, [storeEmail, currentStaff?.email]);

  useEffect(() => {
    // Load local cache first
    try {
      const cachedT = localStorage.getItem(LOCAL_TEMPLATES_KEY);
      if (cachedT) setCustomTemplates(JSON.parse(cachedT));
    } catch {}
    try {
      const cachedC = localStorage.getItem(LOCAL_CAMPAIGNS_KEY);
      if (cachedC) setCampaigns(JSON.parse(cachedC));
    } catch {}

    // Load Firestore persistence
    let cancelled = false;
    waitForFirebaseAuthUser()
      .then(async (user) => {
        if (!user || cancelled) return;
        try {
          const tSnap = await getDocs(
            query(collection(db, 'newsletterTemplates'), orderBy('createdAt', 'desc'))
          );
          if (!cancelled) {
            const tList = tSnap.docs.map(
              (d) => ({ ...d.data(), id: d.id } as SubscriberEmailTemplate)
            );
            setCustomTemplates(tList);
            try {
              localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify(tList));
            } catch {}
          }
        } catch {}

        try {
          const cSnap = await getDocs(
            query(collection(db, 'newsletterCampaigns'), orderBy('createdAt', 'desc'))
          );
          if (!cancelled) {
            const cList = cSnap.docs.map(
              (d) => ({ ...d.data(), id: d.id } as SubscriberCampaignRecord)
            );
            setCampaigns(cList);
            try {
              localStorage.setItem(LOCAL_CAMPAIGNS_KEY, JSON.stringify(cList));
            } catch {}
          }
        } catch {}
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-restore draft on mount & auto-save while typing (S2)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.subject === 'string') setSubject(parsed.subject);
        if (typeof parsed.body === 'string') setBody(parsed.body);
      } else {
        setSubject(READY_TEMPLATES_BN[0].subject);
        setBody(READY_TEMPLATES_BN[0].body);
      }
    } catch {
      setSubject(READY_TEMPLATES_BN[0].subject);
      setBody(READY_TEMPLATES_BN[0].body);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ subject, body, updatedAt: new Date().toISOString() })
      );
      setDraftSavedAt(new Date().toISOString());
    } catch {}
  }, [subject, body]);

  // Deduplication & Unsubscribe calculations (S1 + S4)
  const duplicateEmailSet = useMemo(
    () => buildDuplicateSubscriberEmailSet(subscribers),
    [subscribers]
  );

  const unsubscribedCount = useMemo(
    () => subscribers.filter((s) => s.status === 'unsubscribed').length,
    [subscribers]
  );

  const eligibleRecipients = useMemo(() => {
    if (composerTarget === 'ALL') {
      return subscribers.filter(
        (s) => s.status !== 'unsubscribed' && Boolean(String(s.email || '').trim())
      );
    }
    if (composerTarget && composerTarget.status !== 'unsubscribed') {
      return [composerTarget];
    }
    return [];
  }, [composerTarget, subscribers]);

  const filteredSubscribers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return subscribers;
    return subscribers.filter((s) => {
      return (
        String(s.email || '').toLowerCase().includes(q) ||
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.source || '').toLowerCase().includes(q) ||
        String(s.subscribedAt || '').toLowerCase().includes(q)
      );
    });
  }, [subscribers, searchQuery]);

  // Sample subscriber for live preview (S2)
  const previewSubscriber = useMemo(() => {
    if (composerTarget !== 'ALL') return composerTarget;
    return eligibleRecipients.find((s) => Boolean(s.name?.trim())) || eligibleRecipients[0] || null;
  }, [composerTarget, eligibleRecipients]);

  const samplePreviewName = previewSubscriber?.name?.trim() || (isBn ? 'তানভীর আহমেদ' : 'Tanvir Ahmed');
  const renderedPreviewSubject = useMemo(
    () => applyNameToken(subject, samplePreviewName),
    [subject, samplePreviewName]
  );
  const renderedPreviewBody = useMemo(
    () => applyNameToken(body, samplePreviewName),
    [body, samplePreviewName]
  );
  const renderedNoNameBody = useMemo(() => applyNameToken(body, ''), [body]);

  const handleOpenComposer = (target: NewsletterSubscriber | 'ALL') => {
    setComposerTarget(target);
    setSendFeedback(null);
    setConfirmSendOpen(false);
    setComposerOpen(true);
  };

  const handleInsertNameToken = () => {
    const token = '{নাম}';
    const el = bodyTextareaRef.current;
    if (!el) {
      setBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${token}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSaveCustomTemplate = async () => {
    const cleanName = newTemplateName.trim();
    if (!cleanName || !subject.trim() || !body.trim()) return;
    setIsSavingTemplate(true);
    const item: SubscriberEmailTemplate = {
      id: `tmpl_${Date.now()}`,
      name: cleanName,
      subject: subject.trim(),
      body: body.trim(),
      createdAt: new Date().toISOString(),
      createdBy: currentStaff?.name || 'Admin',
    };
    const next = [item, ...customTemplates];
    setCustomTemplates(next);
    try {
      localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify(next));
    } catch {}
    if (auth.currentUser) {
      try {
        await setDoc(doc(db, 'newsletterTemplates', item.id), item);
      } catch (err) {
        console.warn('[SubscriberSection] save custom template warning:', err);
      }
    }
    setNewTemplateName('');
    setShowSaveTemplateInput(false);
    setIsSavingTemplate(false);
  };

  const handleDeleteCustomTemplate = async (templateId: string) => {
    const next = customTemplates.filter((t) => t.id !== templateId);
    setCustomTemplates(next);
    try {
      localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify(next));
    } catch {}
    if (auth.currentUser) {
      try {
        await deleteDoc(doc(db, 'newsletterTemplates', templateId));
      } catch {}
    }
  };

  const persistCampaignRecord = async (record: SubscriberCampaignRecord) => {
    const next = [record, ...campaigns].slice(0, 50);
    setCampaigns(next);
    try {
      localStorage.setItem(LOCAL_CAMPAIGNS_KEY, JSON.stringify(next));
    } catch {}
    if (auth.currentUser) {
      try {
        await setDoc(doc(db, 'newsletterCampaigns', record.id), record);
      } catch (err) {
        console.warn('[SubscriberSection] campaign history save warning:', err);
      }
    }
  };

  const sendSingleThroughExistingRoute = async (params: {
    to: string;
    recipientSubject: string;
    recipientBody: string;
    settings: Awaited<ReturnType<typeof getActiveGmailSettings>>;
  }): Promise<{
    outcome: 'delivered' | 'simulated' | 'failed';
    detail?: string;
  }> => {
    try {
      const response = await fetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: params.to,
          superAdminEmail:
            params.settings.superAdminEmail || ownerEmailResolved || undefined,
          subject: params.recipientSubject,
          text: params.recipientBody,
          html: buildCampaignEmailHtml(
            params.recipientSubject,
            params.recipientBody
          ),
          type: 'campaign_offer',
          senderName: params.settings.senderName || 'KenaX BD Official',
          senderEmail: params.settings.senderEmail,
          smtpHost: params.settings.smtpHost,
          smtpPort: params.settings.smtpPort,
          smtpUser: params.settings.smtpUser,
          smtpPass: params.settings.smtpPass,
        }),
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success === false) {
        return {
          outcome: 'failed',
          detail:
            result.error ||
            result.message ||
            `HTTP ${response.status}`,
        };
      }

      if (result.status === 'Delivered') {
        return { outcome: 'delivered' };
      }

      return {
        outcome: 'simulated',
        detail:
          result.smtpError ||
          result.note ||
          (isBn
            ? 'SMTP / Gmail App Password কনফিগার না থাকায় সিস্টেম শুধু সিমুলেট করেছে, বাস্তব ইমেইল পাঠানো যায়নি।'
            : 'Email provider simulated delivery because live SMTP credentials are not configured.'),
      };
    } catch (err: any) {
      return {
        outcome: 'failed',
        detail: err?.message || 'Network error calling /api/email/send',
      };
    }
  };

  // S3: Send Test to Owner's Store Email ONLY
  const handleSendTestToOwner = async () => {
    const targetEmail = (ownerEmailResolved || '').trim();
    if (!targetEmail) {
      setSendFeedback({
        tone: 'error',
        message: isBn
          ? 'স্টোর প্রোফাইলে মালিকের কোনো ইমেইল পাওয়া যায়নি।'
          : 'No owner store email configured to send test.',
      });
      return;
    }
    if (!subject.trim() || !body.trim()) {
      setSendFeedback({
        tone: 'error',
        message: isBn
          ? 'ইমেইলের বিষয় ও বার্তা পূরণ করুন।'
          : 'Please enter subject and message.',
      });
      return;
    }

    setIsSendingTest(true);
    setSendFeedback(null);

    try {
      const settings = await getActiveGmailSettings();
      const testSubj = `[TEST] ${applyNameToken(subject, currentStaff?.name || (isBn ? 'অ্যাডমিন' : 'Admin'))}`;
      const testBody = applyNameToken(body, currentStaff?.name || (isBn ? 'অ্যাডমিন' : 'Admin'));
      const res = await sendSingleThroughExistingRoute({
        to: targetEmail,
        recipientSubject: testSubj,
        recipientBody: testBody,
        settings,
      });

      if (res.outcome === 'delivered') {
        setSendFeedback({
          tone: 'success',
          message: isBn
            ? `টেস্ট ইমেইল বাস্তবে পাঠানো হয়েছে (${targetEmail})।`
            : `Test email delivered to ${targetEmail}.`,
        });
      } else if (res.outcome === 'simulated') {
        setSendFeedback({
          tone: 'warning',
          message: isBn
            ? `বাস্তব ইমেইল পাঠানো যায়নি (OWNER ACTION REQUIRED): ${res.detail}`
            : `Live send blocked (OWNER ACTION REQUIRED): ${res.detail}`,
        });
      } else {
        setSendFeedback({
          tone: 'error',
          message: isBn
            ? `টেস্ট ইমেইল পাঠানো ব্যর্থ হয়েছে: ${res.detail}`
            : `Test send failed: ${res.detail}`,
        });
      }
    } finally {
      setIsSendingTest(false);
    }
  };

  // S3: 1-Click Send to Eligible Subscribers behind Confirmation (honest real response)
  const handleConfirmedCampaignSend = async () => {
    setConfirmSendOpen(false);
    if (eligibleRecipients.length === 0) {
      setSendFeedback({
        tone: 'error',
        message: isBn
          ? 'পাঠানোর মতো কোনো সক্রিয় সাবস্ক্রাইবার নেই।'
          : 'No eligible active subscribers.',
      });
      return;
    }

    setIsDispatching(true);
    setSendFeedback(null);

    try {
      const settings = await getActiveGmailSettings();
      let deliveredCount = 0;
      let simulatedCount = 0;
      let failedCount = 0;
      let firstBlockerNote = '';

      for (const recipient of eligibleRecipients) {
        const personalizedSubj = applyNameToken(subject.trim(), recipient.name);
        const personalizedBody = applyNameToken(body.trim(), recipient.name);

        const res = await sendSingleThroughExistingRoute({
          to: recipient.email,
          recipientSubject: personalizedSubj,
          recipientBody: personalizedBody,
          settings,
        });

        if (res.outcome === 'delivered') {
          deliveredCount += 1;
        } else if (res.outcome === 'simulated') {
          simulatedCount += 1;
          if (!firstBlockerNote && res.detail) firstBlockerNote = res.detail;
        } else {
          failedCount += 1;
          if (!firstBlockerNote && res.detail) firstBlockerNote = res.detail;
        }
      }

      const finalStatus: SubscriberCampaignRecord['status'] =
        deliveredCount === eligibleRecipients.length
          ? 'delivered'
          : deliveredCount > 0
          ? 'partial'
          : simulatedCount > 0
          ? 'blocked_simulated'
          : 'failed';

      const record: SubscriberCampaignRecord = {
        id: `cmp_${Date.now()}`,
        subject: subject.trim(),
        bodyPreview: body.trim().slice(0, 140),
        recipientCount: eligibleRecipients.length,
        excludedUnsubscribed: composerTarget === 'ALL' ? unsubscribedCount : 0,
        deliveredCount,
        simulatedCount,
        failedCount,
        status: finalStatus,
        blockerNote: firstBlockerNote || undefined,
        mode: composerTarget === 'ALL' ? 'all' : 'single',
        createdAt: new Date().toISOString(),
        sentBy: currentStaff?.name || 'Admin',
      };

      await persistCampaignRecord(record);

      if (finalStatus === 'delivered') {
        setSendFeedback({
          tone: 'success',
          message: isBn
            ? `সফলভাবে ${formatCustNum(deliveredCount, true)} জন সাবস্ক্রাইবারকে ইমেইল পাঠানো হয়েছে।`
            : `Delivered to ${deliveredCount} subscribers.`,
        });
      } else if (finalStatus === 'partial') {
        setSendFeedback({
          tone: 'warning',
          message: isBn
            ? `${formatCustNum(deliveredCount, true)}টি পাঠানো হয়েছে, ${formatCustNum(simulatedCount + failedCount, true)}টি ব্যর্থ/সিমুলেটেড। ${firstBlockerNote}`
            : `Delivered ${deliveredCount}, failed/simulated ${simulatedCount + failedCount}. ${firstBlockerNote}`,
        });
      } else if (finalStatus === 'blocked_simulated') {
        setSendFeedback({
          tone: 'warning',
          message: isBn
            ? `বাস্তব ইমেইল পাঠানো যায়নি (OWNER ACTION REQUIRED): ${firstBlockerNote}`
            : `Live send blocked (OWNER ACTION REQUIRED): ${firstBlockerNote}`,
        });
      } else {
        setSendFeedback({
          tone: 'error',
          message: isBn
            ? `ইমেইল পাঠানো ব্যর্থ হয়েছে: ${firstBlockerNote}`
            : `Send failed: ${firstBlockerNote}`,
        });
      }
    } finally {
      setIsDispatching(false);
    }
  };

  const handleCopySingle = (email: string) => {
    navigator.clipboard.writeText(email);
    setCopiedEmail(email);
    setTimeout(() => setCopiedEmail(null), 1800);
  };

  const handleCopyAll = () => {
    const activeEmails = filteredSubscribers
      .filter((s) => s.status !== 'unsubscribed')
      .map((s) => s.email)
      .filter(Boolean);
    if (activeEmails.length === 0) return;
    navigator.clipboard.writeText(activeEmails.join(', '));
    setCopiedEmail('ALL');
    setTimeout(() => setCopiedEmail(null), 2000);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    setIsDeletingId(confirmDeleteTarget.id);
    try {
      await onDeleteSubscriber(confirmDeleteTarget.id);
      setConfirmDeleteTarget(null);
    } finally {
      setIsDeletingId(null);
    }
  };

  const activeSubscribersCount = subscribers.filter(
    (s) => s.status !== 'unsubscribed'
  ).length;

  return (
    <div className="space-y-4">
      {/* Section Header + Search + Primary Campaign Action (S1 + S7) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {isBn ? 'ইমেইল সাবস্ক্রাইবার' : 'Email Subscribers'}{' '}
              <span className="text-[#0F766E] tabular-nums">
                ({formatCustNum(filteredSubscribers.length, isBn)})
              </span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpenComposer('ALL')}
              className="px-4 py-2 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isBn
                  ? `ক্যাম্পেইন লিখুন (${formatCustNum(activeSubscribersCount, true)})`
                  : `Compose Campaign (${activeSubscribersCount})`}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopyAll}
              disabled={activeSubscribersCount === 0}
              className="px-3.5 py-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
            >
              {copiedEmail === 'ALL' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  <span className="text-[#15803D]">
                    {isBn ? 'কপি হয়েছে' : 'Copied'}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isBn ? 'সক্রিয় ইমেইল কপি' : 'Copy Active Emails'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                isBn
                  ? 'সাবস্ক্রাইবার নাম, ইমেইল বা উৎস দিয়ে খুঁজুন'
                  : 'Search subscriber name, email or source'
              }
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          {unsubscribedCount > 0 && (
            <span className="text-xs font-semibold text-[#B45309] bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl shrink-0">
              {isBn
                ? `আনসাবস্ক্রাইব করেছেন: ${formatCustNum(unsubscribedCount, true)} জন — পাঠানো হবে না`
                : `Unsubscribed: ${unsubscribedCount} (excluded)`}
            </span>
          )}
        </div>
      </div>

      {/* Subscribers List Card (Desktop Table + Mobile Cards) */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {/* Desktop */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                <th className="py-3 px-4">#</th>
                <th className="py-3 px-4">{isBn ? 'সাবস্ক্রাইবার' : 'Subscriber'}</th>
                <th className="py-3 px-4">{isBn ? 'সাবস্ক্রাইব তারিখ' : 'Subscribed Date'}</th>
                <th className="py-3 px-4">{isBn ? 'উৎস' : 'Source'}</th>
                <th className="py-3 px-4 text-center">{isBn ? 'অবস্থা' : 'Status'}</th>
                <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubscribers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Mail className="w-9 h-9 mx-auto mb-2 opacity-30 text-[#0F766E]" />
                    <p className="font-bold text-slate-700">
                      {isBn ? 'কোনো সাবস্ক্রাইবার পাওয়া যায়নি' : 'No subscribers found'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredSubscribers.map((sub, idx) => {
                  const normEmail = String(sub.email || '').trim().toLowerCase();
                  const isDupe = duplicateEmailSet.has(normEmail);
                  const isUnsub = sub.status === 'unsubscribed';
                  const displaySource = sub.name?.trim() || sub.email;
                  const initial = displaySource.charAt(0).toUpperCase() || 'S';

                  return (
                    <tr key={sub.id || idx} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-4 font-mono text-slate-400 text-[11px]">
                        {formatCustNum(idx + 1, isBn)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-full font-bold flex items-center justify-center text-xs shrink-0 ${getAvatarTone(
                              normEmail
                            )}`}
                          >
                            {initial}
                          </div>
                          <div className="min-w-0">
                            {sub.name?.trim() && (
                              <p className="font-bold text-slate-900 truncate">
                                {sub.name.trim()}
                              </p>
                            )}
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-xs text-slate-800 font-semibold">
                                {sub.email}
                              </span>
                              {isDupe && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-[#B45309] border border-amber-200 text-[10px] font-bold">
                                  {isBn ? 'ডুপ্লিকেট' : 'Duplicate'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                        {formatCustDateTime(sub.subscribedAt, isBn)}
                      </td>
                      <td className="py-3 px-4">
                        {sub.source ? (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-semibold">
                            {sub.source}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                            isUnsub
                              ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                              : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                          }`}
                        >
                          {isUnsub
                            ? isBn
                              ? 'আনসাবস্ক্রাইবড'
                              : 'Unsubscribed'
                            : isBn
                            ? 'সক্রিয়'
                            : 'Active'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isUnsub}
                            onClick={() => handleOpenComposer(sub)}
                            className="px-2.5 py-1.5 rounded-full bg-teal-50 hover:bg-teal-100 text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Send className="w-3 h-3" />
                            <span>{isBn ? 'অফার পাঠান' : 'Send Offer'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopySingle(sub.email)}
                            aria-label={isBn ? 'ইমেইল কপি' : 'Copy email'}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                          >
                            {copiedEmail === sub.email ? (
                              <Check className="w-3.5 h-3.5 text-[#15803D]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTarget(sub)}
                            aria-label={isBn ? 'মুছে ফেলুন' : 'Delete'}
                            className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards (360px safe, zero horizontal overflow) */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredSubscribers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              <Mail className="w-8 h-8 mx-auto mb-2 opacity-30 text-[#0F766E]" />
              <p className="font-bold text-slate-700">
                {isBn ? 'কোনো সাবস্ক্রাইবার পাওয়া যায়নি' : 'No subscribers found'}
              </p>
            </div>
          ) : (
            filteredSubscribers.map((sub, idx) => {
              const normEmail = String(sub.email || '').trim().toLowerCase();
              const isDupe = duplicateEmailSet.has(normEmail);
              const isUnsub = sub.status === 'unsubscribed';
              const initial =
                (sub.name?.trim() || sub.email).charAt(0).toUpperCase() || 'S';

              return (
                <div key={sub.id || idx} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full font-bold flex items-center justify-center text-xs shrink-0 ${getAvatarTone(
                          normEmail
                        )}`}
                      >
                        {initial}
                      </div>
                      <div className="min-w-0">
                        {sub.name?.trim() && (
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {sub.name.trim()}
                          </p>
                        )}
                        <p className="font-mono text-xs text-slate-800 font-semibold break-all">
                          {sub.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isUnsub
                            ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                            : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                        }`}
                      >
                        {isUnsub
                          ? isBn
                            ? 'আনসাবস্ক্রাইবড'
                            : 'Unsubscribed'
                          : isBn
                          ? 'সক্রিয়'
                          : 'Active'}
                      </span>
                      {isDupe && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-[#B45309] border border-amber-200 text-[9.5px] font-bold">
                          {isBn ? 'ডুপ্লিকেট' : 'Duplicate'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">
                      {formatCustDateTime(sub.subscribedAt, isBn)}
                    </span>
                    {sub.source && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px] shrink-0">
                        {sub.source}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={isUnsub}
                      onClick={() => handleOpenComposer(sub)}
                      className="flex-1 py-1.5 px-3 rounded-full bg-teal-50 text-[#0F766E] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isBn ? 'অফার পাঠান' : 'Send Offer'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopySingle(sub.email)}
                      className="p-2 rounded-lg bg-slate-50 text-slate-600 cursor-pointer"
                    >
                      {copiedEmail === sub.email ? (
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTarget(sub)}
                      className="p-2 rounded-lg bg-red-50 text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Campaign History List (S3) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
            <History className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            {isBn ? 'ক্যাম্পেইন ইতিহাস' : 'Campaign History'}
          </h3>
        </div>

        {campaigns.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">
            {isBn
              ? 'এখনো কোনো ইমেইল ক্যাম্পেইন চালানো হয়নি'
              : 'No campaigns recorded yet'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {campaigns.slice(0, 12).map((cmp) => (
              <div
                key={cmp.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold text-slate-900 truncate">{cmp.subject}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {formatCustDateTime(cmp.createdAt, isBn)} •{' '}
                    {isBn
                      ? `প্রাপক ${formatCustNum(cmp.recipientCount, true)} জন`
                      : `${cmp.recipientCount} recipients`}
                    {cmp.excludedUnsubscribed > 0
                      ? isBn
                        ? ` (${formatCustNum(cmp.excludedUnsubscribed, true)} জন আনসাবস্ক্রাইবড বাদ)`
                        : ` (${cmp.excludedUnsubscribed} unsubscribed excluded)`
                      : ''}
                  </p>
                  {cmp.blockerNote && (
                    <p className="text-[11px] text-[#B45309] break-words">
                      {cmp.blockerNote}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold ${
                      cmp.status === 'delivered'
                        ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                        : cmp.status === 'partial'
                        ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                        : cmp.status === 'blocked_simulated'
                        ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                        : 'bg-red-50 text-[#B91C1C] border border-red-200'
                    }`}
                  >
                    {cmp.status === 'delivered'
                      ? isBn
                        ? `পাঠানো হয়েছে (${formatCustNum(cmp.deliveredCount, true)})`
                        : `Delivered (${cmp.deliveredCount})`
                      : cmp.status === 'partial'
                      ? isBn
                        ? `আংশিক (${formatCustNum(cmp.deliveredCount, true)}/${formatCustNum(cmp.recipientCount, true)})`
                        : `Partial (${cmp.deliveredCount}/${cmp.recipientCount})`
                      : cmp.status === 'blocked_simulated'
                      ? isBn
                        ? 'সিমুলেটেড (SMTP কনফিগার নেই)'
                        : 'Simulated (Not Sent Live)'
                      : isBn
                      ? `ব্যর্থ (${formatCustNum(cmp.failedCount, true)})`
                      : `Failed (${cmp.failedCount})`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Subscriber Inline Confirmation Dialog */}
      {confirmDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-red-50 text-[#B91C1C] flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                {isBn ? 'সাবস্ক্রাইবার মুছে ফেলবেন?' : 'Delete Subscriber?'}
              </h3>
            </div>
            <p className="text-xs text-slate-700 font-mono break-all">
              {confirmDeleteTarget.email}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isDeletingId === confirmDeleteTarget.id}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* S2 + S3: Smart Campaign Composer (Modal on desktop, full-screen sheet on mobile) */}
      {composerOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center sm:p-4">
          <div className="bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-5xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            {/* Composer Header */}
            <div className="bg-[#0F766E] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-[#F2A007]" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  {composerTarget === 'ALL'
                    ? isBn
                      ? 'সাবস্ক্রাইবার ইমেইল ক্যাম্পেইন'
                      : 'Subscriber Email Campaign'
                    : isBn
                    ? `অফার ইমেইল: ${composerTarget.email}`
                    : `Send Offer: ${composerTarget.email}`}
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {draftSavedAt && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-medium text-teal-50">
                    <Check className="w-3 h-3" />
                    {isBn ? 'খসড়া স্বয়ংক্রিয় সংরক্ষিত' : 'Draft Saved'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                  className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Composer Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FFF9EC]/60">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Column: Templates, Subject, Editor */}
                <div className="lg:col-span-7 space-y-4">
                  {/* Feedback Banners */}
                  {sendFeedback && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                        sendFeedback.tone === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                          : sendFeedback.tone === 'warning'
                          ? 'bg-amber-50 border-amber-200 text-[#B45309]'
                          : 'bg-red-50 border-red-200 text-[#B91C1C]'
                      }`}
                    >
                      {sendFeedback.tone === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span className="leading-relaxed">{sendFeedback.message}</span>
                    </div>
                  )}

                  {/* Ready + Custom Templates Picker */}
                  <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                        {isBn ? 'রেডি টেমপ্লেট' : 'Ready Templates'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSaveTemplateInput((v) => !v)}
                        className="text-[11px] font-bold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        <span>{isBn ? 'কাস্টম সেভ করুন' : 'Save Current'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {READY_TEMPLATES_BN.map((rt) => (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => {
                            setSubject(rt.subject);
                            setBody(rt.body);
                          }}
                          className="px-3 py-1.5 rounded-full bg-teal-50 hover:bg-[#0F766E] hover:text-white text-[#0F766E] border border-teal-200 text-xs font-bold transition-colors cursor-pointer"
                        >
                          {rt.label}
                        </button>
                      ))}
                    </div>

                    {showSaveTemplateInput && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={newTemplateName}
                          onChange={(e) => setNewTemplateName(e.target.value)}
                          placeholder={isBn ? 'টেমপ্লেটের নাম লিখুন...' : 'Template name...'}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                        />
                        <button
                          type="button"
                          disabled={isSavingTemplate || !newTemplateName.trim()}
                          onClick={handleSaveCustomTemplate}
                          className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                        >
                          {isBn ? 'সেভ' : 'Save'}
                        </button>
                      </div>
                    )}

                    {customTemplates.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1.5">
                        <span className="text-[11px] font-bold text-slate-600 block">
                          {isBn ? 'সংরক্ষিত কাস্টম টেমপ্লেট' : 'Saved Custom Templates'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {customTemplates.map((ct) => (
                            <div
                              key={ct.id}
                              className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSubject(ct.subject);
                                  setBody(ct.body);
                                }}
                                className="px-3 py-1 text-xs font-bold text-[#9A6300] hover:bg-amber-100 cursor-pointer"
                              >
                                {ct.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomTemplate(ct.id)}
                                aria-label={isBn ? 'টেমপ্লেট মুছুন' : 'Delete template'}
                                className="px-2 py-1 text-[#B91C1C] hover:bg-red-100 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Subject Field */}
                  <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        {isBn ? 'ইমেইলের বিষয়' : 'Subject'}
                      </label>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder={isBn ? 'বিষয় লিখুন...' : 'Enter email subject...'}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-bold text-slate-800">
                          {isBn ? 'বার্তা লিখুন' : 'Message Editor'}
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleInsertNameToken}
                            className="px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 text-[#9A6300] border border-[#F2A007]/40 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>{isBn ? '{নাম} যোগ করুন' : 'Insert {নাম}'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSubject('');
                              setBody('');
                            }}
                            className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{isBn ? 'খসড়া মুছুন' : 'Clear'}</span>
                          </button>
                        </div>
                      </div>

                      <textarea
                        ref={bodyTextareaRef}
                        rows={9}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder={
                          isBn
                            ? 'বার্তা লিখুন... প্রতিটি প্রাপকের নামের জন্য {নাম} ব্যবহার করতে পারেন।'
                            : 'Write your message... Use {নাম} for recipient personalization.'
                        }
                        className="w-full p-3.5 rounded-xl border border-slate-300 text-xs text-slate-900 leading-relaxed focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                  </div>
                </div>

                {/* Right Column: Live Preview + Recipient Summary */}
                <div className="lg:col-span-5 space-y-4">
                  {/* Recipient & Unsubscribe Exclusion Box (S2 + S4) */}
                  <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">
                        {isBn
                          ? `মোট ${formatCustNum(eligibleRecipients.length, true)} জন সাবস্ক্রাইবারকে যাবে`
                          : `Will send to ${eligibleRecipients.length} subscribers`}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] font-bold text-[11px] tabular-nums">
                        {formatCustNum(eligibleRecipients.length, isBn)}
                      </span>
                    </div>

                    {composerTarget === 'ALL' && (
                      <p className="text-[11px] font-semibold text-[#B45309] bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        {isBn
                          ? `আনসাবস্ক্রাইব করেছেন: ${formatCustNum(unsubscribedCount, true)} জন — তাদের পাঠানো হবে না`
                          : `Unsubscribed: ${unsubscribedCount} — excluded automatically`}
                      </p>
                    )}
                  </div>

                  {/* Live Preview Panel (S2) */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-[#0F766E]" />
                        {isBn ? 'লাইভ প্রিভিউ' : 'Live Preview'}
                      </span>
                      <span className="text-[10.5px] font-semibold text-slate-500 truncate max-w-[170px]">
                        {samplePreviewName}
                      </span>
                    </div>

                    <div className="p-4 space-y-3 text-xs">
                      <div className="border-b border-slate-100 pb-2">
                        <span className="text-[10.5px] font-semibold text-slate-400 block">
                          {isBn ? 'বিষয়:' : 'Subject:'}
                        </span>
                        <p className="font-bold text-slate-900 mt-0.5">
                          {renderedPreviewSubject || (isBn ? '(বিষয় খালি)' : '(No subject)')}
                        </p>
                      </div>

                      <div className="whitespace-pre-wrap text-slate-700 leading-relaxed min-h-[140px]">
                        {renderedPreviewBody || (isBn ? '(বার্তা খালি)' : '(Empty body)')}
                      </div>

                      <div className="pt-2 border-t border-slate-100 text-[10.5px] text-slate-500">
                        <span className="font-bold text-slate-700">
                          {isBn ? 'নাম না থাকলে যেভাবে যাবে:' : 'When name is missing:'}
                        </span>{' '}
                        <span className="line-clamp-2 italic">
                          {renderedNoNameBody.slice(0, 95)}
                          {renderedNoNameBody.length > 95 ? '...' : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Confirmation Strip (S3) */}
            {confirmSendOpen && (
              <div className="px-4 sm:px-6 py-3 bg-amber-50 border-t border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-[#9A6300] space-y-0.5">
                  <p className="font-bold">
                    {isBn
                      ? `নিশ্চিত করুন: "${subject.trim()}" — মোট ${formatCustNum(eligibleRecipients.length, true)} জনকে পাঠানো হবে (অপরিবর্তনীয়)`
                      : `Confirm: Send "${subject.trim()}" to ${eligibleRecipients.length} subscribers (irreversible)`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmSendOpen(false)}
                    className="px-3.5 py-1.5 rounded-full border border-amber-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    {isBn ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmedCampaignSend}
                    className="px-4 py-1.5 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isBn ? 'হ্যাঁ, এখনই পাঠান' : 'Yes, Send Now'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Composer Footer (Test Send + 1-Click Send All) */}
            <div className="px-4 sm:px-6 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isSendingTest || isDispatching}
                onClick={handleSendTestToOwner}
                className="px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSendingTest ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Mail className="w-3.5 h-3.5 text-[#0F766E]" />
                )}
                <span>
                  {isBn
                    ? `টেস্ট পাঠান${ownerEmailResolved ? ` (${ownerEmailResolved})` : ''}`
                    : `Send Test${ownerEmailResolved ? ` (${ownerEmailResolved})` : ''}`}
                </span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isDispatching}
                  onClick={() => setComposerOpen(false)}
                  className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {isBn ? 'বন্ধ করুন' : 'Close'}
                </button>

                <button
                  type="button"
                  disabled={
                    isDispatching ||
                    eligibleRecipients.length === 0 ||
                    !subject.trim() ||
                    !body.trim()
                  }
                  onClick={() => setConfirmSendOpen(true)}
                  className="px-5 py-2 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isDispatching ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{isBn ? 'পাঠানো হচ্ছে...' : 'Sending...'}</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5 hidden" />
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {composerTarget === 'ALL'
                          ? isBn
                            ? `সবাইকে পাঠান (${formatCustNum(eligibleRecipients.length, true)})`
                            : `Send to All (${eligibleRecipients.length})`
                          : isBn
                          ? 'পাঠান'
                          : 'Send'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
