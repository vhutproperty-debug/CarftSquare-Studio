# CraftSquare Meta Lead Ads + WhatsApp Cloud API

WhatsApp sends go through Meta's Cloud API on the Craftsquare Ops app. Marketing API writes stay off until `META_ADS_ENABLED=true`.

## Assets

| Asset | ID |
|---|---|
| App | 1763222411450184 |
| Business | 1420297320045438 |
| WABA | 4424945177816319 |
| Phone number | 1307101749164145 |
| Page | 1351127224742253 |
| Ad account | act_1947289589273795 |
| Pixel | 1391594993119180 |

## Webhooks

| Product | Callback | Verify token env |
|---|---|---|
| WhatsApp | `https://craftsquare.co.in/api/webhooks/whatsapp` | `WHATSAPP_VERIFY_TOKEN` |
| Page leadgen | `https://craftsquare.co.in/api/webhooks/meta-leads` | `META_LEAD_ADS_VERIFY_TOKEN` |

Both POST handlers require `X-Hub-Signature-256` signed with `META_APP_SECRET`. A missing secret is rejected.

Subscribe the Page and the WABA with a system user token:

```bash
curl -X POST "https://graph.facebook.com/v22.0/1351127224742253/subscribed_apps" \
  -d "subscribed_fields=leadgen" \
  -d "access_token=$META_SYSTEM_USER_TOKEN"

curl -X POST "https://graph.facebook.com/v22.0/4424945177816319/subscribed_apps" \
  -d "access_token=$META_SYSTEM_USER_TOKEN"
```

WhatsApp fields: `messages`, `message_template_status_update`, `message_template_quality_update`, `phone_number_quality_update`, `account_update`.

## Sending while the WABA is restricted

WABA `4424945177816319` stays blocked until both of these are true:

1. `WHATSAPP_WABA_SEND_OVERRIDE=unrestricted` (anything else, including unset, is blocked).
2. Graph `GET /{waba-id}?fields=account_review_status,business_verification_status,health_status` shows account review `APPROVED`, business verification `verified`, and `health_status.can_send_message=AVAILABLE`.

`/ops/automation` shows Sending as **Blocked** and the Meta reason (including “Solution Provider will need to verify your business”) until that pair is true. Phone quality alone does not mark sending as Allowed.

## Templates to submit in WhatsApp Manager

| Name | Category | Body variables |
|---|---|---|
| `lead_welcome` | Utility | name, project |
| `lead_followup_day1` | Utility | name |
| `lead_followup_day3` | Utility | name |
| `site_visit_reminder` | Utility | name, when |
| `owner_new_lead_alert` | Utility | name, phone, source, campaign |
| `cs_meta_lead_alert_v1` | Utility | name, phone, ad, message, time |
| `callback_missed` | Utility | name |

Suggested `lead_welcome` body: `Hi {{1}}, thanks for your enquiry about {{2}} with CraftSquare. Our advisor will call you shortly. Reply here for brochure/site visit.`

## Lead flow

1. Leadgen webhook stores `meta_ads_leads` with campaign and ad names.
2. Failed Graph enrichment is queued in `meta_lead_enrich_jobs`. The lead webhook, later website leads, and the daily tick retry it. A reply or new lead also drains due follow-ups and refreshes template status.
3. `onNewLead` assigns a round-robin owner from `LEAD_ASSIGNEES`, sends `lead_welcome`, emails and WhatsApps `OWNER_ALERT_*`, and schedules day-1 and day-3 follow-ups.
4. An inbound reply or a demand status of Contacted or Lost cancels queued follow-ups.
5. `STOP` or `UNSUBSCRIBE` opts the contact out.
6. An inbound message with a Meta Click-to-WhatsApp `referral` keeps that ad metadata on the saved `wa_messages` row, DMs Ayush on Slack (`SLACK_BOT_TOKEN`, `SLACK_AYUSH_CHANNEL_ID`), and sends the WhatsApp Utility template (`cs_meta_lead_alert_v1`) to every number in `ARUN_ALERT_WHATSAPP_NUMBER` (defaults to Arun `919022404260` and Ayush `919820976076`) through the existing Cloud API credentials (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`). When Meta omits `referral`, the same Slack DM and WhatsApp alerts still fire for the first inbound message on a conversation with no prior outbound history, using the ad label `Direct / Meta Ad (ad details not attached)`. Replies to existing outbound campaign conversations do not trigger these alerts. Internal lead alerts ignore the campaign `ops_settings.wa_send_policy` pause. Slack and WhatsApp alerts dedupe independently; WhatsApp dedupes per `wamid` and recipient. Either channel or recipient can fail without skipping the others. WhatsApp send failures are stored on `wa_ctwa_arun_alerts` (`status: "failed"` plus `error`) and logged; they do not change the webhook 200.

## Collections

New writes use `wa_conversations`, `wa_messages`, `wa_webhook_events`, `wa_templates`, `wa_contacts`, `wa_message_attempts`, `wa_delivery_retries`, `wa_delivery_transitions`, `wa_ai_insights`.

Copy historical rows with:

```bash
npm run migrate:wa-cloud -- --dry-run
npm run migrate:wa-cloud
```

## Schedule

Vercel Hobby only allows cron jobs that run once a day or less. `vercel.json` keeps a single daily job:

| Path | Schedule |
|---|---|
| `/api/ops/followups/tick` | `0 6 * * *` (06:00 UTC, once a day) |

That request sends due follow-ups, retries lead enrichment, syncs WhatsApp templates, and syncs ad insights (insights no-op unless `META_ADS_ENABLED=true`). The same follow-up, enrichment, and template work also runs inline after a lead webhook, a website lead, and a WhatsApp webhook, so a new enquiry is not waiting until the next morning.

`/api/ops/whatsapp/templates/sync` and `/api/ops/ads/insights/sync` stay available for a manual call with `Authorization: Bearer $CRON_SECRET`. They are not Vercel crons.

For a 10-minute cadence on Hobby, add GitHub Actions secrets and leave `.github/workflows/ops-followup-tick.yml` enabled:

| Secret | Value |
|---|---|
| `SITE_URL` | `https://craftsquare.co.in` |
| `CRON_SECRET` | the same value as Vercel `CRON_SECRET` |

The workflow POSTs that bearer token to `/api/ops/followups/tick` every 10 minutes. GitHub may delay scheduled runs.

## Env vars

See `.env.example`. Required on Vercel before the live flow works:

`META_APP_SECRET`, `META_LEAD_ADS_VERIFY_TOKEN`, `META_PAGE_ACCESS_TOKEN` or `META_SYSTEM_USER_TOKEN`, `META_BUSINESS_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN` (or the system user token), `OWNER_ALERT_WHATSAPP`, `OWNER_ALERT_EMAIL`, `LEAD_ASSIGNEES`, `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`. Click-to-WhatsApp Slack DMs also need `SLACK_BOT_TOKEN` (`SLACK_AYUSH_CHANNEL_ID` defaults to `D0CS7CH77BN`). Click-to-WhatsApp WhatsApp alerts use the same Cloud API credentials and the approved `cs_meta_lead_alert_v1` template (`ARUN_ALERT_WHATSAPP_NUMBER` defaults to `919022404260,919820976076`).

Keep `META_ADS_ENABLED` unset or `false` until ads permissions are approved. `META_ADS_ALLOW_ACTIVE` stays `false`. Published ads are PAUSED.
