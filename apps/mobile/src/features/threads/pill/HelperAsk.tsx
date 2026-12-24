import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  ChildThreadApproval,
  ChildThreadQuestion,
} from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { useEnvironmentScope } from "../../../state/session";
import { threadEnvironment } from "../../../state/threads";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useUserInputDrafts } from "../../../state/use-selected-thread-requests";
import { PendingApprovalCard } from "../PendingApprovalCard";
import { PillQuestionCard, type PillQuestionCardProps } from "./PillQuestionCard";

/** Sends an answer to a child's own thread, once at a time, and keeps what went wrong. */
function useChildAnswer(failureMessage: string) {
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async <A, E>(send: () => Promise<AtomCommandResult<A, E>>) => {
    if (responding) return;
    setResponding(true);
    setError(null);
    const result = await send();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : failureMessage);
    }
    setResponding(false);
    return result;
  };
  return { responding, error, answer };
}

/** Whose request it is and the way into its conversation, above the request itself. */
function FromChild(props: {
  readonly title: string;
  readonly error: string | null;
  readonly onOpen: () => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      <View className="flex-row items-center gap-2 px-2 pt-1.5">
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {props.title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${props.title}`}
          hitSlop={12}
          onPress={props.onOpen}
          className="active:opacity-60"
        >
          <Text className="font-t3-medium text-xs text-foreground-secondary">
            Open conversation
          </Text>
        </Pressable>
      </View>
      {props.children}
      {props.error === null ? null : (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="px-2 pb-1 text-sm text-danger-foreground"
        >
          {props.error}
        </Text>
      )}
    </>
  );
}

export function HelperApproval(props: {
  readonly entry: ChildThreadApproval;
  readonly onOpen: () => void;
}) {
  const { approval, thread, title } = props.entry;
  const canRespond = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const { answer, error, responding } = useChildAnswer("Failed to submit approval decision.");
  return (
    <FromChild title={title} error={error} onOpen={props.onOpen}>
      <PendingApprovalCard
        canOperateThread={canRespond}
        approval={approval}
        respondingApprovalId={responding ? approval.requestId : null}
        onRespond={(requestId, decision) =>
          answer(() =>
            respond({
              environmentId: thread.environmentId,
              input: { threadId: thread.threadId, requestId, decision },
            }),
          )
        }
      />
    </FromChild>
  );
}

export function HelperQuestion(
  props: Pick<PillQuestionCardProps, "accent" | "maxHeight" | "onInputFocusChange"> & {
    readonly entry: ChildThreadQuestion;
    readonly onOpen: () => void;
  },
) {
  const { question: request, thread, title } = props.entry;
  const { environmentId, threadId } = thread;
  const { requestId } = request;
  const canRespond = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToUserInput, { reportFailure: false });
  const dismiss = useAtomCommand(threadEnvironment.dismissUserInput, { reportFailure: false });
  const { answer, error, responding } = useChildAnswer("Failed to send your answer.");
  // The same drafts the child's own conversation shows, should the user go there halfway.
  const { drafts, setCustomAnswer, setOption } = useUserInputDrafts(thread, request);
  const [questionIndex, setQuestionIndex] = useState(0);
  return (
    <FromChild title={title} error={error} onOpen={props.onOpen}>
      <PillQuestionCard
        environmentId={environmentId}
        canOperateThread={canRespond}
        request={request}
        questionIndex={questionIndex}
        drafts={drafts}
        responding={responding}
        onSelectOption={setOption}
        onChangeCustomAnswer={setCustomAnswer}
        onAdvance={() => setQuestionIndex(questionIndex + 1)}
        onBack={() => setQuestionIndex(questionIndex - 1)}
        onSubmit={(answers) =>
          void answer(() => respond({ environmentId, input: { threadId, requestId, answers } }))
        }
        onDismiss={() =>
          void answer(() => dismiss({ environmentId, input: { threadId, requestId } }))
        }
        accent={props.accent}
        maxHeight={props.maxHeight}
        onInputFocusChange={props.onInputFocusChange}
      />
    </FromChild>
  );
}
