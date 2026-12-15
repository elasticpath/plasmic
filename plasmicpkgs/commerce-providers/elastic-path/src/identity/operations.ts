import type { FormattedPrice } from "../utils/price";
import type { EpAccountSummary, EpSessionEnvelope } from "./session-shape";

export interface EpAccountLoginRequest {
  username: string;
  password: string;
  name?: string;
}

export interface EpAccountLoginResult extends EpSessionEnvelope {
  accounts: EpAccountSummary[];
  total: number;
}

export interface EpAccountRegisterRequest {
  username: string;
  password: string;
  name: string;
  email: string;
}

export interface EpAccountRosterResult {
  accounts: EpAccountSummary[];
  /** Across all pages, not the length of `accounts`. */
  total: number;
}

export interface EpAccountRosterRequest {
  limit?: number;
  offset?: number;
}

export interface EpSelectAccountRequest {
  /** `null` deselects. */
  accountId: string | null;
}

/** The authenticated member's profile. `id` is always the session's member id. */
export interface EpAccountMemberResult {
  id: string;
  name?: string;
  email?: string;
}

/** A profile edit. At least one field is required; omitted fields stay unchanged. */
export type EpAccountMemberUpdateRequest =
  | { name: string; email?: string }
  | { email: string; name?: string };

/**
 * A password change. Both values are sent as entered. The server derives
 * the member, username, and password profile.
 */
export interface EpAccountChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/** Success carries no fields. The shopper session is unchanged. */
export type EpAccountChangePasswordResult = Record<string, never>;

/**
 * A password-recovery request. `username` is the string the caller supplies.
 * This operation does not trim it. The recovery route does not trim or
 * normalize it either. The server derives the realm and password profile.
 */
export interface EpAccountRequestPasswordRecoveryRequest {
  username: string;
}

/** Success carries no fields. The shopper session is unchanged. */
export type EpAccountRequestPasswordRecoveryResult = Record<string, never>;

/**
 * A password reset. The three values are sent as supplied. This operation
 * does not trim them. Confirmation is checked by the form and is not sent.
 * The server derives the realm, password profile, member, and password-profile
 * record. It does not sign the shopper in.
 */
export interface EpAccountResetPasswordRequest {
  username: string;
  recoveryToken: string;
  newPassword: string;
}

/** Success carries no fields. The shopper session is unchanged. */
export type EpAccountResetPasswordResult = Record<string, never>;

/** One saved address of the selected organisation. */
export interface EpAccountAddress {
  id: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  instructions?: string;
  line_1?: string;
  line_2?: string;
  city?: string;
  county?: string;
  region?: string;
  postcode?: string;
  country?: string;
}

/** The selected organisation's saved addresses. `total` is `addresses.length`. */
export interface EpAccountAddressResult {
  addresses: EpAccountAddress[];
  total: number;
}

/** `OrderResponse.status` values this package will display. */
export type EpAccountOrderStatus =
  | "complete"
  | "incomplete"
  | "cancelled"
  | "processing";

/** `OrderResponse.payment` values this package will display. */
export type EpAccountOrderPayment =
  | "authorized"
  | "paid"
  | "unpaid"
  | "refunded"
  | "partially_paid"
  | "partially_authorized";

/** `OrderResponse.shipping` values this package will display. */
export type EpAccountOrderShipping = "unfulfilled" | "fulfilled";

/**
 * One order of the selected organisation. Only approved summary paths are
 * present, nested where Elastic Path nests them.
 */
export interface EpAccountOrder {
  id: string;
  order_number?: string;
  status?: EpAccountOrderStatus;
  payment?: EpAccountOrderPayment;
  shipping?: EpAccountOrderShipping;
  meta?: {
    timestamps?: {
      created_at?: string;
    };
    display_price?: {
      with_tax?: FormattedPrice;
    };
  };
}

/** The selected organisation's order history. `total` is `orders.length`. */
export interface EpAccountOrderResult {
  orders: EpAccountOrder[];
  total: number;
}

/**
 * One shopper-facing window. `limit` is 1–100. `offset` is 0–100000.
 * Both are required. The server rejects every other field.
 */
export interface EpAccountOrderPageRequest {
  limit: number;
  offset: number;
}

/**
 * Navigation for one raw window. `hasNextPage` means another raw window may
 * exist. It does not mean that window contains an authorized order.
 */
export interface EpAccountOrderPageInfo {
  limit: number;
  offset: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/**
 * Sanitized orders from one raw window. `total` is `orders.length` for this
 * window, not the size of the history.
 */
export interface EpAccountOrderPageResult {
  orders: EpAccountOrder[];
  total: number;
  page: EpAccountOrderPageInfo;
}

/** One order of the selected organisation. The server trims and checks `id`. */
export interface EpAccountOrderReadRequest {
  id: string;
}

/** The order contact. Name and email only. */
export interface EpAccountOrderContact {
  name?: string;
  email?: string;
}

/**
 * A shipping or billing address. `phone_number` and `instructions` are copied
 * from the shipping address only.
 */
export interface EpAccountOrderAddress {
  first_name?: string;
  last_name?: string;
  company_name?: string;
  line_1?: string;
  line_2?: string;
  line_3?: string;
  city?: string;
  county?: string;
  region?: string;
  postcode?: string;
  country?: string;
  phone_number?: string;
  instructions?: string;
}

/** One line of an order, including a shipping line. */
export interface EpAccountOrderItem {
  id: string;
  name?: string;
  sku?: string;
  quantity?: number;
  product_id?: string;
  meta?: {
    display_price?: {
      with_tax?: {
        unit?: FormattedPrice;
        value?: FormattedPrice;
      };
    };
  };
}

/**
 * One authorized order. The summary fields are an `EpAccountOrder`. Contact,
 * addresses, and items are added only after the account relationship matches.
 */
export interface EpAccountOrderDetail extends EpAccountOrder {
  contact?: EpAccountOrderContact;
  shipping_address?: EpAccountOrderAddress;
  billing_address?: EpAccountOrderAddress;
  items: EpAccountOrderItem[];
}

/** Package guard. Elastic Path's own offset ceiling is not this number. */
export const EP_ACCOUNT_ORDER_PAGE_OFFSET_MAX = 100_000;

/** Elastic Path rejects a `page[limit]` above this. */
export const EP_ACCOUNT_ORDER_PAGE_LIMIT_MAX = 100;

/** The saved address to delete. The server trims `id` and chooses the account. */
export interface EpAccountAddressDeleteRequest {
  id: string;
}

/** A saved-address edit. `id` names the address. */
export interface EpAccountAddressUpdateRequest {
  id: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  instructions?: string;
  line_1?: string;
  line_2?: string;
  city?: string;
  county?: string;
  region?: string;
  postcode?: string;
  country?: string;
}

/** A saved address to create. At least one field is required at runtime. */
export interface EpAccountAddressCreateRequest {
  name?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  instructions?: string;
  line_1?: string;
  line_2?: string;
  city?: string;
  county?: string;
  region?: string;
  postcode?: string;
  country?: string;
}

/**
 * The identity operations. `void` marks one that takes no input; a union with
 * `void` marks one whose input is optional.
 */
export interface EpIdentityOperations {
  getSession: { request: void; response: EpSessionEnvelope | null };
  signInAnonymously: { request: void; response: EpSessionEnvelope };
  refresh: { request: void; response: EpSessionEnvelope };
  login: { request: EpAccountLoginRequest; response: EpAccountLoginResult };
  register: {
    request: EpAccountRegisterRequest;
    response: EpAccountLoginResult;
  };
  roster: {
    request: EpAccountRosterRequest | void;
    response: EpAccountRosterResult;
  };
  selectAccount: {
    request: EpSelectAccountRequest;
    response: EpSessionEnvelope;
  };
  rollAccount: { request: void; response: EpSessionEnvelope };
  logout: { request: void; response: EpSessionEnvelope };
  member: { request: void; response: EpAccountMemberResult };
  accountAddresses: { request: void; response: EpAccountAddressResult };
  accountOrders: { request: void; response: EpAccountOrderResult };
  accountOrderPage: {
    request: EpAccountOrderPageRequest;
    response: EpAccountOrderPageResult;
  };
  accountOrder: {
    request: EpAccountOrderReadRequest;
    response: EpAccountOrderDetail;
  };
  createAccountAddress: {
    request: EpAccountAddressCreateRequest;
    response: EpAccountAddress;
  };
  deleteAccountAddress: {
    request: EpAccountAddressDeleteRequest;
    response: { id: string };
  };
  updateAccountAddress: {
    request: EpAccountAddressUpdateRequest;
    response: EpAccountAddress;
  };
  updateMember: {
    request: EpAccountMemberUpdateRequest;
    response: EpAccountMemberResult;
  };
  changePassword: {
    request: EpAccountChangePasswordRequest;
    response: EpAccountChangePasswordResult;
  };
  requestPasswordRecovery: {
    request: EpAccountRequestPasswordRecoveryRequest;
    response: EpAccountRequestPasswordRecoveryResult;
  };
  resetPassword: {
    request: EpAccountResetPasswordRequest;
    response: EpAccountResetPasswordResult;
  };
}

export type EpIdentityOperationName = keyof EpIdentityOperations;

export interface EpIdentityRoute {
  readonly path: string;
  readonly method: "GET" | "POST";
}

/**
 * Paths under `/api/ep`, where the auth handler is mounted. `/get-session` is
 * better-auth's own endpoint; the rest are the plugin's, hence the second `/ep`.
 */
export const EP_IDENTITY_ROUTES: {
  readonly [K in EpIdentityOperationName]: EpIdentityRoute;
} = {
  getSession: { path: "/get-session", method: "GET" },
  signInAnonymously: { path: "/ep/anonymous", method: "POST" },
  refresh: { path: "/ep/refresh", method: "POST" },
  login: { path: "/ep/account/login", method: "POST" },
  register: { path: "/ep/account/register", method: "POST" },
  roster: { path: "/ep/account/roster", method: "POST" },
  selectAccount: { path: "/ep/account/select", method: "POST" },
  rollAccount: { path: "/ep/account/roll", method: "POST" },
  logout: { path: "/ep/account/logout", method: "POST" },
  member: { path: "/ep/account/member", method: "POST" },
  accountAddresses: { path: "/ep/account/addresses", method: "POST" },
  accountOrders: { path: "/ep/account/orders", method: "POST" },
  accountOrderPage: { path: "/ep/account/orders/page", method: "POST" },
  accountOrder: { path: "/ep/account/orders/read", method: "POST" },
  createAccountAddress: {
    path: "/ep/account/addresses/create",
    method: "POST",
  },
  deleteAccountAddress: {
    path: "/ep/account/addresses/delete",
    method: "POST",
  },
  updateAccountAddress: {
    path: "/ep/account/addresses/update",
    method: "POST",
  },
  updateMember: { path: "/ep/account/member/update", method: "POST" },
  changePassword: { path: "/ep/account/password/change", method: "POST" },
  requestPasswordRecovery: {
    path: "/ep/account/password/recovery/request",
    method: "POST",
  },
  resetPassword: {
    path: "/ep/account/password/recovery/reset",
    method: "POST",
  },
};

export const EP_IDENTITY_OPERATION_NAMES = Object.keys(
  EP_IDENTITY_ROUTES
) as EpIdentityOperationName[];

/**
 * What an endpoint returns before `createEpAuthRoutes` redacts it. Session
 * keys stay loose because the stored session is wider than what the client
 * sees; every other key is checked exactly.
 */
export type EpIdentityPayload<K extends EpIdentityOperationName> =
  NonNullable<EpIdentityOperations[K]["response"]> extends EpSessionEnvelope
    ? Omit<
        NonNullable<EpIdentityOperations[K]["response"]>,
        "session" | "user"
      > & { session: Record<string, unknown>; user: Record<string, unknown> }
    : NonNullable<EpIdentityOperations[K]["response"]>;

/** Hands `payload` straight back; the work is the type argument. */
export function epIdentityPayload<K extends EpIdentityOperationName>(
  operation: K,
  payload: EpIdentityPayload<K>
): EpIdentityPayload<K> {
  void operation;
  return payload;
}

type RequestOf<K extends EpIdentityOperationName> =
  EpIdentityOperations[K]["request"];

type ArgsOf<K extends EpIdentityOperationName> = [RequestOf<K>] extends [void]
  ? []
  : void extends RequestOf<K>
  ? [input?: Exclude<RequestOf<K>, void>]
  : [input: RequestOf<K>];

export type EpIdentityClient = {
  [K in EpIdentityOperationName]: (
    ...args: ArgsOf<K>
  ) => Promise<EpIdentityOperations[K]["response"]>;
};
