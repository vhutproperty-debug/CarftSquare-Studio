/**
 * WhatsApp inbox contact names, projects, and the outreach import.
 * Run: yarn test:wa-inbox-contacts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Db } from 'mongodb';
import { NextRequest } from 'next/server';
import { POST as importContacts } from '../app/api/ops/whatsapp/contacts/import/route';
import { ROLES } from '../lib/auth/rbac/roles';
import { navHrefVisible } from '../lib/ops/os/nav';
import { WHATSAPP_CONTACT_CSV_COLUMNS } from '../lib/ops/whatsapp-contacts/columns';
import { parseInboxPhone } from '../lib/ops/whatsapp-contacts/phone';
import { rowsFromCsv } from '../lib/ops/whatsapp-contacts/parse';
import { importWhatsAppContacts } from '../lib/ops/whatsapp-contacts/store';
import { WA_INBOX_CONTACTS_COLLECTION } from '../lib/ops/whatsapp-contacts/types';
import {
  getWaConversationMetrics,
  listWaConversations,
  mergeInboxProjects,
} from '../lib/whatsapp-cloud/conversation-query';
import { rememberConversationProfileName } from '../lib/whatsapp-cloud/conversation-store';
import { inboxRowSubtitle } from '../lib/whatsapp-cloud/inbox-row';
import { whatsAppProfileName } from '../lib/whatsapp-cloud/profile-name';
import { isOpsWhatsAppContactImportPath, middleware } from '../middleware.js';
import { createMemoryDb } from './lib/memory-db';

const ALPANA_PHONE = '+91 99208 32421';
const ALPANA_KEY = '9920832421';

function conversation(id: string, phone: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    provider: 'whatsapp_cloud',
    providerCustomerId: `91${phone}`,
    customerWaE164: `+91${phone}`,
    normalizedPhone: phone,
    businessWaNumber: 'line-1',
    matchStatus: 'unmatched',
    primaryLink: null,
    candidateLinks: [],
    lastMessageAt: '2026-11-20T12:00:00.000Z',
    lastInboundAt: null,
    lastOutboundAt: null,
    unreadCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
    ...extra,
  };
}

function request(path: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) {
  return new NextRequest(new URL(path, 'https://craftsquare.co.in'), init);
}

async function main() {
  const phone = parseInboxPhone(ALPANA_PHONE);
  assert.equal(phone?.normalizedPhone, ALPANA_KEY);
  assert.equal(phone?.threadPhone, ALPANA_KEY);
  assert.equal(phone?.phoneE164, `+91${ALPANA_KEY}`);
  assert.equal(parseInboxPhone('919920832421')?.normalizedPhone, ALPANA_KEY);
  assert.equal(WHATSAPP_CONTACT_CSV_COLUMNS.join(','), 'Name,Phone,Project,Unit,Source,Campaign,Role,Notes');

  const db = createMemoryDb() as unknown as Db;
  await db.collection(WA_INBOX_CONTACTS_COLLECTION).insertOne({
    id: 'keep',
    name: 'Alpana Mahapatra',
    normalizedPhone: ALPANA_KEY,
    threadPhone: ALPANA_KEY,
    phoneE164: `+91${ALPANA_KEY}`,
    project: 'Transcon Triumph',
    projectKey: 'transcon triumph',
    unit: 'A-1204',
    source: 'meta',
    campaign: 'nov',
    role: 'Primary',
    notes: 'Owner',
    keepMe: 'yes',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    createdBy: 'seed',
    updatedBy: 'seed',
  });

  const csv = rowsFromCsv([
    'Name,Phone,Project,Unit,Source,Campaign,Role,Notes',
    'Alpana Mahapatra,+91 99208 32421,Transcon Triumph,,meta,nov,Primary,',
    'Alpana Mahapatra,9920832421,72 West,B-2,referral,,Additional,Second home',
    'Nobody,123,Transcon Triumph,Z-1,,,,',
    'Blank Name,,Transcon Triumph,,,,,',
  ].join('\n'));
  const first = await importWhatsAppContacts(db, csv, 'tester');
  assert.equal(first.imported, 1);
  assert.equal(first.updated, 0);
  assert.equal(first.skipped, 3);
  const kept = await db.collection(WA_INBOX_CONTACTS_COLLECTION).findOne({ projectKey: 'transcon triumph' });
  assert.equal(kept?.keepMe, 'yes');
  assert.equal(kept?.unit, 'A-1204');
  assert.equal(kept?.notes, 'Owner');
  assert.equal(await db.collection(WA_INBOX_CONTACTS_COLLECTION).countDocuments({ normalizedPhone: ALPANA_KEY }), 2);

  const second = await importWhatsAppContacts(db, [{
    name: 'Alpana M.',
    phone: '919920832421',
    project: 'Transcon Triumph',
    notes: '',
    unit: '',
    role: '',
  }], 'tester');
  assert.equal(second.imported, 0);
  assert.equal(second.updated, 1);
  assert.equal(second.skipped, 0);
  const renamed = await db.collection(WA_INBOX_CONTACTS_COLLECTION).findOne({ projectKey: 'transcon triumph' });
  assert.equal(renamed?.name, 'Alpana M.');
  assert.equal(renamed?.unit, 'A-1204');
  assert.equal(renamed?.notes, 'Owner');
  assert.equal(renamed?.role, 'Primary');
  assert.equal(renamed?.keepMe, 'yes');

  const same = await importWhatsAppContacts(db, [{
    Name: 'Alpana M.',
    Phone: ALPANA_PHONE,
    Project: 'Transcon Triumph',
  }], 'tester');
  assert.equal(same.imported, 0);
  assert.equal(same.updated, 0);
  assert.equal(same.skipped, 1);
  assert.equal(await db.collection(WA_INBOX_CONTACTS_COLLECTION).countDocuments({}), 2);

  await db.collection('wa_conversations').insertMany([
    conversation('alpana', ALPANA_KEY, { unreadCount: 2, repliedAfterTemplate: true }),
    conversation('crm', '9811111111', {
      matchStatus: 'matched',
      primaryLink: {
        entityType: 'ops_supply_record',
        entityId: 'supply-1',
        matchField: 'normalizedOwnerMobile',
        confidence: 'exact',
        label: 'Nina Kapoor',
        personKey: 'supply:supply-1',
      },
    }),
    conversation('plain', '9822222222', { profileName: 'WhatsApp Asha' }),
    conversation('hidden-one', '9833333333', { hidden: true, matchStatus: 'matched' }),
  ]);

  const contacts = db.collection(WA_INBOX_CONTACTS_COLLECTION);
  const originalFind = contacts.find.bind(contacts);
  const contactQueries: unknown[] = [];
  contacts.find = ((query?: unknown, opts?: unknown) => {
    contactQueries.push(query);
    return originalFind(query, opts);
  }) as typeof contacts.find;

  const listed = await listWaConversations(db, {});
  assert.equal(contactQueries.length, 1);
  const lookup = contactQueries[0] as { $or?: Array<{ normalizedPhone?: { $in?: string[] } }> };
  const lookupPhones = lookup.$or?.[0]?.normalizedPhone?.$in || [];
  assert.ok(lookupPhones.includes(ALPANA_KEY));
  assert.ok(lookupPhones.includes('9811111111'));
  assert.ok(lookupPhones.includes('9822222222'));

  const alpana = listed.find((row) => row.id === 'alpana');
  assert.equal(alpana?.inbox.displayName, 'Alpana M.');
  assert.equal(alpana?.inbox.displayProject, 'Transcon Triumph · 72 West');
  assert.equal(alpana?.inbox.phoneLabel, '+91 99208 32421');
  assert.equal(alpana?.inbox.unit, 'A-1204, B-2');
  assert.equal(
    inboxRowSubtitle({
      project: alpana?.inbox.displayProject,
      unit: alpana?.inbox.unit,
      phone: alpana?.inbox.phoneLabel,
    }),
    'Transcon Triumph · 72 West · A-1204, B-2 · +91 99208 32421',
  );
  assert.equal(
    inboxRowSubtitle({ project: 'Transcon Triumph', unit: 'A-1605', phone: '+91 99208 32421' }),
    'Transcon Triumph · A-1605 · +91 99208 32421',
  );
  assert.equal(
    inboxRowSubtitle({ project: 'Transcon Triumph', unit: 'A-1605, B-201', phone: '+91 99208 32421' }),
    'Transcon Triumph · A-1605, B-201 · +91 99208 32421',
  );
  assert.equal(alpana?.inbox.contactMatched, true);
  assert.equal(alpana?.inbox.nameSource, 'contact');
  assert.equal(alpana?.inbox.displayName.includes('A-1204'), false);
  assert.equal(alpana?.inbox.displayProject.includes('A-1204'), false);

  const crm = listed.find((row) => row.id === 'crm');
  assert.equal(crm?.inbox.displayName, 'Nina Kapoor');
  assert.equal(crm?.inbox.nameSource, 'record');
  assert.equal(crm?.inbox.contactMatched, false);

  const plain = listed.find((row) => row.id === 'plain');
  assert.equal(plain?.inbox.displayName, 'WhatsApp Asha');
  assert.equal(plain?.inbox.nameSource, 'profile');
  assert.equal(listed.some((row) => row.id === 'hidden-one'), false);

  const transcon = await listWaConversations(db, { project: 'Transcon Triumph' });
  assert.deepEqual(transcon.map((row) => row.id), ['alpana']);
  assert.equal(transcon[0]?.inbox.displayProject.startsWith('Transcon Triumph'), true);

  const matched = await listWaConversations(db, { matchStatus: 'matched' });
  assert.deepEqual(matched.map((row) => row.id).sort(), ['alpana', 'crm']);
  const unmatched = await listWaConversations(db, { matchStatus: 'unmatched' });
  assert.deepEqual(unmatched.map((row) => row.id).sort(), ['alpana', 'plain']);
  const replied = await listWaConversations(db, { repliedOnly: true });
  assert.deepEqual(replied.map((row) => row.id), ['alpana']);
  const unread = await listWaConversations(db, { unreadOnly: true });
  assert.deepEqual(unread.map((row) => row.id), ['alpana']);
  const byName = await listWaConversations(db, { search: 'Alpana' });
  assert.deepEqual(byName.map((row) => row.id), ['alpana']);
  const byUnit = await listWaConversations(db, { search: 'A-1204' });
  assert.deepEqual(byUnit.map((row) => row.id), ['alpana']);
  const byUnitCase = await listWaConversations(db, { search: 'a-1204' });
  assert.deepEqual(byUnitCase.map((row) => row.id), ['alpana']);

  const metrics = await getWaConversationMetrics(db);
  assert.equal(metrics.total, 3);
  assert.equal(metrics.unmatched, 2);
  assert.equal(metrics.matched, 2);
  assert.equal(metrics.replied, 1);
  assert.equal(metrics.unread, 1);

  assert.deepEqual(
    mergeInboxProjects(['Transcon Triumph', ''], ['72 West', 'Transcon Triumph']),
    ['72 West', 'Transcon Triumph'],
  );

  await rememberConversationProfileName(db, 'plain', '   ');
  assert.equal((await db.collection('wa_conversations').findOne({ id: 'plain' }))?.profileName, 'WhatsApp Asha');
  await rememberConversationProfileName(db, 'plain', 'WhatsApp Asha');
  await rememberConversationProfileName(db, 'crm', 'Profile Nina');
  const crmDoc = await db.collection('wa_conversations').findOne({ id: 'crm' });
  assert.equal(crmDoc?.profileName, 'Profile Nina');
  assert.equal(crmDoc?.matchStatus, 'matched');
  assert.equal(whatsAppProfileName({
    value: { contacts: [{ wa_id: '919920832421', profile: { name: 'Alpana Mahapatra' } }] },
  }), 'Alpana Mahapatra');
  assert.equal(whatsAppProfileName({ value: { messages: [] } }), '');

  assert.equal(navHrefVisible(ROLES.SUPER_ADMIN, '/ops/whatsapp/import'), true);
  assert.equal(navHrefVisible(ROLES.ADMIN, '/ops/whatsapp/import'), true);
  assert.equal(navHrefVisible(ROLES.OPS_EXEC, '/ops/whatsapp/import'), false);
  assert.equal(navHrefVisible(null, '/ops/whatsapp/import'), false);
  assert.equal(navHrefVisible(ROLES.OPS_EXEC, '/ops/whatsapp'), false);

  assert.equal(isOpsWhatsAppContactImportPath('/api/ops/whatsapp/contacts/import', 'POST'), true);
  assert.equal(isOpsWhatsAppContactImportPath('/api/ops/whatsapp/contacts/import/', 'POST'), true);
  assert.equal(isOpsWhatsAppContactImportPath('/api/ops/whatsapp/contacts/import', 'GET'), false);
  assert.equal(isOpsWhatsAppContactImportPath('/api/ops/whatsapp/contacts/upload', 'POST'), false);

  const open = await middleware(request('/api/ops/whatsapp/contacts/import', { method: 'POST' }));
  assert.notEqual(open.status, 401);
  assert.equal(open.headers.get('x-middleware-next'), '1');
  const blockedGet = await middleware(request('/api/ops/whatsapp/contacts/import', { method: 'GET' }));
  assert.equal(blockedGet.status, 401);
  const blockedUpload = await middleware(request('/api/ops/whatsapp/contacts/upload', { method: 'POST' }));
  assert.equal(blockedUpload.status, 401);

  const previousToken = process.env.OPS_API_TOKEN;
  process.env.OPS_API_TOKEN = 'inbox-contact-token';
  try {
    const missing = await importContacts(new Request('https://craftsquare.co.in/api/ops/whatsapp/contacts/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"rows":[]}',
    }));
    assert.equal(missing.status, 401);
    const wrong = await importContacts(new Request('https://craftsquare.co.in/api/ops/whatsapp/contacts/import', {
      method: 'POST',
      headers: { authorization: 'Bearer no', 'content-type': 'application/json' },
      body: '{"rows":[{"name":"A","phone":"9920832421","project":"X"}]}',
    }));
    assert.equal(wrong.status, 401);
    const empty = await importContacts(new Request('https://craftsquare.co.in/api/ops/whatsapp/contacts/import', {
      method: 'POST',
      headers: { authorization: 'Bearer inbox-contact-token', 'content-type': 'application/json' },
      body: '{"rows":[]}',
    }));
    assert.equal(empty.status, 400);
    const badCsv = await importContacts(new Request('https://craftsquare.co.in/api/ops/whatsapp/contacts/import', {
      method: 'POST',
      headers: { authorization: 'Bearer inbox-contact-token', 'content-type': 'text/csv' },
      body: 'Hello,World\nA,B',
    }));
    assert.equal(badCsv.status, 400);
    const badBody = await badCsv.json();
    assert.deepEqual(badBody.columns, [...WHATSAPP_CONTACT_CSV_COLUMNS]);
  } finally {
    if (previousToken === undefined) delete process.env.OPS_API_TOKEN;
    else process.env.OPS_API_TOKEN = previousToken;
  }

  for (const file of [
    'lib/ops/whatsapp-contacts/store.ts',
    'lib/whatsapp-cloud/outbound.ts',
    'lib/whatsapp-cloud/client.ts',
    'lib/whatsapp-cloud/replies.ts',
    'app/api/ops/whatsapp/conversations/[id]/reply/route.ts',
    'app/api/ops/whatsapp/conversations/route.ts',
    'app/api/ops/whatsapp/conversations/[id]/messages/route.ts',
  ]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.equal(source.includes('deleteMany'), false, file);
    assert.equal(source.includes('deleteOne'), false, file);
    assert.equal(source.includes('$unset'), false, file);
    assert.equal(source.includes('runConversationProjectBackfill'), false, file);
    assert.equal(source.includes('backfillConversationProjectsBatch'), false, file);
  }
  const outbound = readFileSync(new URL('../lib/whatsapp-cloud/outbound.ts', import.meta.url), 'utf8');
  assert.equal(outbound.includes('wa_inbox_contacts'), false);
  assert.equal(outbound.includes('inbox.unit'), false);
  const store = readFileSync(new URL('../lib/ops/whatsapp-contacts/store.ts', import.meta.url), 'utf8');
  assert.equal(store.includes('WA_INBOX_CONTACTS_COLLECTION'), true);

  console.log('whatsapp-inbox-contacts: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
