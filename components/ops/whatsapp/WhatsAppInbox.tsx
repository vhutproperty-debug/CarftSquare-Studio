'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useOpsRole } from '@/components/ops/OpsActor';
import { inboxRowSubtitle } from '@/lib/whatsapp-cloud/inbox-row';
import type { WaInboxConversation, WaLinkCandidate, WaMessage } from '@/lib/whatsapp-cloud/types';

type Metrics = {
  total: number;
  unread: number;
  unmatched: number;
  ambiguous: number;
  matched: number;
  replied: number;
};

type FilterId = 'all' | 'unread' | 'replied' | 'unmatched' | 'ambiguous' | 'matched';

type TemplateOption = {
  name: string;
  label: string;
  languageCode: string;
  bodyVariableCount: number;
};

function matchLabel(status: WaInboxConversation['matchStatus']) {
  switch (status) {
    case 'matched':
      return 'Matched';
    case 'manually_linked':
      return 'Linked';
    case 'ambiguous':
      return 'Ambiguous';
    default:
      return 'Unmatched';
  }
}

function ProjectBadge({ project, selected = false }: { project?: string | null; selected?: boolean }) {
  if (!project) return null;
  return (
    <span
      className={`inline-flex max-w-full truncate rounded-full px-2 py-0.5 text-[10px] font-medium ${
        selected ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-800'
      }`}
    >
      {project}
    </span>
  );
}

function threadTitle(conversation: WaInboxConversation) {
  return conversation.inbox?.displayName || conversation.profileName || conversation.normalizedPhone;
}

function threadProject(conversation: WaInboxConversation) {
  return conversation.inbox?.displayProject || conversation.project || '';
}

function threadPhone(conversation: WaInboxConversation) {
  return conversation.inbox?.phoneLabel || conversation.normalizedPhone;
}

function threadSubtitle(conversation: WaInboxConversation) {
  return inboxRowSubtitle({
    project: threadProject(conversation),
    unit: conversation.inbox?.unit,
    phone: threadPhone(conversation),
  });
}

function rowStatus(conversation: WaInboxConversation) {
  if (conversation.inbox?.contactMatched) return 'Matched';
  return matchLabel(conversation.matchStatus);
}

export default function WhatsAppInbox() {
  const role = useOpsRole();
  const canImport = role === 'admin' || role === 'super_admin';
  const [filter, setFilter] = useState<FilterId>('all');
  const [project, setProject] = useState('');
  const [projects, setProjects] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [conversations, setConversations] = useState<WaInboxConversation[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<WaMessage[]>([]);
  const [selected, setSelected] = useState<WaInboxConversation | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [bodyValues, setBodyValues] = useState('');
  const [sendStatus, setSendStatus] = useState('');
  const [followUpHours, setFollowUpHours] = useState('24');
  const [sessionText, setSessionText] = useState('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filter === 'unread') params.set('unreadOnly', 'true');
      if (filter === 'replied') params.set('replied', 'true');
      if (filter === 'unmatched' || filter === 'ambiguous' || filter === 'matched') {
        params.set('matchStatus', filter === 'matched' ? 'matched' : filter);
      }
      if (project) params.set('project', project);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/ops/whatsapp/conversations?${params}`, { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Unable to load conversations.');
        return;
      }
      setConversations(data.conversations || []);
      setMetrics(data.metrics || null);
      setProjects(Array.isArray(data.projects) ? data.projects : []);
    } catch {
      setError('Unable to load conversations.');
    } finally {
      setLoading(false);
    }
  }, [filter, project, search]);

  useEffect(() => {
    fetch('/api/ops/whatsapp/status', { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        const list = (data.status?.templates || []) as TemplateOption[];
        setTemplates(list);
        if (list[0]?.name) setTemplateName((prev) => prev || list[0].name);
      })
      .catch(() => undefined);
  }, []);

  const loadThread = useCallback(async (id: string) => {
    setThreadLoading(true);
    setSendStatus('');
    try {
      const res = await fetch(`/api/ops/whatsapp/conversations/${id}/messages`, { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return;
      setSelected(data.conversation || null);
      setMessages(data.messages || []);
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)),
      );
    } finally {
      setThreadLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (selectedId) loadThread(selectedId);
  }, [selectedId, loadThread]);

  async function sendTemplate() {
    if (!selectedId || !templateName.trim()) return;
    setSendStatus('Sending…');
    const values = bodyValues
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean);
    const res = await fetch(`/api/ops/whatsapp/conversations/${selectedId}/reply`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateName: templateName.trim(),
        bodyValues: values.length ? values : undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSendStatus(data.error || 'Send failed.');
      return;
    }
    setSendStatus('Template queued.');
    setBodyValues('');
    await loadThread(selectedId);
  }

  async function scheduleFollowUp() {
    if (!selected) return;
    setSendStatus('Scheduling…');
    const hours = Math.max(1, Number(followUpHours) || 24);
    const scheduledFor = new Date(Date.now() + hours * 60 * 60_000).toISOString();
    const values = bodyValues
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean);
    const res = await fetch('/api/ops/followups', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType: 'wa_conversation',
        targetId: selected.id,
        phone: selected.normalizedPhone,
        conversationId: selected.id,
        templateName: templateName || undefined,
        bodyValues: values.length ? values : undefined,
        scheduledFor,
        idempotencyKey: `inbox-followup:${selected.id}:${scheduledFor}`,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSendStatus(data.error || 'Schedule failed.');
      return;
    }
    setSendStatus(`Follow-up scheduled for ${scheduledFor}`);
  }

  async function linkCandidate(candidate: WaLinkCandidate) {
    if (!selectedId) return;
    const res = await fetch(`/api/ops/whatsapp/conversations/${selectedId}/link`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(candidate),
    });
    if (!res.ok) return;
    await loadThread(selectedId);
    await loadQueue();
  }

  const aiInsight = (selected as { lastAiInsight?: { intent?: string; suggestedNextAction?: string } } | null)
    ?.lastAiInsight;

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          {canImport && (
            <Link href="/ops/whatsapp/import" className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
              Import contacts
            </Link>
          )}
          <button
            type="button"
            className="rounded-full bg-slate-100 px-3 py-1 text-slate-700"
            onClick={async () => {
              const res = await fetch('/api/ops/whatsapp/conversations/hide-tests', {
                method: 'POST',
                credentials: 'include',
              });
              const data = await res.json().catch(() => ({}));
              setSendStatus(res.ok ? `Hid ${data.hidden || 0} unmatched threads.` : (data.error || 'Hide failed.'));
              await loadQueue();
            }}
          >
            Hide unmatched test threads
          </button>
          {([
            ['all', 'All'],
            ['unread', 'Unread'],
            ['replied', 'Replied'],
            ['unmatched', 'Unmatched'],
            ['ambiguous', 'Ambiguous'],
            ['matched', 'Matched'],
          ] as Array<[FilterId, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-full px-3 py-1 ${
                filter === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={project}
          onChange={(e) => setProject(e.target.value)}
          aria-label="Filter by project"
          className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">All projects</option>
          {projects.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
          {project && !projects.includes(project) && (
            <option value={project}>{project}</option>
          )}
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, unit, or phone…"
          aria-label="Search name, unit, or phone"
          className="mb-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        {metrics && (
          <p className="mb-3 text-xs text-slate-500">
            {metrics.total} threads · {metrics.unread} unread · {metrics.replied ?? 0} replied · {metrics.matched} matched · {metrics.ambiguous} ambiguous
          </p>
        )}
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <ul className="max-h-[70vh] space-y-1 overflow-y-auto">
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                  selectedId === c.id ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{threadTitle(c)}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className={`text-[10px] uppercase tracking-wide ${selectedId === c.id ? 'text-slate-300' : 'text-slate-400'}`}>
                      {rowStatus(c)}
                    </span>
                    {c.unreadCount > 0 && (
                      <span className={`rounded-full px-2 text-xs ${selectedId === c.id ? 'bg-white/20' : 'bg-amber-100 text-amber-800'}`}>
                        {c.unreadCount}
                      </span>
                    )}
                  </span>
                </div>
                <div className={`mt-0.5 truncate text-xs ${selectedId === c.id ? 'text-slate-300' : 'text-slate-500'}`}>
                  {threadSubtitle(c)}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {!selectedId && <p className="text-sm text-slate-500">Select a conversation.</p>}
        {selectedId && threadLoading && <p className="text-sm text-slate-500">Loading thread…</p>}
        {selected && !threadLoading && (
          <div className="flex h-full min-h-[60vh] flex-col">
            <header className="mb-4 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-slate-900">
                  {threadTitle(selected)}
                </h2>
                <ProjectBadge project={threadProject(selected)} />
              </div>
              <p className="mt-1 text-sm text-slate-500">
                {threadProject(selected) ? <span>{threadProject(selected)}</span> : null}
                <span className={`${threadProject(selected) ? 'ml-2 ' : ''}text-xs text-slate-400`}>{threadPhone(selected)}</span>
              </p>
              {selected.inbox?.unit ? (
                <p className="mt-1 text-xs text-slate-500">Unit {selected.inbox.unit} · internal, not sent on WhatsApp</p>
              ) : null}
              {(selected.inbox?.source || selected.inbox?.campaign) ? (
                <p className="mt-1 text-xs text-slate-400">
                  {[selected.inbox?.source, selected.inbox?.campaign].filter(Boolean).join(' · ')}
                </p>
              ) : null}
              {selected.projectTemplate && (
                <p className="mt-1 text-xs text-slate-500">
                  Last template {selected.projectTemplate}
                  {selected.repliedAfterTemplate ? ' · Replied' : ''}
                </p>
              )}
              <p className="text-sm text-slate-500">
                {rowStatus(selected)}
                {selected.primaryLink
                  ? ` · ${selected.primaryLink.entityType} ${selected.primaryLink.label || selected.primaryLink.entityId}`
                  : ''}
              </p>
              {aiInsight && (
                <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  AI ({aiInsight.intent}): {aiInsight.suggestedNextAction}
                </p>
              )}
              {(selected.matchStatus === 'ambiguous' || selected.matchStatus === 'unmatched')
                && selected.candidateLinks.length > 0 && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Link to CRM record</p>
                  {selected.candidateLinks.map((c) => (
                    <button
                      key={`${c.entityType}:${c.source || ''}:${c.entityId}`}
                      type="button"
                      onClick={() => linkCandidate(c)}
                      className="block w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-50"
                    >
                      <span className="font-medium">{c.label || c.entityId}</span>
                      <span className="ml-2 text-xs text-slate-500">{c.entityType} · {c.matchField}</span>
                    </button>
                  ))}
                </div>
              )}
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                    m.direction === 'inbound'
                      ? 'bg-slate-100 text-slate-900'
                      : 'ml-auto bg-emerald-700 text-white'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{m.bodyText || `(${m.messageType})`}</p>
                  <p className={`mt-1 text-[10px] ${m.direction === 'inbound' ? 'text-slate-500' : 'text-emerald-100'}`}>
                    {m.status} · {m.createdAt}
                  </p>
                </div>
              ))}
            </div>

            <footer className="mt-4 border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs text-slate-500">
                Free-form text and media send only inside the 24-hour customer-care window. Outside that window, choose an approved template.
              </p>
              <textarea
                value={sessionText}
                onChange={(e) => setSessionText(e.target.value)}
                placeholder="Session reply (only if the customer messaged in the last 24 hours)"
                rows={2}
                className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!selectedId || !sessionText.trim()) return;
                  setSendStatus('Sending…');
                  const res = await fetch(`/api/ops/whatsapp/conversations/${selectedId}/reply`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text: sessionText.trim() }),
                  });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    setSendStatus(data.error || 'Send failed.');
                    return;
                  }
                  setSessionText('');
                  setSendStatus('Session message sent.');
                  await loadThread(selectedId);
                }}
                className="mb-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800"
              >
                Send session text
              </button>
              {templates.length > 0 ? (
                <select
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {templates.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.label} ({t.name})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template code name"
                  className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              )}
              <textarea
                value={bodyValues}
                onChange={(e) => setBodyValues(e.target.value)}
                placeholder="Body variables (one per line)"
                rows={3}
                className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={sendTemplate}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
                >
                  Send template
                </button>
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  Follow-up in
                  <input
                    type="number"
                    min={1}
                    value={followUpHours}
                    onChange={(e) => setFollowUpHours(e.target.value)}
                    className="w-16 rounded border border-slate-200 px-2 py-1"
                  />
                  hours
                </label>
                <button
                  type="button"
                  onClick={scheduleFollowUp}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800"
                >
                  Schedule follow-up
                </button>
                {sendStatus && <span className="text-xs text-slate-500">{sendStatus}</span>}
              </div>
            </footer>
          </div>
        )}
      </section>
    </div>
  );
}
