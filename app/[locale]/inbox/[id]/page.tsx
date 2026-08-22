'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {useLocale, useTranslations} from 'next-intl';
import {useParams, useRouter} from 'next/navigation';
import {Link} from '@/i18n/navigation';
import {ApiError} from '@/lib/api';
import {
  getConversation,
  markConversationRead,
  sendMessage,
  type Conversation
} from '@/lib/conversations';
import {formatRelativeTime} from '@/lib/formatTime';

const POLL_INTERVAL_MS = 5_000;
const STATUS_KEYS = {
  sent: 'statusSent',
  delivered: 'statusDelivered',
  replied: 'statusReplied',
  unanswered: 'statusUnanswered'
} as const;

export default function ThreadPage() {
  const t = useTranslations('Thread');
  const tInbox = useTranslations('Inbox');
  const locale = useLocale();
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (showError = true) => {
      try {
        setConversation(await getConversation(id));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          const next = encodeURIComponent(`/inbox/${id}`);
          router.replace(`/${locale}/login?next=${next}`);
          return;
        }
        if (showError) setLoadError(t('loadError'));
      }
    },
    [id, locale, router, t]
  );

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(true), 0);
    let interval: ReturnType<typeof setInterval> | null = null;

    function startPolling() {
      if (!interval) interval = setInterval(() => void load(false), POLL_INTERVAL_MS);
    }
    function stopPolling() {
      if (interval) clearInterval(interval);
      interval = null;
    }
    function handleVisibility() {
      if (document.hidden) {
        stopPolling();
      } else {
        void load(false);
        startPolling();
      }
    }

    startPolling();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearTimeout(initialLoad);
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [load]);

  useEffect(() => {
    if (!conversation) return;
    const hasUnread = conversation.messages.some(
      (message) =>
        message.direction === 'seller_to_buyer' && message.read_at === null
    );
    if (hasUnread) void markConversationRead(id);
  }, [conversation, id]);

  const previousMessageCount = useRef(0);
  useEffect(() => {
    const count = conversation?.messages.length ?? 0;
    if (count === previousMessageCount.current) return;
    previousMessageCount.current = count;
    messagesEndRef.current?.scrollIntoView({
      behavior: count === 1 ? 'auto' : 'smooth'
    });
  }, [conversation?.messages.length]);

  const message = draft.trim();
  const messageInvalid = message.length < 10 || message.length > 2000;

  async function handleSend() {
    if (messageInvalid || sending) return;
    setSending(true);
    setSendError(null);
    setDraft('');
    try {
      await sendMessage(id, message);
      await load(false);
    } catch (error) {
      setDraft(message);
      setSendError(
        error instanceof ApiError && error.status === 429
          ? t('sendRateLimit')
          : t('sendError')
      );
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void handleSend();
    }
  }

  if (loadError) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <Link href="/inbox" className="mb-6 inline-block text-sm text-brand-navy hover:underline">
          {t('backToInbox')}
        </Link>
        <p className="rounded-lg border border-accent-danger/30 bg-accent-danger-bg p-4 text-sm text-accent-danger">
          {loadError}
        </p>
      </main>
    );
  }

  if (!conversation) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <p className="text-sm text-text-secondary">{t('loading')}</p>
      </main>
    );
  }

  return (
    <main
      className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8"
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
    >
      <header>
        <Link href="/inbox" className="mb-3 inline-block text-sm text-brand-navy hover:underline">
          {t('backToInbox')}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold leading-snug text-text-primary">
              {conversation.property_title}
            </h1>
            <p className="mt-1 text-xs text-text-tertiary">
              {tInbox(STATUS_KEYS[conversation.status])}
            </p>
          </div>
          <Link
            href={`/properties/${conversation.property_id}`}
            className="text-sm font-medium text-brand-navy hover:underline"
          >
            {t('viewListing')}
          </Link>
        </div>
      </header>

      <section className="overflow-hidden rounded-lg border border-border-subtle bg-surface-card">
        <div className="flex max-h-[55vh] min-h-72 flex-col gap-3 overflow-y-auto p-4">
          {conversation.messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-text-tertiary">
              {t('noMessages')}
            </p>
          ) : (
            conversation.messages.map((item) => {
              const isBuyer = item.direction === 'buyer_to_seller';
              return (
                <article
                  key={item.id}
                  className={`flex ${isBuyer ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-lg px-4 py-3 text-sm sm:max-w-[75%] ${
                      isBuyer
                        ? 'bg-brand-navy text-white'
                        : 'bg-surface-page text-text-primary'
                    }`}
                  >
                    <p
                      className={`mb-1 text-xs font-semibold ${
                        isBuyer ? 'text-white/75' : 'text-text-tertiary'
                      }`}
                    >
                      {isBuyer ? t('you') : t('seller')}
                    </p>
                    <p dir="auto" className="whitespace-pre-wrap break-words leading-relaxed">
                      {item.body}
                    </p>
                    <time
                      dateTime={item.created_at}
                      className={`mt-1.5 block text-[11px] ${
                        isBuyer ? 'text-white/70' : 'text-text-tertiary'
                      }`}
                    >
                      {formatRelativeTime(item.created_at, tInbox, locale)}
                    </time>
                  </div>
                </article>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>
      </section>

      <section className="rounded-lg border border-border-subtle bg-surface-card p-4">
        {sendError && <p className="mb-3 text-xs text-accent-danger">{sendError}</p>}
        <label htmlFor="enquiry-message" className="sr-only">
          {t('messagePlaceholder')}
        </label>
        <textarea
          id="enquiry-message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('messagePlaceholder')}
          rows={4}
          minLength={10}
          maxLength={2000}
          dir="auto"
          className="w-full resize-none rounded-lg border border-border-subtle bg-surface-card px-3 py-2 text-sm text-text-primary focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-text-tertiary">
            {t('messageCount', {count: draft.length})}
          </p>
          <button
            onClick={handleSend}
            disabled={messageInvalid || sending}
            className="rounded-lg bg-brand-navy px-5 py-2 text-sm font-semibold text-white hover:bg-brand-navy-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? t('sending') : t('send')}
          </button>
        </div>
      </section>
    </main>
  );
}
