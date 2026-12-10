# Permission modes

Permission modes control when an agent needs your approval to act. Choose a mode in the message
composer; it applies to that thread. A new thread names its mode under the composer. In a thread
on your default mode, open the model picker and choose **Permissions** at its bottom, or press
`mod+shift+a`. A thread on another mode shows the mode next to the model.

Set the default for new threads in **Settings → Threads → New threads → Permissions**.
Projects can override the environment default. New threads use this setting rather than the
mode of the thread you were viewing. The initial default is **Full access**; existing threads
and modes you choose in a draft keep their permissions.

| Mode                  | Behavior                                                                              |
| --------------------- | ------------------------------------------------------------------------------------- |
| **Supervised**        | Requests approval for commands and file changes.                                      |
| **Auto-accept edits** | Approves file edits automatically; other actions can still require approval.          |
| **Auto**              | Uses the provider's automatic review to approve routine actions and ask about others. |
| **Full access**       | Allows commands and edits without approval prompts.                                   |

An administrator can cap the modes available on a machine with a
[managed policy](./managed-policy.md#permission-modes); modes above the cap show who manages them.

Approve or reject requests in the conversation to let the agent continue. Permission modes do
not prevent the agent from asking questions about the task. Subagent approval requests appear in
the parent conversation with the subagent's name, so you can respond without switching threads.

## What a bot can reach

A bot runs as your OS user. With **Full access**, the default, it can change and run anything you
can on that machine, and it asks you only for what needs a person: a login, a payment, a secret.

To keep a bot to its home folder (`~/boops/<name>/`), turn on **Stay in its home folder** in the
bot's project settings (on mobile, **Settings → Projects**). In **Auto** and **Full access**, file
changes and commands outside the folder then fail instead of asking; the other modes keep asking.
The bot can still read files elsewhere and use the network. The change applies from the bot's next
session.

Codex and Claude enforce this with their own sandbox; on Linux, Claude needs `bubblewrap` and
`socat` installed (the switch says so when they are missing, and the bot's turns fail until they
are). OpenCode and ACP Registry agents can change files in the folder but cannot run commands.
Antigravity has no sandbox, so it asks you before every change and command.

**Bots on one machine are not isolated from each other.** They all run as your user, so a bot can
read another bot's folder, and one with full access can change it. Run a bot you don't trust under
a separate OS user or on another machine.

## Provider differences

Providers enforce permissions differently. Some read-only actions can proceed in **Supervised**.
**Auto** uses automatic review on Codex and Claude; providers without an equivalent, including
OpenCode and Antigravity, fall back to asking.

ACP Registry agents run their own tools in their own mode; Boops answers their approval requests
by the permission mode. See [ACP Registry permissions](./providers-acp.md#permissions-and-terminals).

Claude can still ask in **Full access** when its settings disable bypass permissions or require
approval for an action. Dangerous-removal safety checks in bypass mode reject the command with
the original warning. Claude can use a safe rewrite when the warning supplies one; otherwise it
continues without the removal and tells you what it skipped.
While a Claude approval is pending, type a text reply to decline that request and give feedback
directly to the agent that asked, including a subagent. Other pending requests stay unanswered.

Antigravity can still send native approval requests in **Full access**. It only offers remembered
approvals for actions that support them.

See the [provider guides](./install.md#providers) for setup and provider-specific limits.
