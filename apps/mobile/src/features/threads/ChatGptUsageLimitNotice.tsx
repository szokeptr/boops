import { CHATGPT_USAGE_URL, CHATGPT_WORKSPACE_ADMIN_REQUEST } from "@t3tools/shared/usageLimits";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Linking } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";

/** What OpenAI asks apps to say and offer when a ChatGPT plan hits its limit. */
export function ChatGptUsageLimitNotice(props: { readonly workspaceLimit: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!props.workspaceLimit) {
    return (
      <Button
        label="Manage usage in ChatGPT"
        size="compact"
        fullWidth
        onPress={() =>
          void Linking.openURL(CHATGPT_USAGE_URL).catch(() =>
            Dialog.alert("Could not open ChatGPT", "Go to chatgpt.com, Settings, Usage."),
          )
        }
      />
    );
  }
  return (
    <>
      <Text className="px-1 text-sm text-foreground-muted">
        You&apos;ve reached your workspace&apos;s limit for using your ChatGPT plan in other apps.
        Copy a request to ask your workspace admin for increased usage limits.
      </Text>
      <Button
        label={copied ? "Copied, send it to your admin" : "Copy request for admin"}
        size="compact"
        fullWidth
        onPress={() =>
          void Clipboard.setStringAsync(CHATGPT_WORKSPACE_ADMIN_REQUEST).then(
            () => setCopied(true),
            () => Dialog.alert("Could not copy the request", "Try again."),
          )
        }
      />
    </>
  );
}
