# Welcome wizard

Boops shows a setup flow when you open a new installation. Existing
workspaces skip this flow.

The hosted app at app.getboops.com does not open setup. With no computer connected,
it asks you to sign in to Boops Connect, then to run `npx boops-cli connect` on your
computer. From home, it adds compatible computers linked to your account and
opens the app.

Close setup to go straight to the app. You can connect
computers and agents later from Settings, or open `/welcome` to run setup again.
Direct links, such as Settings, open normally before setup is done.

## Connect your computers

Select one or more computers to set up. If you opened Boops directly from a
server or the desktop app, that computer is already connected and selected.
It is identified by its name, which may differ from the device running your
browser.

You can add more computers before continuing:

- **Boops Connect** connects computers that are signed in to your account.
  [Install the CLI](./install.md#command-line) and run `boops connect` on each
  computer you want to add, then start Boops or run `boops serve` so the
  computer stays available.
- **Add a computer** connects directly to a server on your network or tailnet.
  Start the server with `boops serve`, then run `boops pair --tailscale` and paste
  the pairing link. You can also run `boops serve --host <address>` and use
  `boops pair` when the server is already reachable on your network.

A computer marked **Client not supported** runs a Boops version that cannot
talk to this app. The message under its name says which side to update.

Saved computers and computers discovered through Boops Connect are selected by
default. Uncheck any you do not want to set up; this does not disconnect them.
Continue when your selected computers are connected. Setup checks
agents across the selected computers, then offers to hatch your first bot.

If Boops cannot confirm the workspace during startup, the setup flow shows
**Still connecting** instead of opening the app. Select **Reload** to try again.

If Boops cannot read your saved settings, it shows **Could not read settings**.
Select **Retry** after storage becomes available. Setup does not replace
unreadable settings with defaults.

## Check your agents

Boops checks each selected computer for Claude Code and Codex. If an agent is
not installed or signed in, select its action to open a terminal with the
correct command ready to run. Install uses the vendor's own installer, which
keeps **Update now** working in Settings. Other providers can be enabled in
Settings.

The setup terminal uses the home directory and environment configured for the
selected provider instance. Sensitive values remain redacted in Settings and
terminal metadata while the terminal process can use them.

## Hatch your first bot

Select **Hatch a bot** to close setup and open the **New bot** dialog. Give the
bot a name and a model, and it introduces itself in a new conversation. Select
**Skip for now** to open the app without one; you can add a bot later from the
sidebar or the command palette.

You can continue without configuring agents or hatching a bot, or return to an earlier step
using the setup progress bar.
