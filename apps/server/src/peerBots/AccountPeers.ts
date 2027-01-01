import {
  EnvironmentId,
  PeerBotAnswer,
  PeerBotIdentity,
  PeerBotProofPayload,
  type PeerBotRequest,
} from "@t3tools/contracts";
import {
  type RelayAccountEnvironmentsProofPayload,
  type RelayAccountEnvironmentsRequest,
  RelayListEnvironmentsResponse,
} from "@t3tools/contracts/relay";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import {
  decodeRelayJwt,
  normalizeRelayIssuer,
  PEER_BOTS_TYP,
  RELAY_ACCOUNT_ENVIRONMENTS_TYP,
  verifyRelayJwt,
} from "@t3tools/shared/relayJwt";
import { withRelayClientTracing } from "@t3tools/shared/relayTracing";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Signature from "effect/crypto/Signature";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as CliTokenManager from "../cloud/CliTokenManager.ts";
import {
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_ISSUER_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import { EnvironmentSigningKey } from "../cloud/environmentKeys.ts";
import { filterRelayResponse, relayRequestError } from "../cloud/relayResponse.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";

const LIST_FRESH_MILLIS = Duration.toMillis("5 minutes");
/** A relay outage must not silence machines it vouched for a moment ago, nor keep an unlinked one. */
const LIST_STALE_MILLIS = Duration.toMillis("1 hour");
/** How often a machine the list lacks, or a key that does not fit, may cause another look. */
const RECHECK_MILLIS = Duration.toMillis("30 seconds");
const RELAY_TIMEOUT = "5 seconds";
/** Every bot that asks waits for one lookup, so it is capped as a whole. */
const LOOK_TIMEOUT = "8 seconds";
const KEY_FRESH_MILLIS = Duration.toMillis("1 hour");
const PEER_TIMEOUT = "10 seconds";
const PROOF_SECONDS = 60;

/** Another machine on the account, as the relay lists it. */
export interface AccountPeer {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly url: string;
}

/** Why this machine cannot tell which others are on the account. */
export class AccountPeersUnavailableError extends Schema.TaggedError<AccountPeersUnavailableError>()(
  "AccountPeersUnavailableError",
  {
    /** `unsupported`: linked from an app, and the relay cannot answer the machine itself yet. */
    reason: Schema.Literals(["not-linked", "unsupported", "unreachable"]),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "not-linked":
        return "This machine is not linked to Boops Connect.";
      case "unsupported":
        return "This machine cannot see the account's other machines yet. Run `boops connect login` on it to allow that.";
      case "unreachable":
        return "Boops Connect did not answer, so the account's other machines could not be looked up.";
    }
  }
}

/** Another machine did not take a request. Only `rejected` is final. */
export class PeerCallError extends Schema.TaggedError<PeerCallError>()("PeerCallError", {
  reason: Schema.Literals(["offline", "outdated", "busy", "rejected"]),
  label: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    switch (this.reason) {
      case "offline":
        return `${this.label} is offline.`;
      case "outdated":
        return `${this.label} runs a Boops version that cannot talk to bots on other machines. Update it.`;
      case "busy":
        return `${this.label} answered but could not check this machine right now.`;
      case "rejected":
        return `${this.label} did not accept this machine. Check that both are linked to the same Boops Connect account and that their clocks are right.`;
    }
  }
}

/** A request that does not prove it comes from another machine on this account. */
export class PeerProofRejectedError extends Schema.TaggedError<PeerProofRejectedError>()(
  "PeerProofRejectedError",
  { cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return "This request does not come from a machine on the same Boops Connect account.";
  }
}

/** The proof could not be checked now; the sender may try again. */
export class PeerProofUncheckedError extends Schema.TaggedError<PeerProofUncheckedError>()(
  "PeerProofUncheckedError",
  { cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return "This machine could not check who sent the request. Try again later.";
  }
}

/**
 * Signed requests between the machines on one Boops Connect account. The relay only says which
 * machines those are and where; each proves itself with its environment key, read from the address
 * the relay lists for it. Nothing is stored, so leaving the account ends a machine's access.
 */
export class AccountPeers extends Context.Service<
  AccountPeers,
  {
    readonly identity: Effect.Effect<PeerBotIdentity>;
    /** The account's other machines that have an address, online or not. */
    readonly others: Effect.Effect<ReadonlyArray<AccountPeer>, AccountPeersUnavailableError>;
    readonly call: (
      peer: AccountPeer,
      request: PeerBotRequest,
    ) => Effect.Effect<PeerBotAnswer, PeerCallError | AccountPeersUnavailableError>;
    /** The machine that signed `proof` for this one, and what it asks. */
    readonly verify: (
      proof: string,
    ) => Effect.Effect<
      { readonly peer: AccountPeer; readonly request: PeerBotRequest },
      PeerProofRejectedError | PeerProofUncheckedError
    >;
  }
>()("boops/peerBots/AccountPeers") {}

interface Account {
  readonly cloudUserId: string;
  readonly relayUrl: string;
  readonly relayIssuer: string;
  readonly credential: string;
}

interface Listed {
  readonly cloudUserId: string;
  readonly peers: ReadonlyArray<AccountPeer>;
  readonly at: number;
}

const environmentIssuer = (environmentId: EnvironmentId) => `t3-env:${environmentId}`;

/**
 * The origin to reach a listed machine at, or null for one without a tunnel. Only a relay that is
 * itself on this machine, as in tests, may hand out plain local addresses.
 */
const peerUrl = (
  endpoint: { readonly httpBaseUrl: string; readonly providerKind: string },
  relayUrl: string,
): string | null => {
  const url = URL.parse(endpoint.httpBaseUrl);
  if (url === null || endpoint.providerKind === "manual") return null;
  if (url.protocol === "https:") return url.origin;
  const relay = URL.parse(relayUrl);
  return url.protocol === "http:" &&
    isLocalLoopbackHost(url.hostname) &&
    relay !== null &&
    isLocalLoopbackHost(relay.hostname)
    ? url.origin
    : null;
};

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const signingKey = yield* EnvironmentSigningKey;
  const signature = yield* Signature.Signature;
  const cliTokens = yield* CliTokenManager.CloudCliTokenManager;
  const random = yield* SecureRandom.SecureRandom;
  const httpClient = yield* HttpClient.HttpClient;
  // A redirect could carry a signed message to an address the relay never listed.
  const peerHttpClient = HttpClient.transform(httpClient, (response) =>
    Effect.provideService(response, FetchHttpClient.RequestInit, { redirect: "manual" }),
  );
  const environmentId = yield* environment.getEnvironmentId;

  const readSecret = (name: string) =>
    secrets
      .get(name)
      .pipe(
        Effect.map((value) =>
          Option.isSome(value) && value.value.length > 0
            ? new TextDecoder().decode(value.value)
            : null,
        ),
      );

  const account = Effect.gen(function* () {
    const [cloudUserId, relayUrl, relayIssuer, credential, revoked] = yield* Effect.all(
      [
        readSecret(CLOUD_LINKED_USER_ID),
        readSecret(RELAY_URL_SECRET),
        readSecret(RELAY_ISSUER_SECRET),
        readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
        readSecret(CLOUD_LINK_REVOKED),
      ],
      { concurrency: 5 },
    ).pipe(
      Effect.mapError((cause) => new AccountPeersUnavailableError({ reason: "not-linked", cause })),
    );
    if (!cloudUserId || !relayUrl || !credential || revoked !== null) {
      return yield* new AccountPeersUnavailableError({ reason: "not-linked" });
    }
    return {
      cloudUserId,
      relayUrl,
      relayIssuer: normalizeRelayIssuer(relayIssuer ?? relayUrl),
      credential,
    } satisfies Account;
  });

  const claims = Effect.fnUntraced(function* (audience: string, subject: string) {
    const issuedAt = Math.floor((yield* Clock.currentTimeMillis) / 1_000);
    return {
      iss: environmentIssuer(environmentId),
      aud: audience,
      sub: subject,
      jti: yield* random.uuidV4(),
      iat: issuedAt,
      exp: issuedAt + PROOF_SECONDS,
    };
  });

  const askRelay = (request: HttpClientRequest.HttpClientRequest) =>
    httpClient.execute(request).pipe(
      Effect.flatMap(filterRelayResponse),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayListEnvironmentsResponse)),
      Effect.timeout(RELAY_TIMEOUT),
      Effect.mapError(relayRequestError),
      withRelayClientTracing,
      Effect.map((response) => response.environments),
    );

  /** With this machine's own Boops Connect sign-in, which machines linked from the command line have. */
  const askAsUser = Effect.fn("AccountPeers.askAsUser")(function* (linked: Account) {
    const token = yield* cliTokens.getExisting;
    if (Option.isNone(token)) return null;
    return yield* askRelay(
      HttpClientRequest.get(`${linked.relayUrl}/v1/environments`).pipe(
        HttpClientRequest.bearerToken(token.value.accessToken),
      ),
    );
  });

  /** With the environment's own credential, which every linked machine has. */
  const askAsEnvironment = Effect.fn("AccountPeers.askAsEnvironment")(function* (linked: Account) {
    const proof = yield* signingKey.sign({
      typ: RELAY_ACCOUNT_ENVIRONMENTS_TYP,
      payload: {
        ...(yield* claims(linked.relayIssuer, environmentId)),
        environmentId,
        cloudUserId: linked.cloudUserId,
      } satisfies RelayAccountEnvironmentsProofPayload,
    });
    const request = yield* HttpClientRequest.post(
      `${linked.relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/account-environments`,
    ).pipe(
      HttpClientRequest.bearerToken(linked.credential),
      HttpClientRequest.bodyJson({
        cloudUserId: linked.cloudUserId,
        proof,
      } satisfies RelayAccountEnvironmentsRequest),
    );
    return yield* askRelay(request);
  });

  const look = Effect.fn("AccountPeers.look")(function* (linked: Account) {
    const asUser = yield* askAsUser(linked).pipe(
      Effect.catch((cause) =>
        Effect.logDebug("Could not list the account's machines with the stored sign-in", {
          cause,
        }).pipe(Effect.as(null)),
      ),
    );
    // A sign-in to another account lists machines that are not this one's siblings.
    const environments = asUser?.some((listed) => listed.environmentId === environmentId)
      ? asUser
      : yield* askAsEnvironment(linked).pipe(
          Effect.mapError((cause) =>
            cause._tag === "RelayRequestError" && cause.rejection !== "unavailable"
              ? new AccountPeersUnavailableError({ reason: "unsupported", cause })
              : new AccountPeersUnavailableError({ reason: "unreachable", cause }),
          ),
        );
    return environments.flatMap((listed): ReadonlyArray<AccountPeer> => {
      const url = peerUrl(listed.endpoint, linked.relayUrl);
      return listed.environmentId === environmentId || url === null
        ? []
        : [{ environmentId: listed.environmentId, label: listed.label, url }];
    });
  });

  let listed: Listed | undefined;
  let failure: { readonly error: AccountPeersUnavailableError; readonly at: number } | undefined;
  const lookLock = yield* Semaphore.make(1);

  /** The account's other machines, looked up again once the last look is older than `maxAge`. */
  const othersWithin = Effect.fn("AccountPeers.othersWithin")(function* (maxAge: number) {
    const linked = yield* account;
    const now = yield* Clock.currentTimeMillis;
    // Another account may have been linked since the last look.
    const last = listed?.cloudUserId === linked.cloudUserId ? listed : undefined;
    if (last !== undefined && now - last.at < maxAge) return last.peers;
    const looking =
      failure !== undefined && now - failure.at < RECHECK_MILLIS
        ? Effect.fail(failure.error)
        : look(linked).pipe(
            Effect.timeoutOrElse({
              duration: LOOK_TIMEOUT,
              orElse: () =>
                Effect.fail(new AccountPeersUnavailableError({ reason: "unreachable" })),
            }),
            Effect.tapError((error) =>
              Effect.sync(() => {
                failure = { error, at: now };
              }),
            ),
          );
    return yield* looking.pipe(
      Effect.tap((peers) =>
        Effect.sync(() => {
          listed = { cloudUserId: linked.cloudUserId, peers, at: now };
          failure = undefined;
        }),
      ),
      Effect.catchTags({
        AccountPeersUnavailableError: (error) =>
          last !== undefined && error.reason === "unreachable" && now - last.at < LIST_STALE_MILLIS
            ? Effect.succeed(last.peers)
            : Effect.fail(error),
      }),
    );
  }, lookLock.withPermits(1));

  const keys = new Map<EnvironmentId, { readonly url: string; readonly key: string; at: number }>();

  /** The key a machine signs with, read from the address the relay lists for it. */
  const keyOf = Effect.fn("AccountPeers.keyOf")(function* (peer: AccountPeer, maxAge: number) {
    const now = yield* Clock.currentTimeMillis;
    const known = keys.get(peer.environmentId);
    if (known !== undefined && known.url === peer.url && now - known.at < maxAge) return known.key;
    const found = yield* peerHttpClient
      .execute(HttpClientRequest.get(`${peer.url}/api/peer-bots/identity`))
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(PeerBotIdentity)),
        Effect.timeout(PEER_TIMEOUT),
      );
    if (found.environmentId !== peer.environmentId) {
      return yield* new PeerProofRejectedError({});
    }
    keys.set(peer.environmentId, { url: peer.url, key: found.publicKey, at: now });
    return found.publicKey;
  });

  const call: AccountPeers["Service"]["call"] = Effect.fn("AccountPeers.call")(
    function* (peer, request) {
      const linked = yield* account;
      const failed = (reason: PeerCallError["reason"], cause?: unknown) =>
        new PeerCallError({
          reason,
          label: peer.label,
          ...(cause === undefined ? {} : { cause }),
        });
      const proof = yield* signingKey
        .sign({
          typ: PEER_BOTS_TYP,
          payload: {
            ...(yield* claims(environmentIssuer(peer.environmentId), linked.cloudUserId).pipe(
              Effect.mapError((cause) => failed("busy", cause)),
            )),
            request,
          } satisfies PeerBotProofPayload,
        })
        .pipe(Effect.mapError((cause) => failed("busy", cause)));
      const response = yield* HttpClientRequest.post(`${peer.url}/api/peer-bots`).pipe(
        HttpClientRequest.bodyJson({ proof }),
        Effect.flatMap(peerHttpClient.execute),
        Effect.timeout(PEER_TIMEOUT),
        Effect.mapError((cause) => failed("offline", cause)),
      );
      if (response.status === 200) {
        return yield* HttpClientResponse.schemaBodyJson(PeerBotAnswer)(response).pipe(
          Effect.timeout(PEER_TIMEOUT),
          Effect.mapError((cause) => failed("outdated", cause)),
        );
      }
      if (response.status === 401) return yield* failed("rejected");
      if (response.status === 500) return yield* failed("busy");
      // An older server has no such route. Anything else comes from the tunnel, not from Boops.
      return yield* failed([400, 404, 405].includes(response.status) ? "outdated" : "offline");
    },
  );

  const verify: AccountPeers["Service"]["verify"] = Effect.fn("AccountPeers.verify")(
    function* (proof) {
      const linked = yield* account.pipe(Effect.mapError(() => new PeerProofRejectedError({})));
      // Unverified, and only used to turn strangers away before asking anyone about them.
      const claimed = yield* decodeRelayJwt(proof).pipe(
        Effect.mapError((cause) => new PeerProofRejectedError({ cause })),
      );
      if (
        claimed.aud !== environmentIssuer(environmentId) ||
        claimed.sub !== linked.cloudUserId ||
        typeof claimed.iss !== "string"
      ) {
        return yield* new PeerProofRejectedError({});
      }
      const unchecked = (cause: unknown) => new PeerProofUncheckedError({ cause });
      const find = (maxAge: number) =>
        othersWithin(maxAge).pipe(
          Effect.mapError(unchecked),
          Effect.map((peers) =>
            peers.find((peer) => environmentIssuer(peer.environmentId) === claimed.iss),
          ),
        );
      const peer = (yield* find(LIST_FRESH_MILLIS)) ?? (yield* find(RECHECK_MILLIS));
      if (peer === undefined) return yield* new PeerProofRejectedError({});
      const verifyWithin = (maxAge: number) =>
        keyOf(peer, maxAge).pipe(
          Effect.mapError((cause) =>
            cause._tag === "PeerProofRejectedError" ? cause : unchecked(cause),
          ),
          Effect.flatMap((publicKey) =>
            verifyRelayJwt(PeerBotProofPayload, {
              publicKey,
              token: proof,
              typ: PEER_BOTS_TYP,
              issuer: environmentIssuer(peer.environmentId),
              audience: environmentIssuer(environmentId),
              maxTokenAge: "2 minutes",
            }).pipe(
              Effect.provideService(Signature.Signature, signature),
              Effect.mapError((cause) => new PeerProofRejectedError({ cause })),
            ),
          ),
        );
      const verified = yield* verifyWithin(KEY_FRESH_MILLIS).pipe(
        // A reinstalled machine keeps its address but signs with a new key.
        Effect.catchTags({ PeerProofRejectedError: () => verifyWithin(RECHECK_MILLIS) }),
      );
      return { peer, request: verified.request };
    },
  );

  return AccountPeers.of({
    identity: Effect.succeed({ environmentId, publicKey: signingKey.publicKey }),
    others: othersWithin(LIST_FRESH_MILLIS),
    call,
    verify,
  });
});

export const layer = Layer.effect(AccountPeers, make);
