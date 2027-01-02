/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as answers from "../answers.js";
import type * as audit from "../audit.js";
import type * as connections from "../connections.js";
import type * as crons from "../crons.js";
import type * as delegation from "../delegation.js";
import type * as deliveries from "../deliveries.js";
import type * as devices from "../devices.js";
import type * as items from "../items.js";
import type * as lib_accountData from "../lib/accountData.js";
import type * as lib_accountDeletion from "../lib/accountDeletion.js";
import type * as lib_agents from "../lib/agents.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_behalf from "../lib/behalf.js";
import type * as lib_callbackUrl from "../lib/callbackUrl.js";
import type * as lib_confine from "../lib/confine.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_delegation from "../lib/delegation.js";
import type * as lib_deliveries from "../lib/deliveries.js";
import type * as lib_edits from "../lib/edits.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_items from "../lib/items.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_linear from "../lib/linear.js";
import type * as lib_merge from "../lib/merge.js";
import type * as lib_notes from "../lib/notes.js";
import type * as lib_oauth from "../lib/oauth.js";
import type * as lib_pull from "../lib/pull.js";
import type * as lib_push from "../lib/push.js";
import type * as lib_recentSignIn from "../lib/recentSignIn.js";
import type * as lib_setup from "../lib/setup.js";
import type * as lib_sources from "../lib/sources.js";
import type * as lib_stableId from "../lib/stableId.js";
import type * as lib_stamps from "../lib/stamps.js";
import type * as lib_threadStarts from "../lib/threadStarts.js";
import type * as lib_tokens from "../lib/tokens.js";
import type * as lib_validators from "../lib/validators.js";
import type * as migrations from "../migrations.js";
import type * as notes from "../notes.js";
import type * as profiles from "../profiles.js";
import type * as prompts from "../prompts.js";
import type * as push from "../push.js";
import type * as refPreviews from "../refPreviews.js";
import type * as routes from "../routes.js";
import type * as settings from "../settings.js";
import type * as setupProposals from "../setupProposals.js";
import type * as sources from "../sources.js";
import type * as sync from "../sync.js";
import type * as testData from "../testData.js";
import type * as threadStarts from "../threadStarts.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  answers: typeof answers;
  audit: typeof audit;
  connections: typeof connections;
  crons: typeof crons;
  delegation: typeof delegation;
  deliveries: typeof deliveries;
  devices: typeof devices;
  items: typeof items;
  "lib/accountData": typeof lib_accountData;
  "lib/accountDeletion": typeof lib_accountDeletion;
  "lib/agents": typeof lib_agents;
  "lib/auth": typeof lib_auth;
  "lib/behalf": typeof lib_behalf;
  "lib/callbackUrl": typeof lib_callbackUrl;
  "lib/confine": typeof lib_confine;
  "lib/crypto": typeof lib_crypto;
  "lib/delegation": typeof lib_delegation;
  "lib/deliveries": typeof lib_deliveries;
  "lib/edits": typeof lib_edits;
  "lib/errors": typeof lib_errors;
  "lib/items": typeof lib_items;
  "lib/limits": typeof lib_limits;
  "lib/linear": typeof lib_linear;
  "lib/merge": typeof lib_merge;
  "lib/notes": typeof lib_notes;
  "lib/oauth": typeof lib_oauth;
  "lib/pull": typeof lib_pull;
  "lib/push": typeof lib_push;
  "lib/recentSignIn": typeof lib_recentSignIn;
  "lib/setup": typeof lib_setup;
  "lib/sources": typeof lib_sources;
  "lib/stableId": typeof lib_stableId;
  "lib/stamps": typeof lib_stamps;
  "lib/threadStarts": typeof lib_threadStarts;
  "lib/tokens": typeof lib_tokens;
  "lib/validators": typeof lib_validators;
  migrations: typeof migrations;
  notes: typeof notes;
  profiles: typeof profiles;
  prompts: typeof prompts;
  push: typeof push;
  refPreviews: typeof refPreviews;
  routes: typeof routes;
  settings: typeof settings;
  setupProposals: typeof setupProposals;
  sources: typeof sources;
  sync: typeof sync;
  testData: typeof testData;
  threadStarts: typeof threadStarts;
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

export declare const components: {
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
};
