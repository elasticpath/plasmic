# EP Commerce storefront (App Router)

Starting point for a custom app host storefront that consumes the
`commerce-elastic-path` hostless package in Plasmic Studio. It mirrors a real
consumer install: the Plasmic and Elastic Path packages resolve from the
registry, not from this monorepo.

The Elastic Path components are **not** registered here — they arrive inside the
loader bundle from the hostless package installed in the Plasmic project. What
this app supplies is the half the hostless components cannot: the `ep.*` server
functions that Studio Server Queries call, and the API routes the components
fetch from (`/api/ep/*`, `/api/checkout/*`). Register your storefront's own code
components in `plasmic-init-client.tsx`.

## Running it

```bash
cp .env.local.example .env.local   # fill in PLASMIC_PROJECT_TOKEN, EP_CLIENT_ID, …
yarn install
yarn dev                            # http://localhost:3456
```

`yarn dev` serves 3456 deliberately. `lib/ep-auth.ts` defaults `baseURL` to
`http://localhost:3456`, and the origin gate rejects cart mutations from an
origin that isn't trusted — so a different port means silently failing writes.
To serve elsewhere, set `NEXT_PUBLIC_BASE_URL` to match.

`plasmic-init.ts` defaults to the "Elastic Path Storefront Starter" project on
Elastic Path's integration instance. `host` must be the **codegen** origin, not
the Studio origin — the Studio origin serves the SPA shell, so the loader fails
on it with `Error parsing JSON response: Unexpected token '<'`. Override
`PLASMIC_PROJECT_ID` and `PLASMIC_HOST` to point at your own project and
instance.

Under `next dev` the loader runs in preview mode and reads the project's latest
unpublished state, so Studio edits appear on reload. Production builds pin to
the last published version — anything unpublished is simply absent from the
bundle, which shows up as server queries not executing and components falling
back to their own client-side fetch.

## Payment methods

`lib/checkout-context.ts` registers Stripe only. A zero-total order completes
without a registered gateway: the server settles it with Elastic Path's
`manual` gateway.

The server allows `manual` for an order with a total only through a rule the
host supplies. To offer offline or invoice payment, register the Manual adapter
with an `allow` rule. The rule sees the selected account that
`checkoutContextFromSession` sets (`lib/checkout-context.ts` already uses it):

```ts
import { createManualAdapter } from "@elasticpath/plasmic-ep-commerce-elastic-path/server";

adapterRegistry.register(
  "manual",
  createManualAdapter({
    method: "purchase",
    // Your own check, e.g. an account approved for invoice terms.
    allow: async ({ cart, account }) =>
      account !== null && (await isApprovedForInvoice(account.id)),
  })
);

const ctx: SessionHandlerContext = {
  // ...
  ...checkoutContextFromSession(session),
};
```

Then add EP Manual Payment inside the EP Checkout Session Provider in Studio.
Without the rule, or when it returns anything but `true`, the server refuses
`manual` for that order before it creates one.

## Testing an unreleased package change

Registry versions can only ever exercise what has shipped. To run this app
against working-tree changes to the package, pack the package and install the
tarball:

```bash
# in plasmicpkgs/commerce-providers/elastic-path
pnpm build                        # seconds
npm pack --pack-destination /tmp

# here — point the dependency at the tarball, then reinstall from scratch
#   "@elasticpath/plasmic-ep-commerce-elastic-path":
#     "file:/tmp/elasticpath-plasmic-ep-commerce-elastic-path-<version>.tgz"
rm -rf node_modules yarn.lock .next && yarn install
```

**Do not use `yarn add file:../../plasmicpkgs/commerce-providers/elastic-path`.**
Yarn's `file:` protocol copies the linked package's `node_modules` *and* its
devDependencies into this tree, which lands a second `@plasmicapp/host` (1.0.233)
and a second React alongside the ones this app resolves. `DataProvider` comes
from `@plasmicapp/host`, so components publish into one copy's React context
while the loader reads `$ctx` from the other — data silently disappears from
`$ctx` with no error. `npm pack` respects `files: ["dist"]` and reproduces
exactly what npm publishes, giving a single copy of each.

Revert the `package.json` and `yarn.lock` changes before committing — this app
is meant to reflect what a customer installs.

> Under `next dev`, Next's RSC debug instrumentation serializes server-component
> locals — including the EP session and its access token — into the page source.
> That does not happen in `next build` output. Don't run a dev server on a shared
> host or against production Elastic Path credentials.

## Password recovery email

Password recovery request and password reset run in this storefront through
the Elastic Path package. The package does not send the recovery message and
does not register a webhook. The hosting application is responsible for
delivering recovery emails. It can use the standalone
[password-recovery webhook example](../ep-password-recovery-webhook/README.md)
as one implementation.

Point `RESET_PASSWORD_URL` at the full URL of the page that contains
**EP Account Password Reset Form Provider**. The recovery request page is a
separate page that contains **EP Account Password Recovery Request Form
Provider**. Neither page should sit inside an authenticated-only gate. A
shopper session, including an anonymous one, is still required when those
forms submit.
