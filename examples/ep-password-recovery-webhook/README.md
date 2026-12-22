# Password-recovery webhook

This example is a small Node.js process a store can host itself. It is one
possible implementation for recovery-email delivery, not a required
dependency of the Plasmic package. Elastic Path calls a one-time-password
webhook event when a one-time password is created. If the event's purpose
is `reset_password`, the process builds a recovery link and sends it
through SMTP. It does not redeem the recovery one-time password, change a
password, or sign the shopper in. The hosting application is responsible
for sending that email. The Plasmic recovery and reset forms do not.

The Elastic Path Plasmic package owns the Password Recovery Request form and
the Password Reset form. It does not register this webhook and it does not
send the message. Commerce Manager subscriptions, the shared secret, the
reset-page URL, and the email provider stay with the host.

No package version is named here. Use a published package that already
contains both the password-recovery request and the password reset.

## What you host

1. A page with **EP Account Password Recovery Request Form Provider** and
   **EP Account Password Recovery Request Field**. Put that form inside
   **EP Account Provider**, outside an authenticated-only gate. The shopper
   still needs a storefront session, including an anonymous one, because the
   request route requires it.
2. A page with **EP Account Password Reset Form Provider** and three
   **EP Account Password Reset Field** inputs (`username`, `newPassword`,
   `confirmPassword`). Same parent, and also outside an authenticated-only
   gate. `RESET_PASSWORD_URL` is the full URL of this page.
3. This process, on an HTTPS URL Elastic Path can reach.
4. The webhook integration in Commerce Manager.

The reset form reads `#token=` from the recovery link, keeps it until the
shopper submits, and then removes that fragment component. The shopper types
the username on the reset page. Do not put the username, member id, or
account id in the link.

Details of the two forms are in the package
[README](../../plasmicpkgs/commerce-providers/elastic-path/README.md#account-identity)
and
[COMPONENTS.md](../../plasmicpkgs/commerce-providers/elastic-path/COMPONENTS.md#11-account-password-recovery).
The reset form is
[section 12](../../plasmicpkgs/commerce-providers/elastic-path/COMPONENTS.md#12-account-password-reset).
The App Router storefront wires the account routes in
[examples/ep-commerce-app-router](../ep-commerce-app-router/README.md). It
does not receive this webhook.

## Install

Node.js 20.6 or newer. That is the first Node 20 release with `--env-file`.

```sh
cd examples/ep-password-recovery-webhook
npm install
cp .env.example .env
```

Fill in `.env`. Leave it untracked. `WEBHOOK_SECRET` must be at least 16
characters and must be the same value saved on the Commerce Manager
integration. `RESET_PASSWORD_URL` is the complete Password Reset page URL,
not only the storefront origin. `/reset-password` in `.env.example` is an
example path. Use the path your storefront actually serves, including a
locale prefix when the page has one.

`EMAIL_FROM` is a bare mailbox such as `recovery@shop.example`, not a
display name, address list, or quoted string. The reference validator
accepts supported ASCII mailbox addresses, including an apostrophe in the
local part such as `o'brien@example.com`. It may reject internationalized
email addresses.

Start with the environment file loaded:

```sh
node --env-file=.env src/main.mjs
```

The process listens on `HOST` and `PORT` (`127.0.0.1` and `8080` by default).
`PORT` must be an integer from 1 to 65535.
`GET /healthz` returns HTTP 200 with an empty body.
`POST /` is the webhook. A valid `reset_password` delivery returns HTTP 204
with an empty body after the message is accepted by the email adapter.

Startup checks the secret, the reset-page URL, the send deadline, and the
SMTP settings. A failed check writes one code such as `config_reset_url` or
`config_secret` and exits. The rejected value is not printed.

## Recovery link

The link is:

```text
<RESET_PASSWORD_URL>#token=<encodeURIComponent(recovery one-time password)>
```

`RESET_PASSWORD_URL` must use HTTPS, except `http://localhost` and
`http://127.0.0.1`, which are allowed for a local storefront. It must not
contain a username, a password, a query string, or a fragment. The receiver
refuses to start when the URL does not match those rules.

Example, when the reset page is `https://shop.example/account/password`:

```text
https://shop.example/account/password#token=synthetic-recovery-token
```

Confirm that URL with your storefront router. A redirect that drops the
fragment, or an email client that strips it, leaves the reset form without a
recovery one-time password. Do not move the token into a query parameter.
The reset form does not read it from there.

## Email delivery

`src/smtp.mjs` is the reference adapter. Nodemailer sends a plain-text
message. The recipient and sender are passed as structured addresses,
`{ name: "", address }`, after this process has already rejected address
lists, display names, and other delimiter syntax.

Port 465 uses implicit TLS. Other ports start in plaintext and require
STARTTLS. Set `SMTP_SECURE=true` to force implicit TLS, or
`SMTP_SECURE=false` to start in plaintext. Remote hosts still require TLS.
`SMTP_ALLOW_INSECURE=1` turns TLS off only when `SMTP_HOST` is `localhost`
or `127.0.0.1`. Any other host is rejected at startup.

`SMTP_USER` and `SMTP_PASS` may both be empty for an unauthenticated relay.
If one is set, the other is required. Leaving authentication empty does not
turn off TLS for a remote host.

`SMTP_TIMEOUT_MS` is a per-phase SMTP timeout for connect, greeting, and
socket inactivity. Default 8000. A server that keeps sending a little data
can stay inside each phase timeout and still take longer than one phase.

`EMAIL_DEADLINE_MS` is the overall time this process waits for `send()`.
Default 8000. Allowed range 1000-9000, inside Elastic Path's published
10 second webhook limit. When the deadline expires, the webhook returns
HTTP 503 with an empty body. That response does not include the recipient,
the recovery one-time password, the recovery URL, or the provider error.
A deadline does not prove the provider rejected the message. The provider
may still accept it after this process has already answered.

Nodemailer's public `transporter.close()` does not abort an SMTP session
that is already sending. The deadline bounds the HTTP response. It does not
guarantee that the SMTP connection has stopped.

The webhook handler does not know which provider sends the message. It calls:

```js
await send({ to, recoveryUrl });
```

`to` is `payload.user_authentication_info.email`. `recoveryUrl` is the link
above. Throw if the message was not accepted. A thrown error becomes HTTP
503, and the in-memory claim for that recovery one-time password is released
so a later delivery can try again. A `send()` that never settles is bounded
by the deadline and by the pending-claim expiry described below.

To use another provider, pass your own function and keep the webhook,
filtering, and link code. `start()` still writes the fixed request codes:

```js
import { configFromEnv } from "./src/config.mjs";
import { logCode, start } from "./src/server.mjs";

const config = configFromEnv(process.env, {
  log: logCode,
  async send({ to, recoveryUrl }) {
    await myEmailService.send({
      to,
      subject: "Reset your password",
      text:
        "Reset your password by opening this page and entering your username.\n\n" +
        recoveryUrl +
        "\n",
    });
  },
});

await start(config);
```

When `send` is supplied, SMTP variables are not read. Do not log `to`,
`recoveryUrl`, or the provider response body. This example does not include
a SendGrid, Amazon SES, or Resend client.

## Deploy behind HTTPS

Elastic Path must be able to `POST` the webhook URL. Terminate TLS on a
proxy or on the hosting platform. The public URL is the webhook URL you save
in Commerce Manager, for example `https://hooks.example/`.

`HOST=127.0.0.1` accepts connections only on the same machine. Set
`HOST=0.0.0.0` in a container, or on a hosted platform that forwards traffic
to the process from outside localhost. Keep the process off the public
internet except through that HTTPS endpoint.

Give the proxy a timeout above `EMAIL_DEADLINE_MS` and below a minute. The
HTTP server also closes a request that does not finish headers within 10
seconds or the whole request within 15 seconds.

If the proxy logs request bodies, the recovery one-time password is in that
log. Turn body logging off for this route at the proxy, the load balancer,
and the application monitor. The published webhook example also shows
`integration.configuration`, which can include the shared secret. Whether a
live one-time-password webhook event includes that object was not recorded
separately. Treat the raw body as secret either way.

This process logs only fixed codes (`accepted`, `auth_rejected`,
`email_failed`, `email_deadline`, `invalid_recipient`, and the other codes
below). It does not log the body, the recovery one-time password, the
recipient, the recovery URL, or the secret. That does not protect copies
made by infrastructure in front of it.

## Commerce Manager

Create a webhook integration that observes
`one-time-password-token-request.created`. Set the URL to the public
`POST /` endpoint. Set the integration secret to the same value as
`WEBHOOK_SECRET`. Elastic Path sends that secret in `X-Moltin-Secret-Key`.
The comparison uses SHA-256 and `timingSafeEqual` before the request body is
buffered or parsed. A missing or wrong secret is HTTP 401 and the body is
not treated as an event.

An integration that observes this one-time-password webhook event receives
every purpose, including passwordless login, not only `reset_password`.
This receiver answers HTTP 204 for any other purpose and does not send
mail for it. It also does not redeem those one-time passwords. A
recognizable one-time-password webhook event with another purpose is
acknowledged even when the recovery one-time password or recipient field
is absent. Other subscribers on the same store still receive the event.

Coordinate with the owners of existing integrations before you add or change
a subscription. Do not disable a production or Customer Portal integration
as part of installing this example. A recovery one-time password can already
be unusable if another subscriber redeems it. The shopper-facing symptom is
a recovery message whose link immediately shows "This recovery link is
invalid or has expired." A subscriber that redeems `reset_password`
recovery one-time passwords will cause that.

## Responses

| Result | HTTP | Body |
| --- | --- | --- |
| Health check `GET /healthz` | 200 | empty |
| Message accepted, duplicate, ignored event, or ignored purpose | 204 | empty |
| Secret missing or wrong | 401 | empty |
| Event shape is not the verified `reset_password` payload, including a missing, empty, or non-string recipient | 400 | empty |
| `reset_password` recipient is present but is not a single bare mailbox | 400 | empty |
| Authenticated body larger than 64 KiB | 413 | empty |
| Method other than `POST` on `/` | 405 | empty |
| Any other path | 404 | empty |
| Email failure, send deadline, or a second request that arrives while the first send is still pending | 503 | empty |

HTTP 204 stops a retry of an ignored purpose. HTTP 503 asks Elastic Path to
retry. The body stays empty so a response cannot echo the request.

A `reset_password` event is malformed when `payload.purpose` is not a string,
when `payload.one_time_password_token` is missing or empty, or when
`payload.user_authentication_info.email` is missing, empty, or not a string.
A purpose nested only under `payload.data` does not match the structure that
was verified and is rejected. Those cases return HTTP 400 and log
`malformed`. Any other purpose string, including a passwordless-login
purpose, is ignored. The exact purpose string Elastic Path uses for
passwordless login was not verified here.

An authenticated `reset_password` event whose recipient is present but is not
a single bare mailbox also returns HTTP 400, logs `invalid_recipient`, and
does not send mail. That is intentional. HTTP 204 would tell Elastic Path
the delivery succeeded and the shopper would never receive the recovery
email. HTTP 400 leaves the failure visible so an operator can inspect the
event and the store's email field. The log line is only the fixed code
`invalid_recipient`. It does not include the email address, the raw payload,
the recovery one-time password, or the recovery link. Retries will keep
failing until the recipient is a mailbox this process can send to. Do not
treat that 400 as a successful recovery delivery.

## Duplicate deliveries

Elastic Path's published integrations description says webhook delivery is
at least once, that a non-2xx response or a response slower than 10 seconds
is a failure, and that events can arrive concurrently and out of order. The
envelope includes `id` and `attempt`. This receiver does not use `id` as the
dedupe key. It is not verified that `id` is stable across retries.

One failed webhook delivery returned HTTP 404 and was observed three times,
with approximately 12 seconds and 122 seconds between attempts. That single
observation does not establish a guaranteed retry schedule or a maximum
attempt count.

The dedupe key is the SHA-256 of the recovery one-time password. The raw
value is not stored. A second request with the same value, even with a
different `id`, does not send another message after a successful send. Two
overlapping requests: the first sends, and the other receives HTTP 503 while
that claim is pending. If that send fails, the claim is dropped and a retry
can send. After success, a further delivery is HTTP 204 and does not send
again.

If `send()` has not settled when `EMAIL_DEADLINE_MS` expires, the webhook
returns HTTP 503 and leaves the claim pending. A retry during that pending
window also receives HTTP 503, so this process does not start a second send
while the first one may still succeed. If the late send succeeds, the claim
is recorded as done. If the late send fails, the claim is released.

A pending claim expires after 30 seconds if the send still has not settled.
After that, a retry may send again. If the abandoned send later succeeds,
the shopper can receive a second copy of the same recovery link. A timeout
is not proof that the first message was rejected. The same duplicate is
possible when a provider accepts a message and the acknowledgement is lost.
This example does not provide exactly-once delivery.

The map lives in this process. It is forgotten on restart. It is not shared
across instances. Successful entries expire after 24 hours, and the map
keeps at most 1000 successes. Those limits are this example's, not an
Elastic Path expiry. A restart, a second instance, or an entry that has
been dropped can send the same recovery link again. There is no database
and no queue.

## Production checklist

This process is a single-instance reference. Before production use:

- Put a durable shared store in front of duplicate deliveries if you run
  more than one instance or need dedupe to survive a restart. Store the
  hash, not the recovery one-time password, and release a claim only when
  sending has definitively failed.
- Alert on repeated `email_failed`, `email_deadline`, and `pending` codes.
  A timeout does not prove the message was not accepted.
- Keep request and header timeouts, and keep the send deadline under
  Elastic Path's published 10 second webhook limit.
- Disable request-body logging on the proxy, load balancer, and application
  monitor. The body can contain the recovery one-time password and may
  contain the webhook secret.
- Serve the webhook only over HTTPS, and keep SMTP TLS required for every
  host that is not localhost or `127.0.0.1`.
- Coordinate with every other subscriber of
  `one-time-password-token-request.created` before changing subscriptions.

## Verified and not verified

This receiver was manually tested end to end with a dedicated
non-production webhook and SMTP delivery. A password recovery request
triggered the receiver, the recovery email was sent, the recovery link
opened the Password Reset page, and the account password was changed.
Signing in with the previous password failed, and signing in with the new
password succeeded. That test confirmed:

- `triggered_by` is `one-time-password-token-request.created`
- `payload.purpose` is `reset_password`
- `payload.one_time_password_token` is the recovery one-time password
- `payload.user_authentication_info.email` is the recipient
- Those fields were on `payload`, not under `payload.data`

`fixtures/reset-password-event.json` uses that shape with synthetic values.
`fixtures/unrelated-otp-purpose-event.json` is a recognizable
one-time-password webhook event whose purpose is the synthetic value
`synthetic-unrelated-otp-purpose`. That purpose is not a verified Elastic
Path passwordless-login string.
`id`, `attempt`, and `integration` are included from the published webhook
envelope. They are not required for delivery.

Not verified, so this README does not state them:

- A duration for an unused recovery one-time password. Do not invent one.
  `account_management_authentication_token_timeout_secs` is the lifetime of
  the account-management token created after a successful redemption, not of
  the recovery one-time password.
- That the envelope `id` is unchanged on retry.
- A guaranteed retry schedule or maximum attempt count.
- The purpose string used for passwordless login.
- That every store returns the same email field when the password profile
  username is not an email address.

A redemption that Elastic Path has accepted can consume the recovery
one-time password even when the password update then fails. This webhook
never redeems it. Ask the shopper to request a new recovery link after a
failed reset rather than assuming the same recovery link can be reused.

## Local tests

Automated tests use the fixture and a local SMTP stand-in. They do not call
Elastic Path and they do not send a live message.

```sh
npm test
```

To exercise the HTTP server with the fixture, run the process with a mailbox
you control and post the file:

```sh
curl -D - -o /dev/null \
  -X POST \
  -H "content-type: application/json" \
  -H "x-moltin-secret-key: ${WEBHOOK_SECRET}" \
  --data-binary @fixtures/reset-password-event.json \
  "http://127.0.0.1:${PORT:-8080}/"
```

The fixture recipient is `shopper@example.invalid`. Do not paste a live
webhook body into a shell, a ticket, or a log. The fixture recovery
one-time password is synthetic. It will not reset a password.

## Integration test

Use a disposable account and a storefront you control.

1. Confirm the recovery-request page and the reset page render, and that an
   anonymous session exists before either form submits.
2. Set `RESET_PASSWORD_URL` to the reset page and restart this process.
3. Register the webhook, or update a non-production integration you own, so
   the URL and secret match this process. Leave production and Customer
   Portal integrations to their owners.
4. Submit the recovery request for the disposable username.
5. Open the message and check that the link's path is the reset page and
   that the fragment is `#token=` plus the encoded recovery one-time
   password. The username is not in the URL.
6. On the reset page, enter that username, a new password, and the
   confirmation. The form trims the username before it submits.
7. Sign in with the new password through the storefront's normal sign-in.
   This webhook does not sign the shopper in.

A second request with the same recovery one-time password should not send a
second message while this process stays up and the first send has been
recorded as successful. After a successful reset, using the same link again
should show the invalid or expired message. Confirm that behavior on your
own store. This example does not state how long an unused recovery
one-time password remains valid.

## Troubleshooting

- HTTP 401. The Commerce Manager secret and `WEBHOOK_SECRET` differ, or the
  header is absent. The process does not print either value. The body is
  not accepted as an event.
- HTTP 400 with log code `malformed`. The event name matched, but the
  payload did not have `purpose` or a recovery one-time password, or the
  recipient was missing, empty, or not a string. A purpose other than
  `reset_password` is HTTP 204, not 400.
- HTTP 400 with log code `invalid_recipient`. The `reset_password` event
  included a recipient that is present but is not a single bare mailbox,
  such as a display name or address list. No email is sent. The log does
  not include the address, payload, recovery one-time password, or recovery
  link.
- HTTP 204 and no message. The purpose was ignored, or this recovery
  one-time password was already mailed by this process.
- HTTP 503. The email adapter failed, the send deadline expired, or another
  request for the same recovery one-time password is still pending.
  Elastic Path can retry. A deadline does not prove the provider rejected
  the message. Fix the SMTP host, port, TLS, or credentials if failures
  continue. `config_smtp_tls` at startup means insecure SMTP was requested
  for a host that is not local.
- The message arrives and the reset page says the link is invalid or
  expired on the first try. Another webhook subscriber may have redeemed
  the recovery one-time password. A username that does not match the stored
  password-profile username is the same shopper-facing result.
- The reset page opens without a token. The fragment was removed in transit,
  or `RESET_PASSWORD_URL` does not match the page the shopper landed on.
- Commerce Manager shows a failure and this process has no log line. The
  request did not reach the process. Check the public URL, TLS, and the
  proxy timeout.
- `GET /healthz` is 200 on the server and the webhook still fails. The path
  saved in Commerce Manager must be the webhook path, which is `/` on this
  process, not `/healthz`.
- The process is healthy on the machine and unreachable from the platform
  router. Check that `HOST` is `0.0.0.0` when the platform does not connect
  over localhost.
