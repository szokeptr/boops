import type {
  ProviderApprovalDecision,
  ProviderApprovalOption,
  RuntimeRequestId,
} from "@t3tools/contracts";
import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
} from "@t3tools/client-runtime/state/thread-requests";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import type { PendingApproval } from "../../lib/threadActivity";

export interface PendingApprovalCardProps {
  readonly canOperateThread: boolean;
  readonly approval: PendingApproval;
  readonly respondingApprovalId: RuntimeRequestId | null;
  /** What to do about a request that can no longer be answered. */
  readonly goneHint?: string;
  readonly onRespond: (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
  ) => Promise<unknown>;
}

const DEFAULT_APPROVAL_OPTIONS: ReadonlyArray<ProviderApprovalOption> = [
  { decision: "accept", label: "Allow once" },
  { decision: "acceptForSession", label: "Allow for this session" },
  { decision: "decline", label: "Decline" },
];
const DETAIL_MAX_HEIGHT = 160;

/** What an approval is about and its answers; the pill's face below it says who asks. */
export function PendingApprovalCard(props: PendingApprovalCardProps) {
  const { approval } = props;
  const options = approval.options ?? DEFAULT_APPROVAL_OPTIONS;
  const [explained, setExplained] = useState(false);
  const canRespond = approval.responseCapability === "live";
  const disabled =
    !canRespond || !props.canOperateThread || props.respondingApprovalId === approval.requestId;
  const warning = options.find((option) => option.warning)?.warning;
  const pair = (decision: ProviderApprovalDecision) => options.find((o) => o.decision === decision);
  const main = [pair("decline") ?? pair("cancel"), pair("accept")].filter(
    (option) => option !== undefined,
  );
  const others = options.filter((option) => !main.includes(option));
  const respond = (decision: ProviderApprovalDecision) =>
    void props.onRespond(approval.requestId, decision);
  return (
    <View className="gap-2.5 p-1.5">
      {approval.reason ? <Text className="text-sm text-foreground">{approval.reason}</Text> : null}
      {approval.detail ? (
        <ScrollView
          className="rounded-2xl bg-subtle"
          style={{ maxHeight: DETAIL_MAX_HEIGHT }}
          contentContainerClassName="px-3 py-2.5"
          nestedScrollEnabled
        >
          <Text
            selectable
            className={
              approval.requestKind === "mcp-elicitation"
                ? "text-sm text-foreground"
                : "font-mono text-xs leading-normal text-foreground"
            }
          >
            {approval.detail}
          </Text>
        </ScrollView>
      ) : null}
      {warning ? <Text className="text-xs text-warning-foreground">{warning}</Text> : null}
      {!canRespond ? (
        <Text className="text-sm text-foreground-muted">
          This request can no longer be answered. {props.goneHint ?? "Stop the bot and ask again."}
        </Text>
      ) : (
        <>
          <View className="flex-row gap-2">
            {main.map((option) => (
              <View key={option.decision} className="flex-1">
                <Button
                  label={option.label}
                  size="compact"
                  fullWidth
                  tone={option.decision === "accept" ? "contrast" : "secondary"}
                  disabled={disabled}
                  onPress={() => respond(option.decision)}
                />
              </View>
            ))}
          </View>
          {others.map((option) => (
            <Pressable
              key={option.decision}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              hitSlop={6}
              onPress={() => respond(option.decision)}
              className="items-center py-1 active:opacity-60 disabled:opacity-50"
            >
              <Text className="font-t3-medium text-sm text-foreground-secondary">
                {option.label}
              </Text>
            </Pressable>
          ))}
        </>
      )}
      {approval.fullAccessOverride ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: explained }}
          onPress={() => setExplained(!explained)}
        >
          <Text className="text-xs text-foreground-muted underline">
            {FULL_ACCESS_OVERRIDE_QUESTION}
          </Text>
          {explained ? (
            <Text className="mt-1 text-xs text-foreground-muted">
              {fullAccessOverrideExplanation(approval.fullAccessOverride)}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
      {!props.canOperateThread ? (
        <Text className="text-xs text-foreground-muted">
          This connection cannot respond to approvals.
        </Text>
      ) : null}
    </View>
  );
}
