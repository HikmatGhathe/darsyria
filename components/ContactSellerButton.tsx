'use client';

import {useEffect, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Link, useRouter} from '@/i18n/navigation';
import {ApiError} from '@/lib/api';
import {
  getMyConversationForProperty,
  startConversation,
  type Conversation
} from '@/lib/conversations';
import {useAuth} from './AuthProvider';

type Props = {
  propertyId: string;
  propertyTitle: string;
  ownerId: string;
};

export default function ContactSellerButton({
  propertyId,
  propertyTitle,
  ownerId
}: Props) {
  const t = useTranslations('PropertyDisplay');
  const router = useRouter();
  const {user, isLoading: authLoading, refresh} = useAuth();

  const [existingConversation, setExistingConversation] =
    useState<Conversation | null>(null);
  const [lookupDone, setLookupDone] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [nationality, setNationality] = useState('');
  const [countryOfResidence, setCountryOfResidence] = useState('');
  const [hasDualCitizenship, setHasDualCitizenship] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsLegalProfile = Boolean(
    user &&
      (!user.nationality ||
        !user.country_of_residence ||
        user.has_dual_citizenship === null)
  );

  useEffect(() => {
    let cancelled = false;

    async function lookup() {
      if (!user) {
        if (!cancelled) {
          setExistingConversation(null);
          setLookupDone(true);
        }
        return;
      }
      try {
        const conversation = await getMyConversationForProperty(propertyId);
        if (!cancelled) {
          setExistingConversation(conversation);
          setLookupDone(true);
        }
      } catch (lookupError) {
        if (!cancelled) {
          console.debug('Could not look up enquiry:', lookupError);
          setExistingConversation(null);
          setLookupDone(true);
        }
      }
    }

    void lookup();
    return () => {
      cancelled = true;
    };
  }, [propertyId, user]);

  useEffect(() => {
    if (!user || !lookupDone || existingConversation || modalOpen) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('contact') !== '1') return;

    const timer = window.setTimeout(() => {
      setNationality(user.nationality ?? '');
      setCountryOfResidence(user.country_of_residence ?? '');
      setHasDualCitizenship(user.has_dual_citizenship);
      setModalOpen(true);
      url.searchParams.delete('contact');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [existingConversation, lookupDone, modalOpen, user]);

  function openComposer() {
    setNationality(user?.nationality ?? '');
    setCountryOfResidence(user?.country_of_residence ?? '');
    setHasDualCitizenship(user?.has_dual_citizenship ?? null);
    setError(null);
    setModalOpen(true);
  }

  if (user && user.id === ownerId) return null;

  if (authLoading || !lookupDone) {
    return (
      <button
        disabled
        className="w-full min-h-11 px-6 py-3 bg-surface-page text-text-tertiary text-sm font-medium rounded-lg cursor-not-allowed"
      >
        ...
      </button>
    );
  }

  if (!user) {
    const nextPath = `/properties/${propertyId}?contact=1`;
    return (
      <Link
        href={`/login?next=${encodeURIComponent(nextPath)}`}
        className="block w-full min-h-11 px-6 py-3 bg-brand-navy text-white text-sm font-semibold rounded-lg hover:bg-brand-navy-hover transition-colors text-center"
      >
        {t('contactSellerSignedOut')}
      </Link>
    );
  }

  if (existingConversation) {
    return (
      <Link
        href={`/inbox/${existingConversation.id}`}
        className="block w-full min-h-11 px-6 py-3 bg-brand-navy text-white text-sm font-semibold rounded-lg hover:bg-brand-navy-hover transition-colors text-center"
      >
        {t('openConversation')}
      </Link>
    );
  }

  const message = draft.trim();
  const profileInvalid =
    needsLegalProfile &&
    (!nationality.trim() || !countryOfResidence.trim() || hasDualCitizenship === null);
  const messageInvalid = message.length < 10 || message.length > 2000;

  async function handleSend() {
    if (messageInvalid || profileInvalid || sending) return;
    setSending(true);
    setError(null);
    try {
      const conversation = await startConversation(
        propertyId,
        message,
        needsLegalProfile
          ? {
              nationality: nationality.trim(),
              country_of_residence: countryOfResidence.trim(),
              has_dual_citizenship: hasDualCitizenship as boolean
            }
          : undefined
      );
      await refresh();
      router.push(`/inbox/${conversation.id}`);
    } catch (sendError) {
      console.error('Failed to start enquiry:', sendError);
      setError(
        sendError instanceof ApiError && sendError.status === 429
          ? t('contactModalRateLimit')
          : t('contactModalError')
      );
      setSending(false);
    }
  }

  return (
    <>
      <button
        onClick={openComposer}
        className="w-full min-h-11 px-6 py-3 bg-brand-navy text-white text-sm font-semibold rounded-lg hover:bg-brand-navy-hover transition-colors"
      >
        {t('contactSeller')}
      </button>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6"
          onClick={() => !sending && setModalOpen(false)}
          role="presentation"
        >
          <div
            className="max-h-full w-full max-w-lg overflow-y-auto rounded-lg border border-border-subtle bg-surface-card p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="contact-seller-title"
          >
            <h2
              id="contact-seller-title"
              className="mb-1 text-lg font-semibold text-text-primary"
            >
              {t('contactModalTitle')}
            </h2>
            <p className="mb-5 text-sm text-text-secondary">
              {t('contactModalSubject', {propertyTitle})}
            </p>

            {needsLegalProfile && (
              <fieldset className="mb-5 border-y border-border-subtle py-5">
                <legend className="px-1 text-sm font-semibold text-text-primary">
                  {t('legalProfileTitle')}
                </legend>
                <div className="mt-3 space-y-4">
                  <label className="block text-sm text-text-secondary">
                    <span className="mb-1 block font-medium">{t('nationalityLabel')}</span>
                    <input
                      value={nationality}
                      onChange={(event) => setNationality(event.target.value)}
                      maxLength={100}
                      autoComplete="country-name"
                      disabled={sending}
                      className="w-full rounded-lg border border-border-subtle bg-surface-card px-3 py-2 text-text-primary focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy"
                    />
                  </label>
                  <label className="block text-sm text-text-secondary">
                    <span className="mb-1 block font-medium">
                      {t('countryOfResidenceLabel')}
                    </span>
                    <input
                      value={countryOfResidence}
                      onChange={(event) => setCountryOfResidence(event.target.value)}
                      maxLength={100}
                      autoComplete="country-name"
                      disabled={sending}
                      className="w-full rounded-lg border border-border-subtle bg-surface-card px-3 py-2 text-text-primary focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy"
                    />
                  </label>
                  <div>
                    <span className="mb-2 block text-sm font-medium text-text-secondary">
                      {t('dualCitizenshipLabel')}
                    </span>
                    <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-border-subtle">
                      {[true, false].map((value) => (
                        <button
                          key={String(value)}
                          type="button"
                          aria-pressed={hasDualCitizenship === value}
                          onClick={() => setHasDualCitizenship(value)}
                          disabled={sending}
                          className={`min-h-10 px-4 text-sm font-medium transition-colors first:border-e first:border-border-subtle ${
                            hasDualCitizenship === value
                              ? 'bg-brand-navy text-white'
                              : 'bg-surface-card text-text-secondary hover:bg-surface-page'
                          }`}
                        >
                          {value ? t('yes') : t('no')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </fieldset>
            )}

            <label htmlFor="seller-message" className="mb-1 block text-sm font-medium text-text-secondary">
              {t('messageLabel')}
            </label>
            <textarea
              id="seller-message"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t('contactModalPlaceholder')}
              rows={6}
              minLength={10}
              maxLength={2000}
              autoFocus
              disabled={sending}
              className="w-full resize-none rounded-lg border border-border-subtle bg-surface-card px-3 py-2 text-sm text-text-primary focus:border-brand-navy focus:outline-none focus:ring-1 focus:ring-brand-navy disabled:cursor-not-allowed disabled:bg-surface-page"
            />
            <p className="mt-1 text-end text-xs text-text-tertiary">
              {t('messageCount', {count: draft.length})}
            </p>

            {error && (
              <p className="mt-3 rounded-lg border border-accent-danger/30 bg-accent-danger-bg p-3 text-sm text-accent-danger">
                {error}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <button
                onClick={() => setModalOpen(false)}
                disabled={sending}
                className="rounded-lg border border-border-subtle bg-surface-card px-4 py-2 text-sm font-medium text-text-primary hover:bg-surface-page disabled:cursor-not-allowed"
              >
                {t('contactModalCancel')}
              </button>
              <button
                onClick={handleSend}
                disabled={messageInvalid || profileInvalid || sending}
                className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-medium text-white hover:bg-brand-navy-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? t('contactModalSending') : t('contactModalSend')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
