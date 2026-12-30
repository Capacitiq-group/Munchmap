/**
 * Server-only PocketBase client wiring.
 *
 * Two clients, one rule each:
 *  - superuserPb(): for domain writes/reads that collection rules lock down
 *    (registration, MFA secrets, verification state, login events). Never
 *    decides authorisation — that is domain logic in @munchmap/api.
 *  - userPb(token): rule-filtered client acting as the signed-in user; one
 *    instance per request. Used e.g. to read the restaurant's orders with the
 *    user's own token.
 */

import { getSuperuserClient, createUserClient, type PocketBaseEnv } from "@munchmap/types";
import { getPocketbaseEnv } from "@munchmap/api";
import type PocketBase from "pocketbase";

export async function superuserPb(): Promise<PocketBase> {
  return getSuperuserClient(env());
}

export function userPb(token: string | null): PocketBase {
  return createUserClient(env(), token ?? undefined);
}

function env(): PocketBaseEnv {
  return getPocketbaseEnv();
}
