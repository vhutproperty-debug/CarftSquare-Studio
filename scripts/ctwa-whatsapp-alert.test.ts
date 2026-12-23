/**
 * Click-to-WhatsApp Arun WhatsApp Utility template alerts.
 * Run: npx tsx scripts/ctwa-whatsapp-alert.test.ts
 */
import assert from 'node:assert/strict';
import { acceptCloudWebhook, processCloudWebhookEvent } from '../lib/whatsapp-cloud/process-event';
import { notifyAyushOfCtwaLead } from '../lib/whatsapp-cloud/ctwa-slack';
import {
  DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
  DEFAULT_ARUN_ALERT_WHATSAPP_NUMBERS,
  DEFAULT_ARUN_ALERT_WHATSAPP_TEMPLATE,
  DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER,
  buildCtwaWhatsAppTemplateParams,
  buildCtwaWhatsAppTemplatePayload,
  formatCtwaAlertIstTimestamp,
  formatLeadPhoneForAlert,
  getArunAlertWhatsAppNumbers,
  notifyArunOfCtwaLead,
  sanitizeTemplateParam,
} from '../lib/whatsapp-cloud/ctwa-whatsapp';
import { CTWA_FALLBACK_AD_LABEL, fallbackCtwaReferral } from '../lib/whatsapp-cloud/referral';
import {
  isCtwaPrefillGreeting,
  resolveCtwaAlertReferral,
} from '../lib/whatsapp-cloud/ctwa-lead';
import { clearWhatsAppSendCache, getWhatsAppSendDecision, pauseWhatsAppSending } from '../lib/whatsapp-cloud/send-policy';
import { sendTemplate } from '../lib/whatsapp-cloud/client';
import { createMemoryDb } from './lib/memory-db';

const referral = {
  source_url: 'https://fb.me/ad-click',
  source_id: '120212345678901234',
  source_type: 'ad',
  headline: '2 BHK in Andheri',
  body: 'Book a site visit this week',
  media_type: 'image',
  ctwa_clid: 'clid-abc',
};

function ctwaPayload(id: string, extra: Record<string, unknown> = {}) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        field: 'messages',
        value: {
          contacts: [{ wa_id: '919811122233', profile: { name: 'Priya Shah' } }],
          messages: [{
            from: '919811122233',
            id,
            timestamp: '1734768000',
            type: 'text',
            text: { body: 'Hi, is the 2 BHK still available?' },
            referral,
            ...extra,
          }],
        },
      }],
    }],
  };
}

function leadNotice(wamid: string, extra: Record<string, unknown> = {}) {
  return {
    wamid,
    phone: '919811122233',
    profileName: 'Priya Shah',
    messageText: 'Interested in a visit',
    messageType: 'text',
    referral,
    timestamp: '2024-12-21T08:00:00.000Z',
    ...extra,
  };
}

function enableWhatsAppSendEnv() {
  process.env.WHATSAPP_ENABLED = 'true';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '1307101749164145';
  process.env.WHATSAPP_WABA_ID = '4424945177816319';
  process.env.WHATSAPP_ACCESS_TOKEN = 'wa-test-token';
  process.env.WHATSAPP_WABA_SEND_OVERRIDE = 'unrestricted';
  delete process.env.ARUN_ALERT_WHATSAPP_NUMBER;
  delete process.env.ARUN_ALERT_WHATSAPP_TEMPLATE;
  clearWhatsAppSendCache();
}

function clearAlertEnv() {
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_AYUSH_CHANNEL_ID;
  delete process.env.WHATSAPP_ENABLED;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_WABA_ID;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_WABA_SEND_OVERRIDE;
  delete process.env.META_SYSTEM_USER_TOKEN;
  delete process.env.ARUN_ALERT_WHATSAPP_NUMBER;
  delete process.env.ARUN_ALERT_WHATSAPP_TEMPLATE;
  clearWhatsAppSendCache();
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const healthyWaba = {
  account_review_status: 'APPROVED',
  business_verification_status: 'verified',
  health_status: { can_send_message: 'AVAILABLE', entities: [] },
};

async function main() {
  assert.equal(isCtwaPrefillGreeting('Hello! Can I get more info on this?'), true);
  assert.equal(isCtwaPrefillGreeting('  hello!   can i get more info on this?  '), true);
  assert.equal(isCtwaPrefillGreeting('HELLO! CAN I GET MORE INFO ON THIS?'), true);
  assert.equal(isCtwaPrefillGreeting('Not Required'), false);
  assert.equal(isCtwaPrefillGreeting('Yes'), false);
  assert.equal(isCtwaPrefillGreeting('STOP'), false);
  assert.equal(isCtwaPrefillGreeting('Hello! Can I get more info'), false);
  assert.equal(sanitizeTemplateParam('Hi,\n\nis the\t2 BHK     still available?', 'x'), 'Hi, is the 2 BHK still available?');
  assert.equal(sanitizeTemplateParam('   ', 'Unknown'), 'Unknown');
  assert.equal(formatLeadPhoneForAlert('919811122233'), '+91 9811122233');
  assert.equal(formatLeadPhoneForAlert('+91 98111 22233'), '+91 9811122233');
  assert.match(formatCtwaAlertIstTimestamp('2024-12-21T08:00:00.000Z'), /^21 Dec 2024, 1:30 PM IST$/);
  assert.match(formatCtwaAlertIstTimestamp('2026-12-21T13:10:00.000Z'), /^21 Dec 2026, 6:40 PM IST$/);

  const params = buildCtwaWhatsAppTemplateParams({
    wamid: 'wamid.CTWA.1',
    phone: '919811122233',
    profileName: 'Priya\nShah',
    messageText: 'Hi,\n\nis the 2 BHK\tstill available?\nPlease call.',
    messageType: 'text',
    referral: { ...referral, headline: '2 BHK\nin Andheri' },
    timestamp: '2024-12-21T08:00:00.000Z',
  });
  assert.deepEqual(params, [
    'Priya Shah',
    '+91 9811122233',
    '2 BHK in Andheri',
    'Hi, is the 2 BHK still available? Please call.',
    '21 Dec 2024, 1:30 PM IST',
  ]);
  for (const value of params) {
    assert.equal(value.includes('\n'), false);
    assert.equal(value.includes('\t'), false);
    assert.equal(/\s{5,}/.test(value), false);
    assert.ok(value.length > 0);
  }

  const fallbacks = buildCtwaWhatsAppTemplateParams({
    wamid: 'wamid.CTWA.FALLBACK',
    phone: '',
    profileName: '  ',
    messageText: '\n\t  ',
    messageType: 'image',
    referral: { source_type: 'ad' },
    timestamp: '2024-12-21T08:00:00.000Z',
  });
  assert.equal(fallbacks[0], 'Unknown');
  assert.equal(fallbacks[1], 'Unknown');
  assert.equal(fallbacks[2], 'Meta Ad');
  assert.equal(fallbacks[3], '(No text)');

  const adIdOnly = buildCtwaWhatsAppTemplateParams(leadNotice('wamid.CTWA.ADID', {
    referral: { source_id: '120212345678901234' },
  }));
  assert.equal(adIdOnly[2], '120212345678901234');

  const long = 'A'.repeat(340);
  const truncated = buildCtwaWhatsAppTemplateParams(leadNotice('wamid.CTWA.LONG', { messageText: long }));
  assert.equal(truncated[3].length, 300);
  assert.equal(truncated[3], 'A'.repeat(300));

  enableWhatsAppSendEnv();
  assert.equal(DEFAULT_ARUN_ALERT_WHATSAPP_NUMBERS, '919022404260,919820976076');
  assert.deepEqual(getArunAlertWhatsAppNumbers(), [
    DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
    DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER,
  ]);
  process.env.ARUN_ALERT_WHATSAPP_NUMBER = ' 919022404260, +91 98209 76076, 919022404260, , ';
  assert.deepEqual(getArunAlertWhatsAppNumbers(), [
    DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
    DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER,
  ]);
  delete process.env.ARUN_ALERT_WHATSAPP_NUMBER;

  const payload = buildCtwaWhatsAppTemplatePayload(leadNotice('wamid.CTWA.PAYLOAD'));
  assert.equal(payload.to, DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER);
  assert.equal(payload.name, DEFAULT_ARUN_ALERT_WHATSAPP_TEMPLATE);
  assert.equal(payload.languageCode, 'en');
  assert.equal(payload.components[0].type, 'body');
  assert.equal(payload.components[0].parameters.length, 5);
  assert.deepEqual(payload.components[0].parameters.map((row) => row.type), ['text', 'text', 'text', 'text', 'text']);

  process.env.ARUN_ALERT_WHATSAPP_NUMBER = '919800011122';
  process.env.ARUN_ALERT_WHATSAPP_TEMPLATE = 'cs_meta_lead_alert_custom';
  const customPayload = buildCtwaWhatsAppTemplatePayload(leadNotice('wamid.CTWA.CUSTOM'), '919800011122');
  assert.equal(customPayload.to, '919800011122');
  assert.equal(customPayload.name, 'cs_meta_lead_alert_custom');
  delete process.env.ARUN_ALERT_WHATSAPP_NUMBER;
  delete process.env.ARUN_ALERT_WHATSAPP_TEMPLATE;

  const db = createMemoryDb();
  await db.collection('wa_conversations').insertOne({
    id: 'conv-unit-prior-outbound',
    lastOutboundAt: '2026-12-20T10:00:00.000Z',
  });
  await db.collection('wa_messages').insertOne({
    conversationId: 'conv-unit-prior-outbound',
    providerMessageId: 'wamid.UNIT.OUT.1',
    direction: 'outbound',
    bodyText: 'Oberoi owner campaign',
  });
  await db.collection('wa_messages').insertOne({
    conversationId: 'conv-unit-prior-outbound',
    providerMessageId: 'wamid.UNIT.IN.OLD',
    direction: 'inbound',
    bodyText: 'Yes',
  });
  const priorConversation = { id: 'conv-unit-prior-outbound', lastOutboundAt: '2026-12-20T10:00:00.000Z' };
  assert.deepEqual(
    await resolveCtwaAlertReferral(db as never, {
      message: { type: 'text', text: { body: '  Hello!   Can I get more info on this? ' } },
      conversation: priorConversation,
      wamid: 'wamid.UNIT.GREETING',
    }),
    fallbackCtwaReferral(),
  );
  assert.equal(
    await resolveCtwaAlertReferral(db as never, {
      message: { type: 'text', text: { body: 'Not Required' } },
      conversation: priorConversation,
      wamid: 'wamid.UNIT.CAMPAIGN.REPLY',
    }),
    null,
  );
  assert.equal(
    await resolveCtwaAlertReferral(db as never, {
      message: { type: 'text', text: { body: 'Yes' } },
      conversation: priorConversation,
      wamid: 'wamid.UNIT.YES',
    }),
    null,
  );
  assert.equal(
    await resolveCtwaAlertReferral(db as never, {
      message: { type: 'text', text: { body: 'STOP' } },
      conversation: priorConversation,
      wamid: 'wamid.UNIT.STOP',
    }),
    null,
  );

  const sends: Array<ReturnType<typeof buildCtwaWhatsAppTemplatePayload>> = [];
  const sender = async (input: ReturnType<typeof buildCtwaWhatsAppTemplatePayload>) => {
    sends.push(input);
    return { ok: true, messageId: 'wamid.ALERT.1' };
  };

  const first = await notifyArunOfCtwaLead(db as never, leadNotice('wamid.CTWA.WA.1'), sender);
  assert.equal(first.sent, true);
  assert.equal(sends.length, 2);
  assert.deepEqual(sends.map((row) => row.to).sort(), [
    DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
    DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER,
  ].sort());
  assert.equal(sends[0].name, DEFAULT_ARUN_ALERT_WHATSAPP_TEMPLATE);
  assert.equal(sends[0].languageCode, 'en');
  assert.equal(sends[0].components[0].parameters[0].text, 'Priya Shah');
  assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({ wamid: 'wamid.CTWA.WA.1', status: 'sent' }), 2);
  const second = await notifyArunOfCtwaLead(db as never, leadNotice('wamid.CTWA.WA.1'), sender);
  assert.equal(second.sent, false);
  assert.equal(second.skipped, 'duplicate');
  assert.equal(sends.length, 2);

  const failing = await notifyArunOfCtwaLead(
    db as never,
    leadNotice('wamid.CTWA.WA.FAIL'),
    async () => ({ ok: false, error: 'template_not_found' }),
  );
  assert.equal(failing.sent, false);
  assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
    wamid: 'wamid.CTWA.WA.FAIL',
    recipient: DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
  }))?.status, 'failed');
  assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
    wamid: 'wamid.CTWA.WA.FAIL',
    recipient: DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
  }))?.error, 'template_not_found');

  const partialSends: string[] = [];
  const partial = await notifyArunOfCtwaLead(
    db as never,
    leadNotice('wamid.CTWA.WA.PARTIAL'),
    async (input) => {
      partialSends.push(input.to);
      if (input.to === DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER) return { ok: false, error: 'arun_failed' };
      return { ok: true, messageId: 'wamid.ALERT.AYUSH' };
    },
  );
  assert.equal(partial.sent, true);
  assert.equal(partialSends.length, 2);
  assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
    wamid: 'wamid.CTWA.WA.PARTIAL',
    recipient: DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
  }))?.status, 'failed');
  assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
    wamid: 'wamid.CTWA.WA.PARTIAL',
    recipient: DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
  }))?.error, 'arun_failed');
  assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
    wamid: 'wamid.CTWA.WA.PARTIAL',
    recipient: DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER,
  }))?.status, 'sent');

  const retryPartial: string[] = [];
  const retried = await notifyArunOfCtwaLead(
    db as never,
    leadNotice('wamid.CTWA.WA.PARTIAL'),
    async (input) => {
      retryPartial.push(input.to);
      return { ok: true, messageId: 'wamid.ALERT.ARUN' };
    },
  );
  assert.equal(retried.sent, true);
  assert.deepEqual(retryPartial, [DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER]);
  assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
    wamid: 'wamid.CTWA.WA.PARTIAL',
    recipient: DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
  }))?.status, 'sent');

  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  const missingPhoneId = await notifyArunOfCtwaLead(db as never, leadNotice('wamid.CTWA.WA.NOPHONE'), sender);
  assert.equal(missingPhoneId.sent, false);
  assert.equal(missingPhoneId.skipped, 'missing_WHATSAPP_PHONE_NUMBER_ID');
  assert.equal(sends.length, 2);

  enableWhatsAppSendEnv();
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.META_SYSTEM_USER_TOKEN;
  const missingToken = await notifyArunOfCtwaLead(db as never, leadNotice('wamid.CTWA.WA.NOTOKEN'), sender);
  assert.equal(missingToken.sent, false);
  assert.equal(missingToken.skipped, 'missing_WHATSAPP_ACCESS_TOKEN');
  assert.equal(sends.length, 2);

  enableWhatsAppSendEnv();
  process.env.WHATSAPP_ENABLED = 'false';
  const disabled = await notifyArunOfCtwaLead(db as never, leadNotice('wamid.CTWA.WA.DISABLED'), sender);
  assert.equal(disabled.sent, false);
  assert.equal(disabled.skipped, 'whatsapp_disabled');
  assert.equal(sends.length, 2);

  enableWhatsAppSendEnv();
  process.env.ARUN_ALERT_WHATSAPP_NUMBER = 'not-a-number';
  const missingNumber = await notifyArunOfCtwaLead(db as never, leadNotice('wamid.CTWA.WA.NONUMBER'), sender);
  assert.equal(missingNumber.sent, false);
  assert.equal(missingNumber.skipped, 'missing_ARUN_ALERT_WHATSAPP_NUMBER');
  delete process.env.ARUN_ALERT_WHATSAPP_NUMBER;

  process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
  const slackPosts: string[] = [];
  const slackOk = async (input: { token: string; channel: string; text: string }) => {
    slackPosts.push(input.text);
    return { ok: true };
  };
  const slackFail = async () => ({ ok: false, error: 'channel_not_found' });

  const isolatedLead = leadNotice('wamid.CTWA.ISO.SLACKFAIL');
  const slackFailed = await notifyAyushOfCtwaLead(db as never, isolatedLead, slackFail);
  const waAfterSlackFail = await notifyArunOfCtwaLead(db as never, isolatedLead, sender);
  assert.equal(slackFailed.sent, false);
  assert.equal(waAfterSlackFail.sent, true);
  assert.equal(sends.length, 4);

  const waFailLead = leadNotice('wamid.CTWA.ISO.WAFAIL');
  const waFailed = await notifyArunOfCtwaLead(
    db as never,
    waFailLead,
    async () => ({ ok: false, error: 'whatsapp_down' }),
  );
  const slackAfterWaFail = await notifyAyushOfCtwaLead(db as never, waFailLead, slackOk);
  assert.equal(waFailed.sent, false);
  assert.equal(slackAfterWaFail.sent, true);
  assert.equal(slackPosts.length, 1);

  const mixedLead = leadNotice('wamid.CTWA.ISO.MIXED');
  const mixedWhatsApp = await notifyArunOfCtwaLead(
    db as never,
    mixedLead,
    async (input) => {
      if (input.to === DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER) return { ok: false, error: 'ayush_failed' };
      return { ok: true, messageId: 'wamid.ALERT.ARUN.MIXED' };
    },
  );
  const slackAfterMixed = await notifyAyushOfCtwaLead(db as never, mixedLead, slackOk);
  assert.equal(mixedWhatsApp.sent, true);
  assert.equal(mixedWhatsApp.results.find((row) => row.recipient === DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER)?.sent, true);
  assert.equal(mixedWhatsApp.results.find((row) => row.recipient === DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER)?.sent, false);
  assert.equal(slackAfterMixed.sent, true);
  assert.equal(slackPosts.length, 2);

  enableWhatsAppSendEnv();
  process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
  const originalFetch = globalThis.fetch;
  const graphSends: unknown[] = [];
  let slackCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('slack.com')) {
      slackCalls += 1;
      return jsonResponse({ ok: false, error: 'channel_not_found' });
    }
    if (url.includes('account_review_status')) {
      return jsonResponse(healthyWaba);
    }
    if (url.includes('/messages')) {
      graphSends.push(init?.body ? JSON.parse(String(init.body)) : null);
      return jsonResponse({ messages: [{ id: 'wamid.ALERT.PROCESS.1' }] });
    }
    return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
  }) as typeof fetch;

  try {
    const slackFailPayload = ctwaPayload('wamid.CTWA.PROCESS.SLACKFAIL');
    const slackFailAccepted = await acceptCloudWebhook(db as never, JSON.stringify(slackFailPayload), slackFailPayload);
    await processCloudWebhookEvent(db as never, slackFailAccepted.eventIds[0]);
    const slackFailSaved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.CTWA.PROCESS.SLACKFAIL' });
    assert.equal(slackFailSaved?.bodyText, 'Hi, is the 2 BHK still available?');
    const slackFailEvent = await db.collection('wa_webhook_events').findOne({ id: slackFailAccepted.eventIds[0] });
    assert.equal(slackFailEvent?.processingStatus, 'processed');
    assert.equal(slackCalls, 1);
    assert.equal(graphSends.length, 2);
    const sentBodies = graphSends as Array<{
      type?: string;
      to?: string;
      template?: { name?: string; language?: { code?: string }; components?: Array<{ type?: string; parameters?: Array<{ type?: string; text?: string }> }> };
    }>;
    assert.deepEqual(sentBodies.map((row) => row.to).sort(), [
      DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
      DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER,
    ].sort());
    for (const sentBody of sentBodies) {
      assert.equal(sentBody.type, 'template');
      assert.equal(sentBody.template?.name, DEFAULT_ARUN_ALERT_WHATSAPP_TEMPLATE);
      assert.equal(sentBody.template?.language?.code, 'en');
      assert.equal(sentBody.template?.components?.[0]?.type, 'body');
      assert.equal(sentBody.template?.components?.[0]?.parameters?.length, 5);
    }
    assert.equal(await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.PROCESS.SLACKFAIL' }), null);
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.SLACKFAIL',
      status: 'sent',
    }), 2);

    slackCalls = 0;
    graphSends.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('slack.com')) {
        slackCalls += 1;
        return jsonResponse({ ok: true });
      }
      if (url.includes('account_review_status')) {
        return jsonResponse(healthyWaba);
      }
      if (url.includes('/messages')) {
        graphSends.push(init?.body ? JSON.parse(String(init.body)) : null);
        return jsonResponse({ error: { message: 'template paused', code: 132015 } }, 400);
      }
      return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
    }) as typeof fetch;

    const waFailPayload = ctwaPayload('wamid.CTWA.PROCESS.WAFAIL');
    const waFailAccepted = await acceptCloudWebhook(db as never, JSON.stringify(waFailPayload), waFailPayload);
    await processCloudWebhookEvent(db as never, waFailAccepted.eventIds[0]);
    const waFailSaved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.CTWA.PROCESS.WAFAIL' });
    assert.equal(waFailSaved?.bodyText, 'Hi, is the 2 BHK still available?');
    const waFailEvent = await db.collection('wa_webhook_events').findOne({ id: waFailAccepted.eventIds[0] });
    assert.equal(waFailEvent?.processingStatus, 'processed');
    assert.equal(slackCalls, 1);
    assert.equal((await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.PROCESS.WAFAIL' }))?.status, 'sent');
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.WAFAIL',
      status: 'failed',
    }), 2);

    slackCalls = 0;
    graphSends.length = 0;
    let graphMessageCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('slack.com')) {
        slackCalls += 1;
        return jsonResponse({ ok: true });
      }
      if (url.includes('account_review_status')) {
        return jsonResponse(healthyWaba);
      }
      if (url.includes('/messages')) {
        graphMessageCalls += 1;
        graphSends.push(init?.body ? JSON.parse(String(init.body)) : null);
        return jsonResponse({ messages: [{ id: 'wamid.ALERT.RETRY.1' }] });
      }
      return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
    }) as typeof fetch;

    const retryPayload = ctwaPayload('wamid.CTWA.PROCESS.RETRY', {
      text: { body: 'Hi,\nplease share\tthe brochure.' },
    });
    const retryAccepted = await acceptCloudWebhook(db as never, JSON.stringify(retryPayload), retryPayload);
    await processCloudWebhookEvent(db as never, retryAccepted.eventIds[0]);
    await db.collection('wa_webhook_events').updateOne(
      { id: retryAccepted.eventIds[0] },
      { $set: { processingStatus: 'failed' } },
    );
    await processCloudWebhookEvent(db as never, retryAccepted.eventIds[0]);
    assert.equal(slackCalls, 1);
    assert.equal(graphMessageCalls, 2);
    const retryBody = graphSends[0] as { template?: { components?: Array<{ parameters?: Array<{ text?: string }> }> } };
    assert.equal(retryBody.template?.components?.[0]?.parameters?.[3]?.text, 'Hi, please share the brochure.');
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.RETRY',
      status: 'sent',
    }), 2);

    clearAlertEnv();
    const missingPayload = ctwaPayload('wamid.CTWA.PROCESS.NOCONFIG');
    const missingAccepted = await acceptCloudWebhook(db as never, JSON.stringify(missingPayload), missingPayload);
    await processCloudWebhookEvent(db as never, missingAccepted.eventIds[0]);
    const missingSaved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.CTWA.PROCESS.NOCONFIG' });
    assert.equal(missingSaved?.bodyText, 'Hi, is the 2 BHK still available?');
    const missingEvent = await db.collection('wa_webhook_events').findOne({ id: missingAccepted.eventIds[0] });
    assert.equal(missingEvent?.processingStatus, 'processed');
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.NOCONFIG',
      status: 'skipped',
    }), 2);

    enableWhatsAppSendEnv();
    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
    process.env.ARUN_ALERT_WHATSAPP_NUMBER = '919867525258,919820976076';
    await pauseWhatsAppSending(db as never, 'WhatsApp account restricted (131031)');
    await db.collection('ops_settings').updateOne(
      { id: 'wa_send_policy' },
      { $set: { paused: true, reason: 'WhatsApp account restricted (131031)' } },
    );
    const pausedDecision = await getWhatsAppSendDecision(db as never, async () => ({ snapshot: {
      accountReviewStatus: 'APPROVED',
      businessVerificationStatus: 'verified',
      canSendMessage: 'AVAILABLE',
      phoneStatus: null,
      errors: [],
    }, error: null }));
    assert.equal(pausedDecision.blocked, true);
    assert.equal(pausedDecision.localPause, true);

    slackCalls = 0;
    graphSends.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('slack.com')) {
        slackCalls += 1;
        return jsonResponse({ ok: true });
      }
      if (url.includes('account_review_status')) {
        return jsonResponse(healthyWaba);
      }
      if (url.includes('/messages')) {
        graphSends.push(init?.body ? JSON.parse(String(init.body)) : null);
        return jsonResponse({ messages: [{ id: 'wamid.ALERT.PAUSED.1' }] });
      }
      return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
    }) as typeof fetch;

    let campaignBlocked = false;
    try {
      await sendTemplate('919800011122', 'lead_welcome', 'en');
    } catch (error) {
      campaignBlocked = error instanceof Error && /paused|restricted/i.test(error.message);
    }
    assert.equal(campaignBlocked, true);

    const pausedPayload = ctwaPayload('wamid.CTWA.PROCESS.PAUSED');
    const pausedAccepted = await acceptCloudWebhook(db as never, JSON.stringify(pausedPayload), pausedPayload);
    await processCloudWebhookEvent(db as never, pausedAccepted.eventIds[0]);
    assert.equal(slackCalls, 1);
    assert.equal((await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.PROCESS.PAUSED' }))?.status, 'sent');
    assert.equal(graphSends.length, 2);
    assert.deepEqual((graphSends as Array<{ to?: string }>).map((row) => row.to).sort(), [
      '919867525258',
      '919820976076',
    ].sort());
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.PAUSED',
      status: 'sent',
    }), 2);

    slackCalls = 0;
    graphSends.length = 0;
    const slackTexts: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('slack.com')) {
        slackCalls += 1;
        const body = init?.body ? JSON.parse(String(init.body)) as { text?: string } : {};
        slackTexts.push(String(body.text || ''));
        return jsonResponse({ ok: true });
      }
      if (url.includes('account_review_status')) {
        return jsonResponse(healthyWaba);
      }
      if (url.includes('/messages')) {
        graphSends.push(init?.body ? JSON.parse(String(init.body)) : null);
        return jsonResponse({ messages: [{ id: 'wamid.ALERT.FALLBACK.1' }] });
      }
      return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
    }) as typeof fetch;

    const fallbackPayload = {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: '919821289544', profile: { name: 'Shailaja' } }],
            messages: [{
              from: '919821289544',
              id: 'wamid.CTWA.PROCESS.FALLBACK',
              timestamp: '1734768000',
              type: 'text',
              text: { body: 'Hello! Can I get more info on this?' },
            }],
          },
        }],
      }],
    };
    const fallbackAccepted = await acceptCloudWebhook(db as never, JSON.stringify(fallbackPayload), fallbackPayload);
    await processCloudWebhookEvent(db as never, fallbackAccepted.eventIds[0]);
    assert.equal(slackCalls, 1);
    assert.match(slackTexts[0] || '', /Direct \/ Meta Ad \(ad details not attached\)/);
    assert.equal((await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.PROCESS.FALLBACK' }))?.status, 'sent');
    assert.equal(graphSends.length, 2);
    const fallbackBody = graphSends[0] as { template?: { components?: Array<{ parameters?: Array<{ text?: string }> }> } };
    assert.equal(fallbackBody.template?.components?.[0]?.parameters?.[2]?.text, CTWA_FALLBACK_AD_LABEL);
    assert.equal(fallbackBody.template?.components?.[0]?.parameters?.[3]?.text, 'Hello! Can I get more info on this?');
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.FALLBACK',
      status: 'sent',
    }), 2);
    const fallbackSaved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.CTWA.PROCESS.FALLBACK' });
    assert.equal(fallbackSaved?.referral, undefined);

    slackCalls = 0;
    graphSends.length = 0;
    await db.collection('wa_conversations').insertOne({
      id: 'conv-campaign-reply',
      businessWaNumber: '1307101749164145',
      normalizedPhone: '9811156800',
      customerWaE164: '919811156800',
      providerCustomerId: '919811156800',
      matchStatus: 'unmatched',
      lastOutboundAt: '2026-12-20T10:00:00.000Z',
      lastInboundAt: null,
      unreadCount: 0,
    });
    await db.collection('wa_messages').insertOne({
      id: 'msg-campaign-out',
      conversationId: 'conv-campaign-reply',
      providerMessageId: 'wamid.CAMPAIGN.OUT.1',
      direction: 'outbound',
      messageType: 'template',
      bodyText: 'Hi, thanks for your enquiry',
      status: 'delivered',
      normalizedPhone: '9811156800',
    });
    const campaignReplyPayload = {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: '919811156800', profile: { name: 'Campaign Reply' } }],
            messages: [{
              from: '919811156800',
              id: 'wamid.CTWA.PROCESS.CAMPAIGN.REPLY',
              timestamp: '1734768000',
              type: 'text',
              text: { body: 'Not Required' },
            }],
          },
        }],
      }],
    };
    const campaignAccepted = await acceptCloudWebhook(db as never, JSON.stringify(campaignReplyPayload), campaignReplyPayload);
    await processCloudWebhookEvent(db as never, campaignAccepted.eventIds[0]);
    assert.equal(slackCalls, 0);
    assert.equal(graphSends.length, 0);
    assert.equal(await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.PROCESS.CAMPAIGN.REPLY' }), null);
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.CAMPAIGN.REPLY',
    }), 0);

    slackCalls = 0;
    graphSends.length = 0;
    slackTexts.length = 0;
    await db.collection('wa_conversations').insertOne({
      id: 'conv-prior-outbound-ctwa',
      businessWaNumber: '1307101749164145',
      normalizedPhone: '9820123456',
      customerWaE164: '919820123456',
      providerCustomerId: '919820123456',
      matchStatus: 'unmatched',
      lastOutboundAt: '2026-12-18T09:00:00.000Z',
      lastInboundAt: '2026-12-18T09:05:00.000Z',
      unreadCount: 0,
    });
    await db.collection('wa_messages').insertOne({
      id: 'msg-prior-campaign-out',
      conversationId: 'conv-prior-outbound-ctwa',
      providerMessageId: 'wamid.PRIOR.CAMPAIGN.OUT.1',
      direction: 'outbound',
      messageType: 'template',
      bodyText: 'Hi, this is CraftSquare regarding your Oberoi listing',
      status: 'delivered',
      normalizedPhone: '9820123456',
    });
    await db.collection('wa_messages').insertOne({
      id: 'msg-prior-campaign-in',
      conversationId: 'conv-prior-outbound-ctwa',
      providerMessageId: 'wamid.PRIOR.CAMPAIGN.IN.1',
      direction: 'inbound',
      messageType: 'text',
      bodyText: 'Yes',
      status: 'received',
      normalizedPhone: '9820123456',
    });
    const priorGreetingPayload = {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: '919820123456', profile: { name: 'Oberoi Owner' } }],
            messages: [{
              from: '919820123456',
              id: 'wamid.CTWA.PROCESS.PRIOR.GREETING',
              timestamp: '1734768000',
              type: 'text',
              text: { body: '  hello!   can i get more info on this?  ' },
            }],
          },
        }],
      }],
    };
    const priorGreetingAccepted = await acceptCloudWebhook(
      db as never,
      JSON.stringify(priorGreetingPayload),
      priorGreetingPayload,
    );
    await processCloudWebhookEvent(db as never, priorGreetingAccepted.eventIds[0]);
    assert.equal(slackCalls, 1);
    assert.match(slackTexts[0] || '', /Direct \/ Meta Ad \(ad details not attached\)/);
    assert.equal((await db.collection('wa_ctwa_slack_dms').findOne({
      wamid: 'wamid.CTWA.PROCESS.PRIOR.GREETING',
    }))?.status, 'sent');
    assert.equal(graphSends.length, 2);
    const priorGreetingBody = graphSends[0] as { template?: { components?: Array<{ parameters?: Array<{ text?: string }> }> } };
    assert.equal(priorGreetingBody.template?.components?.[0]?.parameters?.[2]?.text, CTWA_FALLBACK_AD_LABEL);
    assert.equal(priorGreetingBody.template?.components?.[0]?.parameters?.[3]?.text, 'hello! can i get more info on this?');
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.PRIOR.GREETING',
      status: 'sent',
    }), 2);
    const priorGreetingSaved = await db.collection('wa_messages').findOne({
      providerMessageId: 'wamid.CTWA.PROCESS.PRIOR.GREETING',
    });
    assert.equal(priorGreetingSaved?.referral, undefined);

    slackCalls = 0;
    graphSends.length = 0;
    await db.collection('wa_webhook_events').updateOne(
      { id: priorGreetingAccepted.eventIds[0] },
      { $set: { processingStatus: 'failed' } },
    );
    await processCloudWebhookEvent(db as never, priorGreetingAccepted.eventIds[0]);
    assert.equal(slackCalls, 0);
    assert.equal(graphSends.length, 0);
    assert.equal(await db.collection('wa_ctwa_arun_alerts').countDocuments({
      wamid: 'wamid.CTWA.PROCESS.PRIOR.GREETING',
      status: 'sent',
    }), 2);

    slackCalls = 0;
    graphSends.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('slack.com')) {
        slackCalls += 1;
        return jsonResponse({ ok: true });
      }
      if (url.includes('account_review_status')) {
        return jsonResponse(healthyWaba);
      }
      if (url.includes('/messages')) {
        const body = init?.body ? JSON.parse(String(init.body)) as { to?: string } : {};
        graphSends.push(body);
        if (body.to === '919867525258') {
          return jsonResponse({ error: { message: 'template paused', code: 132015 } }, 400);
        }
        return jsonResponse({ messages: [{ id: 'wamid.ALERT.PARTIAL.PROCESS' }] });
      }
      return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
    }) as typeof fetch;
    const partialProcessPayload = ctwaPayload('wamid.CTWA.PROCESS.PARTIALFAIL');
    const partialProcessAccepted = await acceptCloudWebhook(
      db as never,
      JSON.stringify(partialProcessPayload),
      partialProcessPayload,
    );
    await processCloudWebhookEvent(db as never, partialProcessAccepted.eventIds[0]);
    assert.equal(slackCalls, 1);
    assert.equal((await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.PROCESS.PARTIALFAIL' }))?.status, 'sent');
    assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
      wamid: 'wamid.CTWA.PROCESS.PARTIALFAIL',
      recipient: '919867525258',
    }))?.status, 'failed');
    assert.equal((await db.collection('wa_ctwa_arun_alerts').findOne({
      wamid: 'wamid.CTWA.PROCESS.PARTIALFAIL',
      recipient: '919820976076',
    }))?.status, 'sent');
  } finally {
    globalThis.fetch = originalFetch;
    clearAlertEnv();
  }

  console.log('ctwa-whatsapp-alert: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
