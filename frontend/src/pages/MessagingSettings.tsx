import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, RefreshCw } from 'lucide-react';

import PageHeader from '@/components/PageHeader';
import ConfirmDialog from '@/components/ConfirmDialog';
import ErrorState from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api';
import { hasPermission, useCurrentUser } from '@/lib/auth';
import { queueSize as queueSizeOf, type AttentionMessage, type MessagingStatus, type ResolveDecision, type SwitchName } from '@/lib/messaging';
import {
  isPermissionDenied,
  useMessagingStatus,
  useNeedsAttention,
  useRefreshTemplates,
  useResolveMessage,
  useResumeSending,
  useSetMessageSwitch,
} from '@/lib/useMessaging';
import { cn } from '@/lib/utils';

// Phase 32 D6 (PHASE32_TODO.md §9.5, §11, §14): WhatsApp Messaging. Phase 36E: moved
// from Settings to Developer → WhatsApp Messaging (/developer/messaging); same page.
// Route-gated on message:manage here AND on every API call. Everything on this page
// except Resume / Refresh templates / Resolve / the Phase 35 on-off switches is read-only.

// Types, API calls, hooks and cache invalidation: lib/messaging.ts + lib/useMessaging.ts (D7).
export type { AttentionMessage } from '@/lib/messaging';

const PAGE_SIZE = 20;
const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not recorded';

export function ageText(since: string | null, now = Date.now()): string {
  if (!since) return 'Nothing waiting';
  const min = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
  if (min < 1) return 'Less than a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ${min % 60} min` : `${Math.floor(h / 24)} days`;
}

const typeName = (t: 'confirmation' | 'dispatched') => (t === 'confirmation' ? 'Order confirmation' : 'Dispatch notification');

// Phase 35: Admin on/off switch per message type. Takes effect at once (no restart);
// the server audits every change. Messages waiting to be sent when a type is switched
// off are skipped, and switching it back on never sends them later.
const SWITCH_TEXT: Record<SwitchName, { label: string; on: string; off: string }> = {
  confirmation: {
    label: 'Order confirmation',
    on: 'Orders created from now on get a WhatsApp order confirmation (customers who agreed to WhatsApp messages). Orders created while it was off are not sent automatically; staff can use Resend on an order.',
    off: 'New orders will not get a WhatsApp order confirmation. Confirmations still waiting to be sent are skipped and will not be sent later. Staff can still use Resend on an order once it is back on.',
  },
  dispatch: {
    label: 'Dispatch notification',
    on: 'Orders dispatched from now on get a WhatsApp dispatch notification with the tracking number. Orders dispatched while it was off are not sent automatically; staff can use Resend on an order.',
    off: 'Dispatched orders will not get a WhatsApp dispatch notification. Notifications still waiting to be sent are skipped and will not be sent later.',
  },
};

function dispatchTemplateNote(templates: MessagingStatus['templates']): string {
  const list = templates.filter((t) => t.name.startsWith('ps_order_dispatched'));
  if (list.length === 0) return ' Dispatch template approval has not been checked yet: click "Refresh from WhatsApp" below first.';
  const notApproved = list.filter((t) => t.status !== 'APPROVED');
  return notApproved.length === 0
    ? ` All ${list.length} dispatch templates checked are approved.`
    : ` Warning: ${notApproved.length} of ${list.length} dispatch templates are not approved yet (${notApproved.map((t) => `${t.name} ${t.language}`).join(', ')}); orders that need them will be skipped.`;
}

function SwitchRow({ status, name }: { status: MessagingStatus; name: SwitchName }) {
  const setSwitch = useSetMessageSwitch();
  const sw = status.switches[name];
  const text = SWITCH_TEXT[name];
  const turnOn = !sw.on;
  const description = turnOn && name === 'dispatch' ? text.on + dispatchTemplateNote(status.templates) : turnOn ? text.on : text.off;
  return (
    <div className="space-y-1" data-testid={`switch-row-${name}`}>
      <Row label={text.label}>
        <span className="flex flex-wrap items-center gap-2">
          <span className={cn('font-medium', sw.on ? 'text-green-700' : 'text-red-700')} data-testid={`state-${name}`}>
            {sw.on ? 'On' : 'Off'}
          </span>
          <ConfirmDialog
            trigger={
              <Button size="sm" variant="outline" disabled={setSwitch.isPending} data-testid={`switch-${name}`}>
                {turnOn ? 'Switch on' : 'Switch off'}
              </Button>
            }
            title={`Switch ${turnOn ? 'on' : 'off'} WhatsApp ${text.label.toLowerCase()} messages?`}
            description={description}
            confirmLabel={turnOn ? 'Switch on' : 'Switch off'}
            isPending={setSwitch.isPending}
            onConfirm={() =>
              setSwitch.mutate(
                { type: name, on: turnOn },
                {
                  onSuccess: (r) => toast.success(`${text.label} messages switched ${r.on ? 'on' : 'off'}`),
                  onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not change the setting'),
                }
              )
            }
          />
        </span>
      </Row>
      <p className="text-xs text-muted-foreground" data-testid={`switch-note-${name}`}>
        {sw.lastChange
          ? `Switched ${sw.lastChange.on ? 'on' : 'off'} ${fmt(sw.lastChange.at)}${sw.lastChange.by ? ` by ${sw.lastChange.by}` : ''}`
          : 'Default setting (not changed on this page yet)'}
      </p>
    </div>
  );
}

export default function MessagingSettings() {
  const [page, setPage] = useState(1);
  const [resolving, setResolving] = useState<AttentionMessage | null>(null);

  const status = useMessagingStatus();
  const attention = useNeedsAttention(page, PAGE_SIZE);
  const resume = useResumeSending();
  const refreshTemplates = useRefreshTemplates();

  // The server is the authority: if it refuses (e.g. the permission was removed
  // after this page loaded), say so instead of showing a generic error.
  if (isPermissionDenied(status.error) || isPermissionDenied(attention.error)) {
    return <ErrorState message="You don't have access to WhatsApp Messaging (message:manage is required)." />;
  }
  if (status.isError) return <ErrorState message={status.error instanceof ApiError ? status.error.message : 'Could not load WhatsApp status.'} />;

  const s = status.data;
  const c = s?.counts ?? {};
  const queueSize = s ? queueSizeOf(s) : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="WhatsApp Messaging" />

      {!s ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card data-testid="messaging-state">
            <CardHeader>
              <CardTitle className="text-base">Sending</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="WhatsApp sending">
                <span className={cn('font-medium', s.enabled ? 'text-green-700' : 'text-red-700')} data-testid="state-enabled">
                  {s.enabled ? 'Enabled' : 'Disabled'}
                </span>{' '}
                <span className="text-muted-foreground">
                  ({s.sendsRealMessages ? 'WhatsApp Cloud API: real messages' : 'dry run: no real messages are sent'})
                </span>
              </Row>
              {s.providerReason && <p className="text-xs text-muted-foreground">{s.providerReason}</p>}
              <SwitchRow status={s} name="confirmation" />
              <SwitchRow status={s} name="dispatch" />
              {!s.enabled && (
                <p className="text-xs text-muted-foreground" data-testid="switches-master-off">
                  WhatsApp sending is disabled on the server, so nothing is sent even when these are on.
                </p>
              )}
              <Row label="Status">
                {s.paused ? (
                  <span data-testid="state-paused" className="text-amber-800">
                    Paused since {fmt(s.paused.at)}
                    {s.paused.by ? ` by ${s.paused.by}` : ''}
                    {s.paused.reason ? `: ${s.paused.reason}` : ''}
                  </span>
                ) : (
                  <span data-testid="state-paused" className="text-green-700">Running</span>
                )}
              </Row>
              {s.paused && (
                <ConfirmDialog
                  trigger={<Button size="sm">Resume sending</Button>}
                  title="Resume WhatsApp sending?"
                  description="Queued messages will start sending again. Check that the reason for the pause has been fixed first."
                  confirmLabel="Resume"
                  isPending={resume.isPending}
                  onConfirm={() =>
                    resume.mutate(undefined, {
                      onSuccess: (r) => toast.success(r.resumed ? 'WhatsApp sending resumed' : 'Sending was not paused'),
                      onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not resume'),
                    })
                  }
                />
              )}
              <Row label="Rate limit">
                <span data-testid="state-rate-limit">
                  {s.rateLimitedUntil ? `WhatsApp asked us to slow down; sending again from ${fmt(s.rateLimitedUntil)}` : 'None'}
                </span>
              </Row>
              <Row label="Go-live">{s.goLiveAt ? fmt(s.goLiveAt) : 'Not started yet'}</Row>
            </CardContent>
          </Card>

          <Card data-testid="messaging-queue">
            <CardHeader>
              <CardTitle className="text-base">Queue</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="Waiting to be sent">
                <span data-testid="queue-size">{queueSize}</span>
                <span className="text-muted-foreground"> (queued {c.QUEUED ?? 0}, retrying {c.RETRY_WAIT ?? 0}, sending {c.PROCESSING ?? 0})</span>
              </Row>
              <Row label="Oldest waiting">
                <span data-testid="queue-oldest">{ageText(s.oldestWaitingSince)}</span>
              </Row>
              <Row label="Needs attention">
                <span data-testid="needs-attention-count" className={cn(s.needsAttention > 0 && 'font-medium text-red-700')}>
                  {s.needsAttention} unresolved
                </span>
              </Row>
            </CardContent>
          </Card>
        </div>
      )}

      {s && (
        <Card data-testid="messaging-templates">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Message templates</CardTitle>
            <Button size="sm" variant="outline" disabled={refreshTemplates.isPending} onClick={() =>
                refreshTemplates.mutate(undefined, {
                  onSuccess: (r) => toast.success(`Template statuses refreshed (${r.updated} updated)`),
                  onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not refresh template statuses'),
                })
              }>
              <RefreshCw className="mr-1 h-4 w-4" /> {refreshTemplates.isPending ? 'Refreshing…' : 'Refresh from WhatsApp'}
            </Button>
          </CardHeader>
          <CardContent>
            {s.templates.length === 0 ? (
              <p className="text-sm text-muted-foreground">No template statuses checked yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Template</TableHead>
                    <TableHead>Language</TableHead>
                    <TableHead>Approval</TableHead>
                    <TableHead>Checked</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.templates.map((t) => (
                    <TableRow key={`${t.name}-${t.language}`}>
                      <TableCell className="font-mono text-xs">{t.name}</TableCell>
                      <TableCell>{t.language}</TableCell>
                      <TableCell className={cn(t.status === 'APPROVED' ? 'text-green-700' : 'font-medium text-red-700')}>{t.status}</TableCell>
                      <TableCell>{fmt(t.checkedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <Card data-testid="needs-attention">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" /> Needs attention
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Unconfirmed (UNKNOWN) messages waiting for a decision by an authorized staff member, failed messages, and late answers from WhatsApp.
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {attention.isPending && <Skeleton className="h-24 w-full" />}
          {attention.isError && (
            <p className="text-sm text-destructive">
              {attention.error instanceof ApiError ? attention.error.message : 'Could not load the Needs attention list.'}
            </p>
          )}
          {attention.data?.data.length === 0 && <p className="text-sm text-muted-foreground">Nothing needs attention.</p>}
          {attention.data?.data.map((m) => (
            <div key={m.id} data-testid="attention-row" data-message-id={m.id} className="rounded-md border p-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium">
                    {typeName(m.type)} (message #{m.id})
                  </span>{' '}
                  ·{' '}
                  {m.orderNumber ? (
                    <Link to={`/orders/${m.orderNumber}`} className="text-primary hover:underline">
                      {m.orderNumber}
                    </Link>
                  ) : (
                    'no order'
                  )}{' '}
                  · {m.customerName} · {m.to ?? 'no number'}
                </span>
                <span className="flex items-center gap-2">
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', m.status === 'UNKNOWN' ? 'bg-orange-100 text-orange-800' : m.status === 'FAILED' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700')}>
                    {m.status === 'UNKNOWN' ? 'Unconfirmed' : m.status === 'FAILED' ? 'Failed' : m.status}
                  </span>
                  {m.status === 'UNKNOWN' && !m.resolvedAt && (
                    <Button size="sm" className="h-7 px-2 text-xs" onClick={() => setResolving(m)}>
                      Resolve
                    </Button>
                  )}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {fmt(m.createdAt)} · attempts {m.attempts}/{m.maxAttempts}
                {m.lastError && ` · error: ${m.lastError}`}
                {m.errorCode && ` (code ${m.errorCode})`}
              </p>
              {m.resolvedAt && (
                <p className="text-xs text-muted-foreground">
                  Resolved by {m.resolvedBy?.name || 'a staff member'} on {fmt(m.resolvedAt)}: {m.resolutionNote}
                </p>
              )}
              {m.lateResponseNote && <p className="text-xs text-amber-800">Late answer from WhatsApp: {m.lateResponseNote}</p>}
            </div>
          ))}
          {attention.data && attention.data.total > PAGE_SIZE && (
            <div className="flex items-center justify-end gap-2 pt-2 text-sm">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span>
                Page {page} of {Math.ceil(attention.data.total / PAGE_SIZE)}
              </span>
              <Button size="sm" variant="outline" disabled={page * PAGE_SIZE >= attention.data.total} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {resolving && <ResolveDialog message={resolving} onClose={() => setResolving(null)} />}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </div>
  );
}

type Decision = ResolveDecision;

/**
 * D6: resolving an UNKNOWN message. Shows the evidence first; the decision is an
 * explicit choice (nothing preselected) and a reason is mandatory.
 */
function ResolveDialog({ message: m, onClose }: { message: AttentionMessage; onClose: () => void }) {
  const { data: currentUser } = useCurrentUser();
  // The combined "mark failed and resend" also needs message:resend (the server
  // refuses it otherwise); without it the option is shown but disabled.
  const canResend = hasPermission(currentUser, 'message:resend');
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Cache invalidation (status, every Needs attention page, the order's messages card
  // and activity) happens in the hook, on success AND on a 409 (lib/useMessaging.ts).
  const resolve = useResolveMessage();
  const submit = () =>
    decision &&
    resolve.mutate(
      { messageId: m.id, orderId: m.orderId, decision, reason },
      {
        onSuccess: (r) => {
          if (decision === 'mark-sent') toast.success(`Message #${m.id} marked as sent`);
          else if (decision === 'mark-failed') toast.success(`Message #${m.id} marked as failed; nothing was resent`);
          else if (r.resend) toast.success(`Message #${m.id} marked as failed; resend queued as message #${r.resend.messageId}`);
          else toast.warning(`Message #${m.id} marked as failed; no resend was queued`, { description: r.resendBlockedReason ?? undefined });
          onClose();
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not reach the server. Try again.'),
      }
    );

  const reasonOk = reason.trim().length >= 3;
  const canConfirm = decision !== null && reasonOk && !resolve.isPending;

  return (
    <Dialog open onOpenChange={(o) => !o && !resolve.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto" data-testid="resolve-dialog">
        <DialogHeader>
          <DialogTitle>Resolve unconfirmed message #{m.id}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="rounded-md bg-orange-50 p-2 text-orange-900">
            The CRM could not confirm whether WhatsApp received this message. That does not mean the customer did
            not get it. Decide based on the details below (and, if possible, by asking the customer).
          </p>
          <div className="grid grid-cols-[11rem_1fr] gap-x-2 gap-y-1" data-testid="resolve-details">
            <span className="text-muted-foreground">Message</span>
            <span>
              {typeName(m.type)} to {m.to ?? 'no number'} · {m.orderNumber ?? 'no order'} · {m.customerName}
            </span>
            <span className="text-muted-foreground">Current status</span>
            <span data-testid="resolve-status">{m.status === 'UNKNOWN' ? 'Unconfirmed (UNKNOWN)' : m.status}</span>
            <span className="text-muted-foreground">Send attempts</span>
            <span data-testid="resolve-attempts">
              {m.attempts} of {m.maxAttempts}
            </span>
            <span className="text-muted-foreground">Sending started</span>
            <span data-testid="resolve-started">{fmt(m.sendStartedAt)}</span>
            <span className="text-muted-foreground">Last attempt</span>
            <span>{fmt(m.lastAttemptAt)}</span>
            <span className="text-muted-foreground">WhatsApp acknowledged</span>
            <span data-testid="resolve-ack">
              {m.acknowledgedByWhatsapp
                ? `Yes: WhatsApp returned a message id${m.statusReports ? ` (${m.statusReports} status reports)` : ''}`
                : 'No: no message id or status report was received'}
            </span>
            <span className="text-muted-foreground">Original error</span>
            <span data-testid="resolve-error">
              {m.lastError ? `${m.lastError}${m.errorCode ? ` (code ${m.errorCode})` : ''}` : 'None recorded'}
            </span>
          </div>

          <fieldset className="space-y-1">
            <legend className="font-medium">Decision *</legend>
            <label className="flex cursor-pointer items-start gap-2">
              <input type="radio" name="decision" className="mt-1" checked={decision === 'mark-sent'} onChange={() => setDecision('mark-sent')} />
              <span>
                <span className="font-medium">Mark as sent</span>: the customer most likely received it. Nothing is
                resent.
              </span>
            </label>
            <label className={cn('flex items-start gap-2', canResend ? 'cursor-pointer' : 'cursor-not-allowed opacity-60')}>
              <input
                type="radio"
                name="decision"
                className="mt-1"
                disabled={!canResend}
                checked={decision === 'mark-failed-and-resend'}
                onChange={() => setDecision('mark-failed-and-resend')}
              />
              <span>
                <span className="font-medium">Mark as failed and resend</span>: a NEW message is queued to the
                customer&apos;s current WhatsApp number (normal checks apply). This one stays as it is.
                {!canResend && (
                  <span className="block text-xs text-muted-foreground" data-testid="resend-permission-note">
                    Needs the &quot;Resend WhatsApp message&quot; permission as well.
                  </span>
                )}
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2">
              <input type="radio" name="decision" className="mt-1" checked={decision === 'mark-failed'} onChange={() => setDecision('mark-failed')} />
              <span>
                <span className="font-medium">Mark as failed</span>: the customer most likely did not receive it.
                Nothing is resent now; it can be resent later from the order.
              </span>
            </label>
          </fieldset>

          <div className="space-y-1">
            <Label htmlFor="resolve-reason">Reason *</Label>
            <Textarea
              id="resolve-reason"
              value={reason}
              maxLength={300}
              placeholder="e.g. Customer confirmed on the phone that they received it"
              onChange={(e) => setReason(e.target.value)}
            />
            {!reasonOk && reason.length > 0 && <p className="text-xs text-destructive">At least 3 characters.</p>}
          </div>
          {error && (
            <p data-testid="resolve-error-msg" className="text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={resolve.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canConfirm} onClick={submit}>
            {resolve.isPending ? 'Saving…' : 'Confirm decision'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
