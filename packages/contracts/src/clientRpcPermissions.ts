import {
  AuthAccessWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
  AuthSettingsWriteScope,
  AuthSourceControlWriteScope,
  AuthTerminalOperateScope,
  type AuthEnvironmentScope,
} from "./auth.ts";
import { ORCHESTRATION_V2_WS_METHODS } from "./orchestrationV2.ts";
import { WS_METHODS } from "./rpc.ts";

/** Incremental client enforcement; the server still authorizes every request. */
export const CLIENT_GUARDED_RPC_SCOPES = {
  [WS_METHODS.previewClose]: AuthPreviewOperateScope,
  // Stopping a server signals its processes, as closing a terminal does.
  [WS_METHODS.previewStopLocalServer]: AuthTerminalOperateScope,
  [WS_METHODS.serverRunStorageCleanup]: AuthSettingsWriteScope,
  [WS_METHODS.serverCheckOtlpEndpoint]: AuthSettingsWriteScope,
  [WS_METHODS.serverCheckSecretSource]: AuthSettingsWriteScope,
  [WS_METHODS.serverRefreshProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.projectsCreateFromThread]: AuthOrchestrationOperateScope,
  [WS_METHODS.botsCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.botsArchive]: AuthOrchestrationOperateScope,
  [WS_METHODS.botsUnarchive]: AuthOrchestrationOperateScope,
  [WS_METHODS.botsDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.botsCallStart]: AuthOrchestrationOperateScope,
  [WS_METHODS.botsCallEnd]: AuthOrchestrationOperateScope,
  // Room rules (who may create, add or remove) are the Rooms service's; these are the floor.
  [WS_METHODS.roomsCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsRename]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsAddParticipant]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsSetListening]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsRemoveParticipant]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsSetArchived]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsPost]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsRespond]: AuthOrchestrationOperateScope,
  [WS_METHODS.roomsInterrupt]: AuthOrchestrationOperateScope,
  // Inviting someone hands them access to this environment, like a pairing link.
  [WS_METHODS.membersInvite]: AuthAccessWriteScope,
  [WS_METHODS.membersUpdate]: AuthAccessWriteScope,
  [WS_METHODS.membersRemove]: AuthAccessWriteScope,
  [WS_METHODS.membersSetBotAccess]: AuthAccessWriteScope,
  [WS_METHODS.membersSetBotConnectionAccess]: AuthAccessWriteScope,
  [WS_METHODS.vcsPull]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsInit]: AuthSourceControlWriteScope,

  [WS_METHODS.scheduledTasksUpsert]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksSetEnabled]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRunNow]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRotateWebhookToken]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: AuthOrchestrationOperateScope,
  // Force stop kills agent processes, as Stop on a terminal does.
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: AuthOrchestrationOperateScope,
  // A guest link hands thread access to someone outside, like a pairing link.
  [WS_METHODS.guestShareCreate]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksLink]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksUnlink]: AuthAccessWriteScope,
  // A link lets every agent here reach the other environment: Settings' bar.
  [WS_METHODS.peerLinksAnswerRequest]: AuthAccessWriteScope,
  // Connections hold third-party credentials and decide what bots can reach, as settings do.
  [WS_METHODS.connectorsStartOAuth]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsAddConnection]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsRename]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsReauthenticate]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsDisconnect]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsRemove]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsTest]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsSetBotConnection]: AuthSettingsWriteScope,
  [WS_METHODS.secretVaultsCreate]: AuthSettingsWriteScope,
  [WS_METHODS.secretVaultsRename]: AuthSettingsWriteScope,
  [WS_METHODS.secretVaultsRemove]: AuthSettingsWriteScope,
  [WS_METHODS.secretVaultsSetBot]: AuthSettingsWriteScope,
  [WS_METHODS.secretVaultsPutEntry]: AuthSettingsWriteScope,
  [WS_METHODS.secretVaultsRemoveEntry]: AuthSettingsWriteScope,
  [WS_METHODS.connectorsAnswerRequest]: AuthSettingsWriteScope,
  // Probing sends a request to a URL the client names.
  [WS_METHODS.connectorsDetectAuth]: AuthSettingsWriteScope,
} as const;
export type ClientGuardedRpcTag = keyof typeof CLIENT_GUARDED_RPC_SCOPES;

/** `input` is unused today; callers pass it so a method's scope can depend on its payload. */
export function clientRpcRequiredScopes(
  method: string,
  _input?: unknown,
): readonly AuthEnvironmentScope[] {
  return Object.hasOwn(CLIENT_GUARDED_RPC_SCOPES, method)
    ? [CLIENT_GUARDED_RPC_SCOPES[method as ClientGuardedRpcTag]]
    : [];
}
