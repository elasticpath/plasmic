# Elastic Path Commerce Components for Plasmic

The headless commerce building blocks published as
`@elasticpath/plasmic-ep-commerce-elastic-path`: Plasmic code components,
global contexts, and `ep.*` server functions that let designers compose
Elastic Path Composable Commerce storefronts in Plasmic Studio while the
server owns auth, data, and money.

## Language

### Component model

**Provider**:
A code component that publishes data to its descendants via Plasmic's
`DataProvider` (`$ctx.*`) and exposes mutations as refActions. Providers own
behaviour and data; they render no chrome of their own.
_Avoid_: wrapper, container

**refAction**:
A mutation exposed by a provider that a designer wires to an interaction in
Plasmic Studio (e.g. `setValue`, `placeOrder`, `goToPage`).
_Avoid_: callback, handler, action prop

**Headless styling contract**:
The rule that components ship behaviour, not appearance: `className` lands on
the visible interactive element, no inline appearance styles, structural CSS
only via zero-specificity `:where()` selectors, and the editor renders the
same DOM as the runtime.
_Avoid_: unstyled components, default theme

**Server Query**:
A Studio-authored server-side data binding that invokes a registered `ep.*`
function during SSR and surfaces the result under `$q.*`. The primary
data-binding path; client-side provider fetching is the alternative. Not the
only thing that renders on the server — see **search server pass**.
_Avoid_: data query, `$queries` (that is the client data-queries namespace)

**Search server pass**:
The client-component server render in which `<InstantSearchNext>` executes the
search with the page request's session, read through the **request bridge**,
and emits each provider's initial results into the HTML. Distinct from a
**Server Query**: no `ep.*` binding, no `$q.*`. It applies `<Configure>` and the
URL's routing state for the widgets mounted on the page, the same state the
browser applies. App Router only.

**Request bridge**:
The `globalThis` slot through which `createEpAuth`, in the storefront's server
process, hands the page request's session and CSP nonce to the **search server
pass** in the loader bundle's own copy of the package.

**EP session scope**:
The per-request `AsyncLocalStorage` scope established by `withEpSession`
inside which every `ep.*` function reads auth and cart context. Auth is never
a function argument. Outside the scope, functions fail soft to `null`/`[]` —
except in Studio's data-query Configure panel, which has no **mock floor**
behind it and throws instead (ADR-0003).

### Checkout

**Managed-form checkout**:
The self-wiring, arbitrary-schema, single-page checkout form family:
`EPCheckoutFormProvider` plus `EPFormField`/`EPSelectField`/
`EPConsentCheckbox`/`EPPlaceOrderButton`. The recommended default. Reserved
field names map to the order; other fields persist as custom attributes.
_Avoid_: simple checkout, form provider checkout

**Controlled-field checkout**:
The refAction-orchestrated, fixed-schema checkout family:
`EPCustomerInfoFields`/`EPShippingAddressFields`/`EPBillingAddressFields`
inside `EPCheckoutSessionProvider`. The breakout for multi-step flows,
bring-your-own inputs, address suggestions, and shipping-rate selection.
Either/or per page with managed-form, never mixed. The 4-step
`EPCheckoutProvider` is deprecated and inert: it called routes nothing serves.
_Avoid_: composable checkout (ambiguous — both families are composable)

**Checkout session**:
The server-authoritative checkout state managed by
`EPCheckoutSessionProvider` and the `/api/…/checkout/sessions*` routes — the
checkout path. Holds orchestration and selection state only — never an
authoritative amount. It checks out the **session cart**, which the server
takes from the shopper envelope when the session is created; the browser never
names a cart. It also fixes, when created, who the order is for: the
**selected account** and its member (an account order), or a guest when none
is selected. The managed form submits through it, and shows a setup error
without one. The checkout-session routes are the only place orders are placed;
the proxy route never places one.

**Manual payment rule**:
The host's rule, `createManualAdapter({ allow })` or `epPlaceOrder`'s
`allowManual`, that lets an order with a total use the `manual` gateway. It
sees the cart and the account the order is placed for, and must return `true`. A zero-total order uses
`manual` without one. The server applies it before it creates the order.
_Avoid_: payment whitelist, invoice mode

### Session & security

**Production guard**:
A check that makes the package refuse to construct or serve when
production-grade configuration is missing (real secrets, explicit origin
allowlists). Keyed on `NODE_ENV === "production"` with no opt-out flag;
preview deployments are deliberately held to production standards.
_Avoid_: strict mode, safe mode

**Dev sentinel**:
A known, public placeholder secret shipped in example code. Fine in
development (with a warning); rejected outright by the production guard,
because a copied sentinel in production makes session cookies forgeable.
_Avoid_: default secret, dummy secret

**Trusted origin**:
An origin permitted to act as the shopper from the browser. One list
(better-auth's `trustedOrigins`) feeds every origin check — auth endpoints,
internal synthetic requests, and the proxy's CORS reflection (ADR-0001).
There is no separate proxy allowlist.
_Avoid_: allowedOrigins, CORS whitelist

**Origin gate**:
The CSRF layer on state-changing routes: safe methods pass; unsafe methods
pass on `Sec-Fetch-Site: same-origin`/`none`, are checked against trusted
origins when cross-site, and pass when no browser origin signal exists
(non-browser client). Same semantics as Go's `CrossOriginProtection`;
layered with `SameSite=Lax` cookies, not CSRF tokens.
_Avoid_: CORS check (CORS is response readability; the gate is request rejection)

**EP host allow-list**:
The one list of hosts an EP API host read from the Plasmic bundle may name:
the Elastic Path-operated defaults plus whatever the operator adds. An
operator's entries extend the defaults, never replace them. Resolved once,
where the **trusted origin** list is, and read from there by every check.
Needed because the bundle is designer-edited input; the operator's own
`host` argument is theirs and is not checked against it.
_Avoid_: hostAllowlist as a per-function option

### Identity & transport (ADR-0003)

ADR-0003 decides this vocabulary. Entries marked *(not yet built)* name a
decided concept the code does not carry yet.

**Token surface**:
Where an Elastic Path credential lives, and therefore from what origin a call
carrying identity is made. Exactly one value: the server. Named despite having
one value, because it is what makes "no per-component switch" a statable rule
rather than a preference.
_Avoid_: token strategy, auth mode

**Shopper envelope**:
The encrypted better-auth session cookie carrying every Elastic Path
credential and the cart pointer; the sole input to Elastic Path identity on
any request.
_Avoid_: session cookie — that ambiguity is how `ep_cart`,
`X-Shopper-Context` and `utils/cookies.ts` accumulated as parallel identity
channels unnoticed

**Account member**:
The authenticated person, holding a password profile in Elastic Path's
Accounts service. Distinct from the account they act for.
_Avoid_: customer (a legacy Elastic Path service this package does not
support), user (better-auth's record)

**Password change**:
A signed-in account member replacing their password-profile password.
`identity.changePassword({ currentPassword, newPassword })` posts those two
nonempty, untrimmed strings to `/ep/account/password/change`. The server
derives the member, the login username, and the password-profile record,
checks the current password against that username, and requires the returned
member id to be the session member. This package discards the token that
check mints. It does not revoke that token at Elastic Path. The password
update runs only after that check. The shopper session and the selected
account stay as they were. This package does not revoke previously issued
account-management tokens. Existing tokens may remain usable following a
password change; Elastic Path revocation behavior is not guaranteed.
Confirmation is required in the form and is not sent. A wrong current
password is `current_password_invalid` with HTTP 401. That 401 does not mean
the shopper session has expired, and the identity client does not clear it.
The other refusals are `invalid_input`, `no_session`, `no_account_member`,
`no_account_credential`, `account_lapsed`, `password_rejected`,
`password_profile_unavailable`, and `upstream_error`. SSO-managed passwords,
and any reset flow, are outside this.
_Avoid_: logout, session revocation, forgot-password, recovery email

**Password recovery request**:
A shopper asking Elastic Path to start password recovery for a username.
`identity.requestPasswordRecovery({ username })` posts that one nonempty
string to `/ep/account/password/recovery/request`. The shopper session is
required. An account member is not. The server chooses the realm and password
profile, checks `username_format` and `enable_one_time_password_token`, and
requests a one-time password with purpose `reset_password`. Upstream HTTP
201, 202, and 404 become public HTTP 200 `{}`. Upstream HTTP 400 and 422
become a fixed `upstream_error`, not that confirmation. The integration store
verified for this feature returned 202 for both a known and a nonexistent
username. Other stores are not guaranteed to do the same. It does not redeem
the recovery one-time password or change the password. The host delivers
the recovery message. Setting that new password is a password reset.
_Avoid_: password change, password reset, webhook, recovery code, OTP, one-time code

**Password reset**:
A shopper redeeming a recovery one-time password and setting a new
password-profile password. That secret is a recovery one-time password.
The URL that carries it is a recovery link.
`identity.resetPassword({ username, recoveryToken, newPassword })` posts
those three nonempty, untrimmed strings to
`/ep/account/password/recovery/reset`. The shopper session is required. An
account member is not. The server chooses the realm and password profile,
checks the same profile rules as a password recovery request, and redeems
the recovery one-time password with Elastic Path passwordless
authentication. The member id is `meta.account_member_id` on that response.
The account-management token in that response is used to read the
password-profile record and update the password, then dropped. It is not
written onto the shopper session. The stored username must equal the
submitted username. A mismatch is the same public `invalid_recovery` result
as an invalid recovery one-time password. Redemption HTTP 401 and 403 are
`upstream_error`, not that result. Success is `{}`. The shopper is not
signed in. A redemption HTTP 201 may already have consumed the recovery
one-time password,
including when the password update then fails. A 201 with no usable
account-management token does not change the password and asks the shopper
to contact the store. Another recovery link does not add an organisation.
That case has not been verified on a live store. This package does not
rate-limit the route.
_Avoid_: password change, password recovery request, webhook, recovery code, OTP, one-time code

**Selected account**:
The organisation the account member is currently acting for, chosen from the
accounts their membership grants. Determines account scope on every Elastic
Path call. Auto-selected only when the member belongs to exactly one.

**Account order**:
An order whose `relationships.account.data.id` is the selected organisation.
Account order history is that organisation's orders, not only the ones the
current member placed, and not a guest order that came back under the same
token. The full history asks with an empty body. One window asks with
`limit` and `offset` only. The server chooses the account, the filter, and
which window to read. The result is a sanitized summary that keeps the
approved Elastic Path paths, not a raw order document: `created_at` stays at
`meta.timestamps.created_at` and the taxed price stays at
`meta.display_price.with_tax`. Everything else in the order resource stays on
the server. Orders come from the store-wide order collection, so a row is kept
only when that account relationship matches. A saved address is read from the
organisation's own address path, which is already account-scoped.
_Avoid_: customer order

**Account order detail**:
One order of the selected organisation, read by `identity.accountOrder({ id })`.
The browser sends only that id, after it has been checked as a canonical UUID.
The server attaches the implicit shopper token and the account-management
token for the selected account. The order id is not the access boundary. A
successful Elastic Path response is kept only when
`relationships.account.data.id` is that account. An unknown id, a guest order
with no account relationship, an order owned by another account, and a missing
or unusable relationship all become the same not-found result, with no order
body. The kept result extends the sanitized account-order summary with
contact, shipping and billing address fields, and the included items. Item
prices stay on Elastic Path's nested paths,
`meta.display_price.with_tax.unit` and `meta.display_price.with_tax.value`.
EP Account Order Detail Provider performs this read from its own Order ID. It
does not wait for account order history to load, and it does not call the
history or page operations.
_Avoid_: checkout order, raw order document

**Account roster**:
The member's accounts as `{id, name}`, derived from the token response,
paginated, never carrying tokens to the browser. Distinct from the token list
precisely because it is what survives the server stripping credentials off it.
Sign-in returns it, and `epAccountRoster` reads it again later.
_Avoid_: account list

**Anchor token**:
An account token held only to keep re-minting possible while no account is
selected. Never sent; not evidence of a selection. Mutually exclusive with the
selected account's token, so an unselected session cannot send an account
header. Signing in as a member of several accounts mints one, and deselecting
demotes the selected account's token into it.
_Avoid_: default account token

**Account switch**:
Changing the selected account without re-authenticating. Re-mints, tears down
any checkout session, clears the cart id, writes the new account last — the
fallible step first.

**Roll on use**:
Re-minting the selected account's credential on a request that finds it with
under an hour left — the implicit token's own lifetime, not a number chosen
here. Needs no password, because re-minting runs off the credential the
envelope already holds. Anchor tokens are not rolled: an unselected session
makes no account-scoped call to hang a roll on.

**Lapsed account**:
The envelope is alive, but the account token has expired and cannot be
rolled; scope falls back to anonymous until the shopper re-authenticates. The
cart id goes with the scope, once, when the lapse is recognised, so a cart the
shopper builds afterwards is their own **guest cart**. The account keeps its
own cart. Surfaced as a positive fact, never inferred from a timestamp.
_Avoid_: logged out (the shopper is not — the envelope persists, and the
account's cart stays in Elastic Path), expired session (precisely what this is
not)

**Identity transition**:
The moment the envelope's Elastic Path identity changes — a member sign-in
(sign-up or login) or an account switch. The only moment the **session
cart** is reselected.

**Session cart**:
The one Elastic Path cart the shopper envelope points at, held as `epCartId`.
A shopper has exactly one at a time. Only server code reads or sets it.
_Avoid_: active cart, current cart, basket

**Guest cart**:
A cart owned by no account — the one an unidentified shopper builds. It is a
candidate at an identity transition only when no account was selected before
it, because a cart held under a selected account belongs to that account.
_Avoid_: anonymous cart, visitor cart

**Account cart**:
A cart the selected account owns, as `GET /v2/carts` enumerates it under the
account token. Handed to the **session cart resolver** without line items: one
request per cart on every login, and most resolvers read none.
_Avoid_: saved cart, account basket

**Session cart resolver**:
The config-time `sessionCartResolver` hook on `createEpAuth` that chooses the
session cart at an identity transition. It runs inside the **EP session scope**
under the new identity, so it can act rather than only choose. Absent, the
package keeps the guest cart, or adopts the account cart with the most recent
update when there is no guest cart. The cart that loses is never deleted. It is
told which transition this is in these same terms, so a member of several
accounts choosing their first one is a **login** and not an **account switch**,
however it reaches the package. A sign-up reaches it as a **login**.

**Forwarded call**:
A browser-originated request whose path and parameters come from the browser
and whose credentials are attached server-side. Valid only against resources
Elastic Path scopes by the credential. No live call site — the rule exists as
the boundary a future resource is measured against.
_Avoid_: proxy (the word implies a forwarder is all there is)

**Named operation**:
A browser-originated call that names a server function rather than a URL, so
the server supplies the ids that constitute access control. Required wherever
the request needs server-side handling or the resource is id-scoped.

**Id-scoped resource**:
One where a caller-supplied id *is* the access boundary and no credential
narrows it. Carts and orders, confirmed live; the account family is
credential-scoped.
_Avoid_: unauthenticated (the call is authenticated; the resource is just not
scoped by that authentication)

**Identity operation**:
One of the things a call site does to the shopper envelope — read it, mint
it, rotate it, register a member, sign a member in or out, read the roster,
select an account, roll its credential. Reached as a method on the
**identity client**, never as a route. Pointing the envelope at a cart is
not one: only server code does it, when a cart write creates the cart.
Distinct from a
*named operation*: these are authentication-plugin endpoints, so the client
is derived from the endpoints rather than dispatched through the proxy.

**Identity client**:
The typed methods the identity operations are called through —
`useEpIdentity()` in a component, `createEpIdentityClient()` outside React.
It calls the auth handler at `EP_AUTH_BASE_PATH` (`/api/ep`), the one mount
path every built-in caller shares. Arguments and results are typed against the
endpoints, and its session type is checked against the release allowlist at
compile time, so no method can be typed as returning a credential the handler
withholds.
_Avoid_: auth client (better-auth's own client is a different thing and is
deliberately not used)

### Design time & registration (ADR-0003, ADR-0004)

**Design-time catalog route**:
`createEpDesignRoutes`, mounted at `app/api/ep/design/[fn]/route.ts`. The
session-free route serving the store's default catalog to Studio under an
anonymous implicit token, with a closed list of declared names and no cart
or order access. Distinct from the shopper proxy, which carries session identity.

**Mock floor**:
The automatic canvas fallback to `"Sample"` fixtures beneath any design-time
read. Existing, previously undocumented behaviour that ADR-0003 depends on:
where a mock floor exists a missing read soft-fails, where none exists it
throws.

**Inert registration**:
A registered surface kept alive solely because hostless publishing forbids its
removal — hidden or marked deprecated, doing nothing. The body is emptied, not
just the behaviour: a husk that still threads props into a context nobody reads
looks live to the next reader. Which surfaces are append-only, and the
deprecation house style, are ADR-0004.

### Money trust (ADR-0013, iso-storefront)

**Discretionary mutation**:
A cart write for a cost the shopper elects for themselves (e.g. opt-in gift
wrap). Shopper-auth is acceptable because manipulation is self-defeating.
`ep.applyCartAdjustment` is the discretionary member only.

**Authoritative money**:
A value the merchant's rules determine (mandatory fees, shipping, tax,
discounts). The client may only trigger and select — never supply the value.
Server-computed with the `client_credentials` secret and re-asserted by
`handlePay` at checkout, because the cart is shopper-mutable and no cart line
is self-guaranteeing.
_Avoid_: trusted cart line, server-priced line item

**Shipping rate resolver**:
The config-time `shippingRateResolver` hook on `SessionHandlerContext` that
sources `availableShippingRates` server-side. The only correct path for real
shipping charges — never `applyCartAdjustment` with `kind: "shipping"`.
A shipping-address write requotes through it, so a saved address is a quoted
address unless the resolver failed; the explicit requote is for on-demand use.

### Product & cart shapes

**Formatted price**:
Elastic Path's own price leaf — integer amount in the currency's lowest
denomination, ISO currency code, the display-ready `formatted` string, and
the decimal `float_price`. Elastic Path omits the decimal on cart and line
prices; this package fills it in, derived from that currency's own exponent
and never a fixed hundredth, so zero-decimal currencies (JPY) are correct.
Every price the package publishes carries all four. `formatted` is the
preferred read — it is what Commerce Manager was configured to produce.
Elastic Path's *display price* is the block holding the with-tax and
without-tax pair, not the leaf itself.
_Avoid_: Money, ProductPrice, price value, cents

**Base product**:
A product a shopper cannot buy. It exists to carry the variations and the
matrix that select a purchasable child, and in PXM it carries no price of its
own — the price is inherited from a child. Elastic Path's own name for the
parent of a variation family.
_Avoid_: parent product, variation parent, master product

**Child product**:
A purchasable product selected by one combination of variation options. Owns
its own SKU, price and stock. A cart line always references a child product,
never the base product it came from.
_Avoid_: variant, SKU, `children` (that is Plasmic's slot word)

**Variation**:
One option group a shopper chooses from to select a child product — Colour,
Size — together with the options in it. The package's established word: the
variation picker, its fields, and the form keys all use it. Carries exactly
what Elastic Path models — identity, name, description and the merchandiser's
sort order — and nothing more; there is no colour on a variation option, so
swatches are a Studio-side mapping, not commerce data.
_Avoid_: product option, option group, attribute, hexColors

**Price from**:
The lowest price among a base product's children, published on the base
product only. Elastic Path gives a base product no price of its own, so this
is the package's own value, named for what it is rather than synthesized into
Elastic Path's price block. It is also the correct storefront semantics for a
variation family — "From £49.99".
_Avoid_: parent price, inherited price, starting price

**Product reference**:
The value a product URL carries and a single-product read accepts: the
product's slug when it has one, otherwise its id. One value, because the link
builder and the page param already carry either and nothing at the boundary
can tell which. A reference that names no product is *not found*, distinct
from a read that could not run.
_Avoid_: slug (when the value may be an id), product ID (the registered prop
name predates the term and now accepts a reference)
