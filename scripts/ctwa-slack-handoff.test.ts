/**
 * Click-to-WhatsApp referral persistence and Slack DM handoff.
 * Run: npx tsx scripts/ctwa-slack-handoff.test.ts
 */
import assert from 'node:assert/strict';
import { acceptCloudWebhook, processCloudWebhookEvent } from '../lib/whatsapp-cloud/process-event';
import { extractCtwaReferral } from '../lib/whatsapp-cloud/referral';
import { isCtwaPrefillGreeting } from '../lib/whatsapp-cloud/ctwa-lead';
import {
  DEFAULT_SLACK_AYUSH_CHANNEL_ID,
  formatCtwaSlackMessage,
  formatIstTimestamp,
  notifyAyushOfCtwaLead,
  stripBrokerageWording,
} from '../lib/whatsapp-cloud/ctwa-slack';
import { extractWhatsAppEnquiries } from '../lib/ops/growth/capture/parse';
import { captureWhatsAppEnquiries } from '../lib/ops/growth/capture/store';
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
            text: { body: 'Hi, is the 2 BHK still available? No brokerage please.' },
            referral,
            ...extra,
          }],
        },
      }],
    }],
  };
}

async function main() {
  assert.equal(extractCtwaReferral({ text: { body: 'hi' } }), null);
  assert.deepEqual(extractCtwaReferral({ referral }), referral);
  assert.equal(extractCtwaReferral({ referral: {} }), null);
  assert.equal(isCtwaPrefillGreeting('Hello! Can I get more info on this?'), true);
  assert.equal(isCtwaPrefillGreeting(' hello!  can i get more info on this? '), true);
  assert.equal(isCtwaPrefillGreeting('Not Required'), false);

  const formatted = formatCtwaSlackMessage({
    wamid: 'wamid.CTWA.1',
    phone: '919811122233',
    profileName: 'Priya Shah',
    messageText: 'Hi, is the 2 BHK still available? No brokerage please.',
    messageType: 'text',
    referral,
    timestamp: '2024-12-21T08:00:00.000Z',
  });
  assert.match(formatted, /New Click-to-WhatsApp lead/);
  assert.match(formatted, /\+919811122233/);
  assert.match(formatted, /Priya Shah/);
  assert.match(formatted, /Hi, is the 2 BHK still available\?/);
  assert.match(formatted, /2 BHK in Andheri/);
  assert.match(formatted, /120212345678901234/);
  assert.match(formatted, /https:\/\/fb.me\/ad-click/);
  assert.match(formatted, /IST/);
  assert.equal(/no brokerage|zero brokerage/i.test(formatted), false);
  assert.equal(formatted.includes('Ayush'), false);
  assert.equal(stripBrokerageWording('Zero-brokerage homes'), 'homes');
  assert.match(formatIstTimestamp('2024-12-21T08:00:00.000Z'), /2024/);
  assert.match(formatIstTimestamp('2024-12-21T08:00:00.000Z'), /IST$/);
  assert.match(formatIstTimestamp('2024-12-21T08:00:00.000Z'), /1[:.]30/);

  const db = createMemoryDb();
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_AYUSH_CHANNEL_ID;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_ENABLED;
  delete process.env.META_SYSTEM_USER_TOKEN;

  const payload = ctwaPayload('wamid.CTWA.1');
  const accepted = await acceptCloudWebhook(db as never, JSON.stringify(payload), payload);
  await processCloudWebhookEvent(db as never, accepted.eventIds[0]);
  const saved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.CTWA.1' });
  assert.equal(saved?.bodyText, 'Hi, is the 2 BHK still available? No brokerage please.');
  assert.deepEqual(saved?.referral, referral);
  assert.deepEqual(saved?.rawMessage?.referral, referral);
  const event = await db.collection('wa_webhook_events').findOne({ id: accepted.eventIds[0] });
  assert.equal(event?.processingStatus, 'processed');
  assert.equal(await db.collection('wa_ctwa_slack_dms').countDocuments({}), 0);

  const plain = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        field: 'messages',
        value: {
          messages: [{
            from: '919811122233',
            id: 'wamid.PLAIN.1',
            timestamp: '1734768000',
            type: 'text',
            text: { body: 'hello' },
          }],
        },
      }],
    }],
  };
  const plainAccepted = await acceptCloudWebhook(db as never, JSON.stringify(plain), plain);
  await processCloudWebhookEvent(db as never, plainAccepted.eventIds[0]);
  const plainSaved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.PLAIN.1' });
  assert.equal(plainSaved?.referral, undefined);

  const enquiries = extractWhatsAppEnquiries(payload);
  assert.equal(enquiries[0].adId, referral.source_id);
  assert.equal(enquiries[0].referral?.headline, referral.headline);
  const captured = await captureWhatsAppEnquiries(db as never, payload, false);
  assert.equal(captured.accepted, 1);
  const lead = await db.collection('ops_growth_inbox_events').findOne({ externalId: 'wamid.CTWA.1' });
  assert.equal(lead?.adId, referral.source_id);
  assert.equal(lead?.answers?.headline, referral.headline);
  assert.equal(lead?.answers?.source_url, referral.source_url);
  assert.equal(lead?.answers?.ctwa_clid, referral.ctwa_clid);

  process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
  const posts: Array<{ token: string; channel: string; text: string }> = [];
  const poster = async (input: { token: string; channel: string; text: string }) => {
    posts.push(input);
    return { ok: true };
  };
  const leadNotice = {
    wamid: 'wamid.CTWA.SLACK.1',
    phone: '919811122233',
    profileName: 'Priya Shah',
    messageText: 'Interested in a visit',
    messageType: 'text',
    referral,
    timestamp: '2024-12-21T08:00:00.000Z',
  };
  const first = await notifyAyushOfCtwaLead(db as never, leadNotice, poster);
  assert.equal(first.sent, true);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].token, 'xoxb-test-token');
  assert.equal(posts[0].channel, DEFAULT_SLACK_AYUSH_CHANNEL_ID);
  assert.match(posts[0].text, /Priya Shah/);
  const second = await notifyAyushOfCtwaLead(db as never, leadNotice, poster);
  assert.equal(second.sent, false);
  assert.equal(second.skipped, 'duplicate');
  assert.equal(posts.length, 1);

  process.env.SLACK_AYUSH_CHANNEL_ID = 'DTESTCHANNEL';
  const custom = await notifyAyushOfCtwaLead(db as never, { ...leadNotice, wamid: 'wamid.CTWA.SLACK.2' }, poster);
  assert.equal(custom.sent, true);
  assert.equal(posts[1].channel, 'DTESTCHANNEL');

  const failing = await notifyAyushOfCtwaLead(
    db as never,
    { ...leadNotice, wamid: 'wamid.CTWA.SLACK.FAIL' },
    async () => ({ ok: false, error: 'channel_not_found' }),
  );
  assert.equal(failing.sent, false);
  assert.equal(await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.SLACK.FAIL' }), null);

  delete process.env.SLACK_BOT_TOKEN;
  const missing = await notifyAyushOfCtwaLead(db as never, { ...leadNotice, wamid: 'wamid.CTWA.SLACK.NOTOKEN' }, poster);
  assert.equal(missing.sent, false);
  assert.equal(missing.skipped, 'missing_SLACK_BOT_TOKEN');
  assert.equal(posts.length, 2);

  const retryPayload = ctwaPayload('wamid.CTWA.RETRY');
  process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    const retryAccepted = await acceptCloudWebhook(db as never, JSON.stringify(retryPayload), retryPayload);
    await processCloudWebhookEvent(db as never, retryAccepted.eventIds[0]);
    await db.collection('wa_webhook_events').updateOne(
      { id: retryAccepted.eventIds[0] },
      { $set: { processingStatus: 'failed' } },
    );
    await processCloudWebhookEvent(db as never, retryAccepted.eventIds[0]);
    const retrySaved = await db.collection('wa_messages').findOne({ providerMessageId: 'wamid.CTWA.RETRY' });
    assert.deepEqual(retrySaved?.referral, referral);
    assert.equal(fetchCalls, 1);
    const dm = await db.collection('wa_ctwa_slack_dms').findOne({ wamid: 'wamid.CTWA.RETRY' });
    assert.equal(dm?.status, 'sent');

    await db.collection('wa_conversations').insertOne({
      id: 'conv-slack-prior-outbound',
      businessWaNumber: 'whatsapp_cloud',
      normalizedPhone: '9820765432',
      customerWaE164: '919820765432',
      providerCustomerId: '919820765432',
      matchStatus: 'unmatched',
      lastOutboundAt: '2026-12-18T09:00:00.000Z',
      lastInboundAt: '2026-12-18T09:05:00.000Z',
      unreadCount: 0,
    });
    await db.collection('wa_messages').insertOne({
      id: 'msg-slack-prior-out',
      conversationId: 'conv-slack-prior-outbound',
      providerMessageId: 'wamid.SLACK.PRIOR.OUT.1',
      direction: 'outbound',
      messageType: 'template',
      bodyText: 'Oberoi owner campaign',
      status: 'delivered',
      normalizedPhone: '9820765432',
    });
    await db.collection('wa_messages').insertOne({
      id: 'msg-slack-prior-in',
      conversationId: 'conv-slack-prior-outbound',
      providerMessageId: 'wamid.SLACK.PRIOR.IN.1',
      direction: 'inbound',
      messageType: 'text',
      bodyText: 'Not Required',
      status: 'received',
      normalizedPhone: '9820765432',
    });
    const priorGreeting = {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: '919820765432', profile: { name: 'Prior Owner' } }],
            messages: [{
              from: '919820765432',
              id: 'wamid.CTWA.SLACK.PRIOR.GREETING',
              timestamp: '1734768000',
              type: 'text',
              text: { body: 'Hello! Can I get more info on this?' },
            }],
          },
        }],
      }],
    };
    fetchCalls = 0;
    const priorAccepted = await acceptCloudWebhook(db as never, JSON.stringify(priorGreeting), priorGreeting);
    await processCloudWebhookEvent(db as never, priorAccepted.eventIds[0]);
    assert.equal(fetchCalls, 1);
    assert.equal((await db.collection('wa_ctwa_slack_dms').findOne({
      wamid: 'wamid.CTWA.SLACK.PRIOR.GREETING',
    }))?.status, 'sent');

    const campaignReply = {
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: '919820765432', profile: { name: 'Prior Owner' } }],
            messages: [{
              from: '919820765432',
              id: 'wamid.CTWA.SLACK.PRIOR.REPLY',
              timestamp: '1734768060',
              type: 'text',
              text: { body: 'Not Required' },
            }],
          },
        }],
      }],
    };
    fetchCalls = 0;
    const replyAccepted = await acceptCloudWebhook(db as never, JSON.stringify(campaignReply), campaignReply);
    await processCloudWebhookEvent(db as never, replyAccepted.eventIds[0]);
    assert.equal(fetchCalls, 0);
    assert.equal(await db.collection('wa_ctwa_slack_dms').findOne({
      wamid: 'wamid.CTWA.SLACK.PRIOR.REPLY',
    }), null);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.SLACK_BOT_TOKEN;
    delete process.env.SLACK_AYUSH_CHANNEL_ID;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_ENABLED;
    delete process.env.META_SYSTEM_USER_TOKEN;
  }

  console.log('ctwa-slack-handoff: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
