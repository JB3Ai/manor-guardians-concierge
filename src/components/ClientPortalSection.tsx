import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, ClipboardList, LogOut, Radio, UserCheck } from 'lucide-react';
import {
  DEFAULT_ONBOARDING_DOSSIER,
} from '../data/services';
import {
  IncidentalExpenseItem,
  PortalDailyUpdate,
  ResidenceOnboardingDossier,
  ResidencePortalData,
} from '../types/concierge';
import { fetchClientPortalSession, formatZar } from '../services/conciergeApi';
import {
  type AdminBookingOption,
  TeamAdminSession,
  fetchAdminBookings,
  getTeamAdminSession,
  signInTeamAdmin,
  signOutTeamAdmin,
} from '../services/adminAuth';
import { ApiRequestError } from '../services/httpApi';
import { LiveStayUpdatesTab } from './portal/LiveStayUpdatesTab';
import { OnboardingFormTab } from './portal/OnboardingFormTab';

type ClientPortalTab = 'onboarding' | 'live-stay';

interface ClientPortalSectionProps {
  initialTab?: ClientPortalTab;
  initialReferenceCode?: string;
  initialPortalToken?: string;
  onBackToOverview: () => void;
}

export function ClientPortalSection({
  initialTab = 'live-stay',
  initialReferenceCode = '',
  initialPortalToken = '',
  onBackToOverview,
}: ClientPortalSectionProps) {
  const [activeTab, setActiveTab] = useState<ClientPortalTab>(initialTab);
  const [referenceCode, setReferenceCode] = useState('');
  const [selectedStay, setSelectedStay] = useState('');
  const [portalToken, setPortalToken] = useState('');
  const [portalData, setPortalData] = useState<ResidencePortalData | null>(null);
  const [isPortalAccessRequested, setIsPortalAccessRequested] = useState(false);
  const [isLoadingPortal, setIsLoadingPortal] = useState(false);
  const [portalError, setPortalError] = useState('');
  const [teamSession, setTeamSession] = useState<TeamAdminSession | null>(null);
  const [teamPassword, setTeamPassword] = useState('');
  const [manualAdminReference, setManualAdminReference] = useState(initialReferenceCode);
  const [teamError, setTeamError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [adminBookings, setAdminBookings] = useState<AdminBookingOption[]>([]);
  const [adminBookingsStatus, setAdminBookingsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [directoryAttempt, setDirectoryAttempt] = useState(0);
  const [portalAttempt, setPortalAttempt] = useState(0);
  const [dossier, setDossier] = useState<ResidenceOnboardingDossier>(DEFAULT_ONBOARDING_DOSSIER);
  const requestedStay = (selectedStay || referenceCode).trim().toUpperCase();

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialReferenceCode) setReferenceCode(initialReferenceCode);
    if (initialReferenceCode && initialPortalToken) {
      setPortalToken(initialPortalToken);
      setSelectedStay('');
      setIsPortalAccessRequested(true);
    }
  }, [initialReferenceCode, initialPortalToken]);

  useEffect(() => {
    setTeamSession(getTeamAdminSession());
  }, []);

  useEffect(() => {
    if (!teamSession) return;
    let active = true;
    function expireSession() {
      signOutTeamAdmin();
      setTeamSession(null);
      setAdminBookings([]);
      setPortalData(null);
      setTeamError('Your admin session ended. Sign in again to access the client list.');
    }
    const timeout = window.setTimeout(expireSession, Math.max(0, teamSession.expires_at * 1000 - Date.now()));
    setAdminBookingsStatus('loading');
    void fetchAdminBookings(teamSession.access_token)
      .then((bookings) => {
        if (!active) return;
        setAdminBookings(bookings);
        setAdminBookingsStatus('ready');
      })
      .catch((error: unknown) => {
        if (!active) return;
        setAdminBookings([]);
        if (error instanceof ApiRequestError && error.status === 401) expireSession();
        else setAdminBookingsStatus('error');
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [teamSession, directoryAttempt]);

  useEffect(() => {
    if (!isPortalAccessRequested || !referenceCode.trim() || (!portalToken && !teamSession)) {
      setPortalData(null);
      setIsLoadingPortal(false);
      return;
    }
    let active = true;
    setIsLoadingPortal(true);
    setPortalError('');
    void fetchClientPortalSession(
      requestedStay,
      portalToken || undefined,
      teamSession?.access_token
    )
      .then((data) => {
        if (!active) return;
        setPortalData(data);
        setDossier(data.dossier);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (!selectedStay) setPortalData(null);
        setPortalError(
          error instanceof Error ? error.message : 'The client portal could not be loaded.'
        );
      })
      .finally(() => {
        if (active) setIsLoadingPortal(false);
      });
    return () => {
      active = false;
    };
  }, [isPortalAccessRequested, portalToken, referenceCode, requestedStay, selectedStay, teamSession?.access_token, portalAttempt]);

  const handlePortalAccessSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalizedReference = referenceCode.trim().toUpperCase();
    if (portalToken) {
      window.sessionStorage.setItem(
        `manor-guardians:portal-token:${normalizedReference}`,
        portalToken
      );
    }
    window.history.replaceState(
      null,
      '',
      `/portal?ref=${encodeURIComponent(normalizedReference)}`
    );
    setPortalData(null);
    setSelectedStay('');
    setReferenceCode(normalizedReference);
    setIsPortalAccessRequested(true);
    setPortalAttempt((attempt) => attempt + 1);
  };

  const handleTeamLogin = async (event: FormEvent) => {
    event.preventDefault();
    setIsSigningIn(true);
    setTeamError('');
    try {
      const session = await signInTeamAdmin(teamPassword);
      setTeamSession(session);
      setAdminBookingsStatus('loading');
      setTeamPassword('');
      setIsPortalAccessRequested(Boolean(referenceCode.trim()));
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : 'Team sign-in failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleTeamLogout = async () => {
    setTeamError('');
    try {
      await signOutTeamAdmin();
      setTeamSession(null);
      setAdminBookings([]);
      if (!portalToken) {
        setPortalData(null);
        setIsPortalAccessRequested(false);
        setReferenceCode('');
        setSelectedStay('');
      }
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : 'Team sign-out failed.');
    }
  };

  const selectAdminBooking = (nextReference: string) => {
    if (!nextReference || !teamSession) return;
    setPortalToken('');
    setPortalData(null);
    setPortalError('');
    setSelectedStay('');
    setReferenceCode(nextReference);
    setIsPortalAccessRequested(true);
    setPortalAttempt((attempt) => attempt + 1);
  };

  const clientPicker = teamSession && (
    <div className="space-y-2">
      <label htmlFor="admin-client-booking" className="block text-sm font-semibold">Choose a client</label>
      <select
        id="admin-client-booking"
        className="w-full min-h-[46px] px-3 py-2 bg-[#121212] border border-white/20 rounded-sm text-base"
        value={adminBookings.some((item) => item.referenceCode === requestedStay) ? requestedStay : ''}
        disabled={adminBookingsStatus !== 'ready' || !adminBookings.length}
        onChange={(event) => selectAdminBooking(event.target.value)}
      >
        <option value="" disabled>Select a client and stay</option>
        {adminBookings.map(({ referenceCode: ref, clientName, startDate, endDate }) => (
          <option key={ref} value={ref}>{clientName} · {startDate} to {endDate} · {ref}</option>
        ))}
      </select>
      {adminBookingsStatus === 'loading' && <p role="status" className="text-sm">Loading clients…</p>}
      {adminBookingsStatus === 'ready' && !adminBookings.length && <p className="text-sm">No client bookings yet.</p>}
      {adminBookingsStatus === 'error' && (
        <p role="alert" className="text-sm text-red-300">
          Could not load the client list.{' '}
          <button type="button" className="underline" onClick={() => setDirectoryAttempt((attempt) => attempt + 1)}>Retry</button>
        </p>
      )}
    </div>
  );

  if (!portalData) {
    return (
      <section
        id="portal"
        className="no-print bg-[#121212] text-[#FAF9F6] py-12 sm:py-16 min-h-[75vh] border-b border-white/10"
      >
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onBackToOverview}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#C5A059] hover:text-[#D4B26E] cursor-pointer py-1.5 mb-8"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Pretoria East Overview</span>
          </button>

          <div className="bg-[#1A1A1A] border border-white/10 rounded-sm p-6 sm:p-8 space-y-8">
            <div>
              <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#C5A059] mb-2">
                Secure Client Portal
              </p>
              <h1 className="font-display text-3xl font-medium">{teamSession ? 'Client management' : 'Open your residence file'}</h1>
              {teamSession ? <p className="text-sm text-[#FAF9F6]/65 mt-2">Choose a client and stay to open their workspace.</p> : (
              <p className="text-sm text-[#FAF9F6]/65 mt-2">
                Use the private link from your consultation confirmation, or enter your booking
                reference and access token.
              </p>
              )}
            </div>

            {clientPicker}
            {teamSession && (
              <details className="text-sm text-[#FAF9F6]/75">
                <summary className="cursor-pointer">Open manually by reference</summary>
                <form onSubmit={(event) => { event.preventDefault(); selectAdminBooking(manualAdminReference.trim().toUpperCase()); }} className="flex flex-wrap gap-2 mt-3">
                  <input aria-label="Booking reference" required value={manualAdminReference} onChange={(event) => setManualAdminReference(event.target.value)} className="min-h-[44px] px-3 bg-[#121212] border border-white/20 rounded-sm" />
                  <button type="submit" disabled={isLoadingPortal} className="min-h-[44px] px-4 bg-[#C5A059] text-[#121212] rounded-sm">Open</button>
                </form>
              </details>
            )}
            {teamSession && isLoadingPortal && <p role="status" className="text-sm">Loading secure file…</p>}
            {teamSession && portalError && <p role="alert" className="text-sm text-red-300">{portalError}</p>}
            {!teamSession && (
            <form onSubmit={handlePortalAccessSubmit} className="space-y-4">
              <div>
                <label htmlFor="portal-reference" className="block text-xs font-semibold mb-1.5">
                  Booking Reference
                </label>
                <input
                  id="portal-reference"
                  required
                  value={referenceCode}
                  onChange={(event) => setReferenceCode(event.target.value)}
                  placeholder="PE-2026-4821"
                  autoComplete="off"
                  className="w-full min-h-[44px] px-3 py-2 bg-[#121212] border border-white/20 rounded-sm text-sm focus:outline-none focus:border-[#C5A059]"
                />
              </div>
              {!teamSession && (
                <div>
                  <label htmlFor="portal-token" className="block text-xs font-semibold mb-1.5">
                    Private Access Token
                  </label>
                  <input
                    id="portal-token"
                    required={!teamSession}
                    type="password"
                    value={portalToken}
                    onChange={(event) => setPortalToken(event.target.value)}
                    placeholder="From your private portal link"
                    autoComplete="current-password"
                    className="w-full min-h-[44px] px-3 py-2 bg-[#121212] border border-white/20 rounded-sm text-sm focus:outline-none focus:border-[#C5A059]"
                  />
                </div>
              )}
              {portalError && (
                <p role="alert" className="text-sm text-red-300">{portalError}</p>
              )}
              <button
                type="submit"
                disabled={isLoadingPortal}
                className="w-full min-h-[46px] bg-[#C5A059] hover:bg-[#D4B26E] disabled:opacity-60 text-[#121212] font-semibold text-sm rounded-sm"
              >
                {isLoadingPortal ? 'Loading Secure File…' : 'Open Client Portal'}
              </button>
            </form>
            )}

            <div className="border-t border-white/10 pt-6">
              {teamSession ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="inline-flex items-center gap-2 text-sm text-[#FAF9F6]/80">
                    <UserCheck className="w-4 h-4 text-[#C5A059]" aria-hidden="true" />
                    Team administrator signed in
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleTeamLogout()}
                    className="inline-flex items-center gap-2 text-xs text-[#FAF9F6]/65 hover:text-white"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              ) : (
                <form onSubmit={handleTeamLogin} className="space-y-3">
                  <p className="text-sm font-semibold">Team administrator sign-in</p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      type="password"
                      required
                      value={teamPassword}
                      onChange={(event) => setTeamPassword(event.target.value)}
                      placeholder="Administrator password"
                      autoComplete="current-password"
                      className="sm:col-span-2 min-h-[42px] px-3 py-2 bg-[#121212] border border-white/20 rounded-sm text-sm focus:outline-none focus:border-[#C5A059]"
                    />
                  </div>
                  {teamError && <p role="alert" className="text-sm text-red-300">{teamError}</p>}
                  <button
                    type="submit"
                    disabled={isSigningIn}
                    className="min-h-[42px] px-4 py-2 border border-[#C5A059]/60 text-[#C5A059] text-sm font-semibold rounded-sm disabled:opacity-60"
                  >
                    {isSigningIn ? 'Signing in…' : 'Sign in as Team Admin'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  const { booking, session } = portalData;
  const handleAddUpdate = (newUpdate: PortalDailyUpdate) => {
    setPortalData((current) => current?.session.referenceCode === session.referenceCode
      ? { ...current, session: { ...current.session, updates: [newUpdate, ...current.session.updates] } }
      : current);
  };
  const handleAddIncidental = (expense: IncidentalExpenseItem) => {
    setPortalData((current) => current?.session.referenceCode === session.referenceCode
      ? {
          ...current,
          session: {
            ...current.session,
            billing: { ...current.session.billing, incidentals: [...current.session.billing.incidentals, expense] },
          },
        }
      : current);
  };

  return (
    <section
      id="portal"
      className="no-print bg-[#121212] text-[#FAF9F6] py-12 sm:py-16 min-h-[75vh] border-b border-white/10"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Back to Overview Bar */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToOverview}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#C5A059] hover:text-[#D4B26E] transition-colors cursor-pointer py-1.5"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Pretoria East Overview</span>
          </button>
          {teamSession && (
            <div className="inline-flex items-center gap-3">
              <span className="text-xs text-[#FAF9F6]/60">Team administrator signed in</span>
              <button
                type="button"
                onClick={() => void handleTeamLogout()}
                className="inline-flex items-center gap-1.5 text-xs text-[#FAF9F6]/70 hover:text-white"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>
          )}
        </div>

        {teamSession && <div className="mb-6 max-w-xl">{clientPicker}</div>}
        {/* Header + Two Primary Portal Tabs */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-10 border-b border-white/10">
          <div className="max-w-2xl">
            <p className="text-xs sm:text-sm font-medium tracking-[0.14em] uppercase text-[#C5A059] mb-3">
              Client Portal Workspace
            </p>
            <h1
              className="font-display font-medium text-[#FAF9F6] leading-[1.12] tracking-tight"
              style={{
                fontSize: 'clamp(1.85rem, 3.2vw, 2.85rem)',
                textWrap: 'balance',
              }}
            >
              Digital Residence Onboarding &amp; Live Stay Concierge Feed
            </h1>
          </div>

          <div
            role="tablist"
            aria-label="Client portal sections"
            className="inline-flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-[#1A1A1A] border border-white/10 rounded-sm self-start lg:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'onboarding'}
              onClick={() => setActiveTab('onboarding')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'onboarding'
                  ? 'bg-[#C5A059] text-[#121212] font-semibold'
                  : 'text-[#FAF9F6]/75 hover:text-[#FAF9F6]'
              }`}
            >
              <ClipboardList className="w-4 h-4" aria-hidden="true" />
              <span>1. Residence &amp; Pet Onboarding</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live-stay'}
              onClick={() => setActiveTab('live-stay')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'live-stay'
                  ? 'bg-[#C5A059] text-[#121212] font-semibold'
                  : 'text-[#FAF9F6]/75 hover:text-[#FAF9F6]'
              }`}
            >
              <Radio className="w-4 h-4" aria-hidden="true" />
              <span>2. Live Stay &amp; Daily Updates</span>
            </button>
          </div>
        </div>

        {booking && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 py-5 border-b border-white/10 text-sm">
            <p>
              Booking <span className="font-mono">{booking.referenceCode}</span>
              {' · '}
              {formatZar(booking.totalZar)}
            </p>
            {activeTab === 'live-stay' ? (
              <label className="flex flex-wrap items-center gap-2">
                Stay dates
                <select
                  className="px-3 py-2 bg-[#1A1A1A] border border-white/20 rounded-sm"
                  value={requestedStay}
                  onChange={(event) => setSelectedStay(event.target.value)}
                >
                  {booking.stays.map((stay) => (
                    <option key={stay.referenceCode} value={stay.referenceCode}>{stay.datesLabel}</option>
                  ))}
                </select>
              </label>
            ) : <p>One onboarding form for all {booking.stays.length} stays.</p>}
          </div>
        )}

        {activeTab === 'onboarding' ? (
          <OnboardingFormTab
            key={booking?.referenceCode || session.referenceCode}
            dossier={dossier}
            referenceCode={booking?.referenceCode || session.referenceCode}
            portalToken={portalToken || undefined}
            teamAccessToken={teamSession?.access_token}
            onSaveDossier={setDossier}
            onSwitchToLiveStay={() => setActiveTab('live-stay')}
          />
        ) : portalError ? (
          <p className="py-6 text-sm text-red-300" role="alert">{portalError}</p>
        ) : isLoadingPortal || session.referenceCode !== requestedStay ? (
          <p className="py-6 text-sm" role="status">Loading stay…</p>
        ) : (
          <LiveStayUpdatesTab
            key={session.referenceCode}
            referenceCode={session.referenceCode}
            isGroupedStay={Boolean(booking)}
            datesLabel={session.datesLabel}
            stayStatus={session.status}
            dossier={dossier}
            updates={session.updates}
            billing={session.billing}
            teamAccessToken={teamSession?.access_token}
            portalToken={portalToken || undefined}
            onAddUpdate={handleAddUpdate}
            onAddIncidental={handleAddIncidental}
          />
        )}
      </div>
    </section>
  );
}
