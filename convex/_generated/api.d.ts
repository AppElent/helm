/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as answers from "../answers.js";
import type * as audit from "../audit.js";
import type * as connections from "../connections.js";
import type * as crons from "../crons.js";
import type * as deliveries from "../deliveries.js";
import type * as devices from "../devices.js";
import type * as items from "../items.js";
import type * as jobFailures from "../jobFailures.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_callbackUrl from "../lib/callbackUrl.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_deliveries from "../lib/deliveries.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_items from "../lib/items.js";
import type * as lib_oauth from "../lib/oauth.js";
import type * as lib_recentSignIn from "../lib/recentSignIn.js";
import type * as lib_validators from "../lib/validators.js";
import type * as profiles from "../profiles.js";
import type * as routes from "../routes.js";
import type * as settings from "../settings.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  answers: typeof answers;
  audit: typeof audit;
  connections: typeof connections;
  crons: typeof crons;
  deliveries: typeof deliveries;
  devices: typeof devices;
  items: typeof items;
  jobFailures: typeof jobFailures;
  "lib/auth": typeof lib_auth;
  "lib/callbackUrl": typeof lib_callbackUrl;
  "lib/crypto": typeof lib_crypto;
  "lib/deliveries": typeof lib_deliveries;
  "lib/errors": typeof lib_errors;
  "lib/items": typeof lib_items;
  "lib/oauth": typeof lib_oauth;
  "lib/recentSignIn": typeof lib_recentSignIn;
  "lib/validators": typeof lib_validators;
  profiles: typeof profiles;
  routes: typeof routes;
  settings: typeof settings;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
