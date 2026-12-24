import { WS_METHODS } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** The name a person chose for a machine's Boops Connect address, live after every change. */
export function createConnectAddressEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    address: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:connect-address",
      tag: WS_METHODS.connectAddressSubscribe,
    }),
    set: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:connect-address:set",
      tag: WS_METHODS.connectAddressSet,
    }),
  };
}
