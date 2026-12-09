'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  useIntegrations,
  useGmailStatus,
  useDisconnectGmail,
  useConnectLoginEmailGmail,
  useSyncGmail,
} from '@/hooks/useSettings';
import { useAuth } from '@/hooks/useAuth';
import { getGmailAuthorizeUrl, GmailSyncResult } from '@/lib/api/client';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  Mail,
  Layers,
  Users,
  CheckCircle2,
  RefreshCw,
  LogOut,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  UserCheck,
  Repeat,
} from 'lucide-react';

function IntegrationsContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { data: integrations, isLoading, refetch: refetchIntegrations } = useIntegrations();
  const gmailStatus = useGmailStatus();
  const disconnectMutation = useDisconnectGmail();
  const connectLoginEmailMutation = useConnectLoginEmailGmail();
  const syncMutation = useSyncGmail();

  const [isDisconnectOpen, setIsDisconnectOpen] = useState(false);
  const [isConnectingOther, setIsConnectingOther] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<GmailSyncResult | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(() => {
    if (searchParams.get('connected') === 'gmail') {
      return { type: 'success', text: 'Gmail account connected and authorized successfully!' };
    }
    const err = searchParams.get('error');
    if (err) {
      return { type: 'error', text: `Gmail connection failed (${decodeURIComponent(err)}). Please try again.` };
    }
    return null;
  });

  const refetchGmail = gmailStatus.refetch;

  // Handle OAuth callback query params cleanly
  useEffect(() => {
    const connected = searchParams.get('connected');
    const err = searchParams.get('error');

    if (connected === 'gmail') {
      setActionNotice({
        type: 'success',
        text: 'Gmail account connected and authorized successfully!',
      });
      refetchGmail();
      refetchIntegrations();
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } else if (err) {
      let friendlyError = 'Gmail connection failed. Please try again.';
      if (err === 'access_denied') {
        friendlyError = 'Gmail connection cancelled: Permissions were not granted.';
      } else if (err === 'missing_code') {
        friendlyError = 'Gmail connection failed: Authorization code was missing.';
      } else if (err === 'invalid_state') {
        friendlyError = 'Gmail connection failed: Authorization session expired or was invalid.';
      } else if (err === 'token_exchange_failed') {
        friendlyError = 'Gmail connection failed: Google token exchange could not be completed.';
      } else {
        friendlyError = `Gmail connection failed (${decodeURIComponent(err)}). Please try again.`;
      }
      setActionNotice({ type: 'error', text: friendlyError });
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  }, [searchParams, refetchGmail, refetchIntegrations]);

  const handleSync = async () => {
    try {
      setActionNotice(null);
      const res = await syncMutation.mutateAsync();
      setLastSyncResult(res);
      const newEmails = res?.new_emails_count ?? 0;
      const newProps = res?.proposals_created_count ?? 0;
      const skipped = res?.skipped_duplicates_count ?? 0;
      const latency = res?.durations?.total_duration_ms
        ? `${Math.round(res.durations.total_duration_ms)}ms`
        : '<1s';
      setActionNotice({
        type: 'success',
        text: `Inbox synced in ${latency}: ${newEmails} new email(s) ingested, ${newProps} inquiry(ies) created, ${skipped} duplicate(s) skipped.`,
      });
    } catch (err: any) {
      setActionNotice({
        type: 'error',
        text: err?.message || 'Inbox synchronization failed. Please check your Gmail connection.',
      });
    }
  };

  // Connect using the admin's login email directly (no email prompt)
  const handleConnectLoginEmail = async () => {
    try {
      setActionNotice(null);
      const res = await connectLoginEmailMutation.mutateAsync();
      if (res.connected) {
        setActionNotice({
          type: 'success',
          text: `Connected your workspace email (${res.account?.email_address || user?.email}) automatically!`,
        });
        refetchGmail();
        refetchIntegrations();
      } else if (res.authorization_url) {
        window.location.href = res.authorization_url;
      } else {
        throw new Error('Could not initiate Gmail authorization.');
      }
    } catch (err: any) {
      setActionNotice({
        type: 'error',
        text: err?.message || 'Failed to connect login email.',
      });
    }
  };

  // Connect a different Google/Gmail email after disconnecting
  const handleConnectAnotherEmail = async () => {
    try {
      setIsConnectingOther(true);
      setActionNotice(null);
      const res = await getGmailAuthorizeUrl({ switchAccount: true });
      if (res.authorization_url) {
        window.location.href = res.authorization_url;
      } else {
        throw new Error('No authorization URL returned from server.');
      }
    } catch (err: any) {
      setIsConnectingOther(false);
      setActionNotice({
        type: 'error',
        text: err?.message || 'Failed to launch Google account selector.',
      });
    }
  };

  const handleConfirmDisconnect = async () => {
    try {
      await disconnectMutation.mutateAsync();
      setIsDisconnectOpen(false);
      setLastSyncResult(null);
      setActionNotice({
        type: 'success',
        text: 'Gmail mailbox disconnected. You can now reconnect your login email or connect another email.',
      });
    } catch (err: any) {
      setIsDisconnectOpen(false);
      setActionNotice({
        type: 'error',
        text: err?.message || 'Failed to disconnect Gmail account.',
      });
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Integrations & Inbound Webhooks"
          description="Connect external email shared mailboxes and CRM platforms to automate proposal ingestion."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-48 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrations &amp; Inbound Webhooks"
        description="Connect external email mailboxes and CRM platforms to automate proposal ingestion."
        actions={
          <span className="text-xs font-mono px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            OAuth2 Endpoints Encrypted
          </span>
        }
      />

      {actionNotice && (
        <div
          className={`p-4 rounded-2xl border text-xs font-mono font-bold flex items-center justify-between gap-2 ${
            actionNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : 'bg-rose-50 border-rose-300 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{actionNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-slate-400 hover:text-slate-700 px-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Integrations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {integrations?.map((item) => {
          const isGmail = item.id === 'gmail';
          const isConnected = item.status === 'connected';
          const connectedEmail = gmailStatus.data?.account?.email_address;

          return (
            <div
              key={item.id}
              className={`p-6 sm:p-7 rounded-3xl border transition-all duration-300 flex flex-col justify-between space-y-5 bg-white ${
                isConnected
                  ? 'border-emerald-300/80 shadow-md hover:shadow-lg'
                  : 'border-slate-200/80 shadow-xs hover:border-slate-300'
              }`}
            >
              <div className="space-y-3.5">
                <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
                        isConnected
                          ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {item.icon === 'Mail' && <Mail className="w-5 h-5" />}
                      {item.icon === 'Layers' && <Layers className="w-5 h-5" />}
                      {item.icon === 'Users' && <Users className="w-5 h-5" />}
                    </div>
                    <div>
                      <h3 className="font-display font-bold text-slate-900 text-base">
                        {item.name}
                      </h3>
                      <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                        {item.category}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-full border ${
                      isConnected
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {isConnected ? 'Active & Synced' : 'Disconnected'}
                  </span>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-sans">
                  {item.description}
                </p>

                {isGmail && isConnected && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-600 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span>Connected Mailbox:</span>
                      <strong className="text-slate-900">{connectedEmail}</strong>
                    </div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span>Last Synchronized:</span>
                      <span>
                        {gmailStatus.data?.account?.last_synced_at
                          ? new Date(gmailStatus.data.account.last_synced_at).toLocaleString()
                          : 'Ready'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-500">
                      <span>Sync Mode:</span>
                      <span className="font-semibold text-emerald-700">Auto-Sync + Instant Manual</span>
                    </div>
                  </div>
                )}

                {isGmail && !isConnected && (
                  <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 text-xs text-blue-900 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <UserCheck className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>Signed-in Admin Email</span>
                    </div>
                    <p className="font-mono text-xs text-blue-800 pl-5">
                      {user?.email || 'No login email detected'}
                    </p>
                    <p className="text-[11px] text-blue-700 pl-5">
                      Connect directly with your login email, or choose a different Google account below.
                    </p>
                  </div>
                )}

                {isGmail && lastSyncResult && !syncMutation.isPending && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] font-mono text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>Examined: <strong>{lastSyncResult.messages_examined}</strong></span>
                    <span>•</span>
                    <span className="text-emerald-700">New: <strong>+{lastSyncResult.new_emails_count}</strong></span>
                    <span>•</span>
                    <span className="text-blue-700">Inquiries: <strong>{lastSyncResult.proposals_created_count}</strong></span>
                    {lastSyncResult.durations?.total_duration_ms !== undefined && (
                      <>
                        <span>•</span>
                        <span>{Math.round(lastSyncResult.durations.total_duration_ms)}ms</span>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="pt-3 flex items-center justify-between border-t border-slate-100">
                {isGmail ? (
                  isConnected ? (
                    <div className="flex items-center gap-2 w-full">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleSync}
                        isLoading={syncMutation.isPending}
                        leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />}
                        className="flex-1 font-display font-bold text-xs"
                      >
                        {syncMutation.isPending ? 'Syncing Mailbox...' : 'Sync Mailbox Now'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setIsDisconnectOpen(true)}
                        isLoading={disconnectMutation.isPending}
                        leftIcon={<LogOut className="w-3.5 h-3.5" />}
                        className="text-rose-600 border-rose-200 hover:bg-rose-50 font-display font-bold text-xs"
                      >
                        Disconnect
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1 bg-emerald-600 hover:bg-emerald-700 font-display font-bold text-xs"
                        onClick={handleConnectLoginEmail}
                        isLoading={connectLoginEmailMutation.isPending}
                        leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
                      >
                        {user?.email ? `Connect ${user.email}` : 'Connect Login Email'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleConnectAnotherEmail}
                        isLoading={isConnectingOther}
                        leftIcon={<Repeat className="w-3.5 h-3.5" />}
                        className="font-display font-bold text-xs"
                      >
                        Connect Another Email
                      </Button>
                    </div>
                  )
                ) : (
                  <Button
                    variant="secondary"
                    disabled
                    className="w-full opacity-60 font-mono text-xs cursor-not-allowed"
                  >
                    Available in Enterprise Tier
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Disconnect Confirmation Modal */}
      <ConfirmDialog
        isOpen={isDisconnectOpen}
        onClose={() => setIsDisconnectOpen(false)}
        onConfirm={handleConfirmDisconnect}
        title="Disconnect Gmail Account?"
        description="Disconnecting will pause inbox synchronization until you reconnect your login email or connect another email address."
        confirmLabel="Disconnect Account"
        variant="danger"
        isLoading={disconnectMutation.isPending}
      />
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading integrations...</div>}>
      <IntegrationsContent />
    </Suspense>
  );
}
