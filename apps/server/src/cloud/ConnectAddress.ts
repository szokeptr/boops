/**
 * The name a person chose for this machine's Boops Connect address. The relay owns the names; this
 * service asks it with the environment's own credential, so any paired client can change it, and
 * moves existing artifact links to the new name.
 */
import {
  type ConnectAddress as ConnectAddressState,
  ConnectAddressError,
  type ConnectAddressSetInput,
} from "@t3tools/contracts";
import {
  type RelayCustomAddressProofPayload,
  RelayCustomAddressResponse,
} from "@t3tools/contracts/relay";
import {
  customAddressProblem,
  customAddressRefusalMessage,
  normalizeCustomAddress,
} from "@t3tools/shared/customAddress";
import { normalizeRelayIssuer, RELAY_CUSTOM_ADDRESS_TYP } from "@t3tools/shared/relayJwt";
import { withRelayClientTracing } from "@t3tools/shared/relayTracing";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import * as Artifacts from "../artifacts/Artifacts.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_ISSUER_SECRET,
  RELAY_URL_SECRET,
} from "./config.ts";
import { EnvironmentSigningKey } from "./environmentKeys.ts";
import { CloudManagedEndpointRuntime, publicHostname } from "./ManagedEndpointRuntime.ts";
import { filterRelayResponse, relayRequestError } from "./relayResponse.ts";

// The relay cuts its own requests off after 9 seconds.
const RELAY_TIMEOUT = "10 seconds";
const RELAY_RETRY_INTERVAL = "30 seconds";
/** Linking and unlinking happen elsewhere, so watchers look for a different link this often. */
const LINK_CHECK_INTERVAL = "5 seconds";
/** Cloudflare pushes new routes to the running connector within a few seconds. */
const ROUTE_POLL_INTERVAL = "500 millis";
const ROUTE_WAIT = "10 seconds";

const unavailable = (message: string) =>
  new ConnectAddressError({ reason: "unavailable", message });

export class ConnectAddress extends Context.Service<
  ConnectAddress,
  {
    /** The address now, then again after every change. */
    readonly observe: Stream.Stream<ConnectAddressState>;
    readonly set: (input: ConnectAddressSetInput) => Effect.Effect<void, ConnectAddressError>;
  }
>()("boops/cloud/ConnectAddress") {}

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const signingKey = yield* EnvironmentSigningKey;
  const random = yield* SecureRandom.SecureRandom;
  const httpClient = yield* HttpClient.HttpClient;
  const endpointRuntime = yield* CloudManagedEndpointRuntime;
  const artifacts = yield* Artifacts.Artifacts;
  const changes = yield* PubSub.unbounded<ConnectAddressState>();

  const readSecret = (name: string) =>
    secrets
      .get(name)
      .pipe(
        Effect.map(Option.map((bytes) => new TextDecoder().decode(bytes))),
        Effect.map(Option.getOrNull),
      );

  /** `label` absent only reads. Null when this machine has no tunnel to name. */
  const ask = Effect.fn("ConnectAddress.ask")(function* (label?: string | null) {
    const [tunnel, relayUrl, relayIssuer, cloudUserId, credential] = yield* Effect.all(
      [
        readSecret(CLOUD_ENDPOINT_RUNTIME_CONFIG),
        readSecret(RELAY_URL_SECRET),
        readSecret(RELAY_ISSUER_SECRET),
        readSecret(CLOUD_LINKED_USER_ID),
        readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
      ],
      { concurrency: 5 },
    );
    if (!tunnel || !relayUrl || !cloudUserId || !credential) return null;
    const environmentId = yield* environment.getEnvironmentId;
    const issuedAt = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
    const change = label === undefined ? {} : { label };
    const proof = yield* signingKey.sign({
      typ: RELAY_CUSTOM_ADDRESS_TYP,
      payload: {
        iss: `t3-env:${environmentId}`,
        aud: normalizeRelayIssuer(relayIssuer ?? relayUrl),
        sub: environmentId,
        jti: yield* random.uuidV4(),
        iat: issuedAt,
        exp: issuedAt + 60,
        environmentId,
        cloudUserId,
        ...change,
      } satisfies RelayCustomAddressProofPayload,
    });
    return yield* HttpClientRequest.post(
      `${relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/address`,
    ).pipe(
      HttpClientRequest.bearerToken(credential),
      HttpClientRequest.bodyJson({ cloudUserId, proof, ...change }),
      Effect.flatMap(httpClient.execute),
      Effect.flatMap(filterRelayResponse),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayCustomAddressResponse)),
      Effect.timeout(RELAY_TIMEOUT),
      Effect.mapError(relayRequestError),
      withRelayClientTracing,
    );
  });

  /** Shows artifact links under the address the connector serves, never one it does not. */
  const moveLinks = Effect.fn("ConnectAddress.moveLinks")(function* () {
    const host = publicHostname(yield* endpointRuntime.inspectConnector);
    if (host === null) return;
    yield* artifacts
      .moveShares(host)
      .pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Could not move artifact links to the new address", { cause }),
        ),
      );
  });

  const read = ask().pipe(
    Effect.map((answer): ConnectAddressState => {
      if (answer === null || answer.status === "refused") return { status: "off" };
      return { ...answer, status: "ready" };
    }),
    Effect.catchTags({
      // A relay without names, or one that no longer knows this link, refuses the question.
      RelayRequestError: (error) =>
        Effect.succeed<ConnectAddressState>({
          status: error.rejection === "unavailable" ? "unreachable" : "off",
        }),
    }),
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not read the Boops Connect address", { cause }).pipe(
        Effect.as<ConnectAddressState>({ status: "unreachable" }),
      ),
    ),
    Effect.tap((address) => (address.status === "ready" ? moveLinks() : Effect.void)),
  );
  const readUntilReached = Stream.fromEffectSchedule(
    read,
    Schedule.spaced(RELAY_RETRY_INTERVAL),
  ).pipe(
    Stream.takeUntil((address) => address.status !== "unreachable"),
    Stream.changesWith((before, after) => before.status === after.status),
  );

  const currentLink = Effect.all([
    readSecret(CLOUD_ENDPOINT_RUNTIME_CONFIG),
    readSecret(CLOUD_LINKED_USER_ID),
  ]).pipe(
    Effect.map((parts) => parts.join("\n")),
    Effect.orElseSucceed(() => ""),
  );
  const observe = Stream.unwrap(
    Effect.gen(function* () {
      const changed = yield* PubSub.subscribe(changes);
      return Stream.fromEffectSchedule(currentLink, Schedule.spaced(LINK_CHECK_INTERVAL)).pipe(
        Stream.changes,
        Stream.switchMap(() => readUntilReached),
        Stream.merge(Stream.fromSubscription(changed)),
      );
    }),
  );

  /** A saved name should open right away, so wait for the connector to serve it. */
  const untilRouted = (hostname: string | null) =>
    endpointRuntime.inspectConnector.pipe(
      Effect.repeat({
        schedule: Schedule.spaced(ROUTE_POLL_INTERVAL),
        until: (facts) => facts === null || (facts.customHostnames[0] ?? null) === hostname,
      }),
      Effect.timeoutOption(ROUTE_WAIT),
    );

  // Overlapping changes would each wait for their own routes and publish in the wrong order.
  const changeLock = yield* Semaphore.make(1);
  const set: ConnectAddress["Service"]["set"] = Effect.fn("ConnectAddress.set")(function* (input) {
    const label = input.label === null ? null : normalizeCustomAddress(input.label);
    const problem = label === null ? null : customAddressProblem(label);
    if (problem !== null) {
      return yield* new ConnectAddressError({
        reason: problem,
        message: customAddressRefusalMessage(problem),
      });
    }
    const answer = yield* ask(label).pipe(
      Effect.tapError((cause) => Effect.logWarning("Could not change the address", { cause })),
      Effect.mapError(() => unavailable("Could not reach Boops Connect. Try again in a moment.")),
    );
    if (answer === null) return yield* unavailable("Turn on Boops Connect for this machine first.");
    if (answer.status === "refused") {
      return yield* new ConnectAddressError({
        reason: answer.reason,
        message: customAddressRefusalMessage(answer.reason),
      });
    }
    const address: ConnectAddressState = { ...answer, status: "ready" };
    yield* untilRouted(answer.label === null ? null : `${answer.label}.${answer.domain}`);
    yield* moveLinks();
    yield* PubSub.publish(changes, address);
  }, changeLock.withPermits(1));

  return ConnectAddress.of({ observe, set });
});

export const layer = Layer.effect(ConnectAddress, make);
