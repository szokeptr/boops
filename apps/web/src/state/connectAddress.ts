import { createConnectAddressEnvironmentAtoms } from "@t3tools/client-runtime/state/connect-address";
import { AuthRelayReadScope, type EnvironmentId } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { useEnvironmentQuery } from "./query";
import { useEnvironmentScope } from "./session";

export const connectAddressEnvironment =
  createConnectAddressEnvironmentAtoms(connectionAtomRuntime);

/** The machine's chosen address, or null while it is loading or this session cannot read it. */
export function useConnectAddress(environmentId: EnvironmentId | null) {
  const canRead = useEnvironmentScope(environmentId, AuthRelayReadScope);
  return useEnvironmentQuery(
    environmentId !== null && canRead
      ? connectAddressEnvironment.address({ environmentId, input: {} })
      : null,
  ).data;
}
