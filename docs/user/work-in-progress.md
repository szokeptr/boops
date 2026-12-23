# Work in progress

When a bot takes on something long, Home lists it under **In progress**: what it is, how far along
it is, when it should be done, and whether it needs you. The same list is in the bot's side panel
on desktop and in its profile on your phone.

Anything a bot runs for more than two minutes shows up by itself: a long reply, a helper, a
routine, a command it waits on, or a thread it started on another T3 server. Boops keeps those
current without using your provider subscription.

For work that runs somewhere else, such as a build on GitHub, a job on another machine or a parcel,
the bot can give Boops a check: a command that looks at the work every few minutes. That costs no
turn either, and Boops tells the bot when the work ends or needs someone. Because checks run with
nobody there to approve them, only a bot with **Full access** can add one, and they stop when you
take that access away. Checks run on the computer Boops runs on, so they pause while it sleeps.
Without a check, the bot or its script reports, and the bot looks again at its Heartbeat.

- **Needs you** means the work is stopped until you answer. The bot stands in line at the top of
  Home, where you can answer it like any other question. Your answer goes to its conversation.
- **Quiet for 20 min** means the work has not shown a sign of life for that long. It may be one
  slow step, or stuck. Ask the bot if you want it checked now.
- **by 20:30** is what the bot promised, and **by 20:30, was 19:00** means it moved. **About 25 min
  left** and **around 20:30** can be Boops' own estimate from the pace so far.

Click or tap an item for its steps. Its menu opens the conversation, or the work itself where you
can watch it. **Hide** only takes the item off your lists; the work goes on.

Finished work stays for about ten minutes, on one line when there is more of it, then leaves; what
came of it is in the bot's conversation. Failed work stays for a day unless you hide it. When a
helper runs commands or lists work of its own, you see the helper as one item. A part of it gets
its own line only when it needs you or goes on after the helper is done.

## On your Home Screen and Lock Screen

Boops has a ready-made **In progress** widget for iPhone. Add a **Bot widget** as described in
[Home Screen widgets from your bots](./bot-widgets.md), then pick **In progress** under **Edit
Widget**. It lists only work under way and what failed. It
shows clock times rather than minutes left, because iOS refreshes widgets only a few
times an hour.
