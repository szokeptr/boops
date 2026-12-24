# Artifacts as a cloud for small software

Plan, 24 December 2026, for Peter to decide from. Only the chosen `getboops.com` name is built; it
has its own section below.

The target is YC's request as you quoted it: hosting for the throwaway apps agents write in an
afternoon, for a tool with four users, with auth, permissions and one-click sharing handled.

## The short version

**Recommendation: private artifacts stay on your machine, and an artifact you share with people
gets a hosted home.** Get there in steps, and stop if nobody uses the first one.

1. **First slice:** share an app with a coworker by email address. They sign in, use it, and their
   saves show up on your phone. The app still runs on your machine.
2. **Then hosting,** because an app that disappears when your Mac sleeps is not hosted.
3. **Then** real data and files, a small backend, and your own domains.

Two things to know before you decide:

- **You removed this once.** On 10 December, members, invites and group chats went because
  "collaboration in Boops was not worth its weight". This plan brings other people back only as
  users of one app. They get no Boops session and see no bots.
- **You have not shared an editable app yet.** Of your six shared artifacts, one uses saved data,
  and its page only reads it. The first slice needs a real app and a real coworker, or it proves
  nothing.

## Fix first, whatever you decide

Your sign-in service accepts signed-in requests from any page on `*.getboops.com`. I checked: a
made-up address, `prod-0000000000000000.getboops.com`, was accepted, and `example.com` was refused.
The relay checks who a token is for, but not which site asked for it.

Sign-ups are open to the public, and every account can link machines that serve their own pages on
that domain. A page like that could probably use a visitor's sign-in to reach their machines. I did
not test that last step. Shared artifacts cannot do it, because they run without an origin of their
own.

The fix is small: list the allowed subdomains in Clerk, and have the relay check the requesting
site. Check what the desktop and mobile apps send first, so they are not locked out.

## What artifacts are today

**Creating.** A bot writes one HTML file and calls the `artifact` tool with `publish`. Publishing
the same file again adds a version. The server inlines local images, stores the page and draws a
thumbnail. You can also save an inline page as an artifact.

**Running.** The page runs in a sandboxed frame. It cannot read Boops' cookies or storage, but it
can call any public website.

**Remembering.** Each artifact has one JSON value, `window.boopsData`, shared by all its versions
and devices. A save names the revision it started from, so a stale save is refused instead of
overwriting. Bots read and write the same value. A scheduled refresh is a full agent turn.

**Sharing.** A share is a link on your machine's Boops Connect address:
`https://prod-c12b701ae8ff6322.getboops.com/share/<random id>`.

| Setting              | Who opens it                        | Who can save |
| -------------------- | ----------------------------------- | ------------ |
| Only you             | Browsers you signed in from the app | You          |
| Anyone with the link | Anyone                              | You          |

You cannot name a person, and a visitor can never save. Cloudflare carries the traffic and the
certificate. The page, its data and every request live on your machine. When it is off or asleep,
the link shows a Cloudflare error.

**Surfaces.** Web, desktop and mobile can list, open, pin, share and delete artifacts, switch
versions, and point at an element to ask for a change. A shared page can go on a phone's Home
Screen, and Home Screen widgets can read an artifact's data.

| Limit                                                                   | Today                                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Page source                                                             | 512 KB, one file                                                          |
| Page after images are inlined                                           | 25 MB, 10 MB per image                                                    |
| Saved data                                                              | 65,536 characters, replaced as a whole on every save                      |
| Files from users                                                        | None                                                                      |
| Server code, schedules without an agent, secrets, calls that need a key | None                                                                      |
| Versions                                                                | Kept and viewable. A link always shows the latest, and you cannot go back |

**Your real use,** read from your live database: 33 artifacts, 114 versions, 11 with saved data, the
largest 1.5 KB. Size is not the problem. People and uptime are.

## The gap

| The request needs    | Today                            | Missing                                                |
| -------------------- | -------------------------------- | ------------------------------------------------------ |
| Know who is using it | The owner, or nobody             | Sign-in for people without Boops                       |
| Permissions          | Public, or only you              | Named people who can use an app                        |
| One-click share      | Copy a link                      | Add a person, and remove them again                    |
| Real state           | One small JSON value             | Records several people can save at once                |
| Files                | None                             | Uploads per app                                        |
| A tiny backend       | None                             | Functions, schedules, secrets, calls to other services |
| Versions             | View old ones                    | Choose which version is live, restore data             |
| Always there         | Only while your machine is awake | A home that is not your laptop                         |
| An address           | Generated host and random id     | Chosen name (built), app names, own domain             |

For permissions I would use three plain words:

- **View:** open the app and see its data. The public link already covers this.
- **Use:** also save data and run the app's functions.
- **Edit:** change the app itself. That means instructing your bot, which can act on your machine, so
  it stays with you. Later, a coworker could suggest a change that waits for your approval, as guest
  messages already do.

## Where shared apps should run

|                                             | Mac asleep       | Who holds coworkers' data      | Server code | Fits local-first | New work |
| ------------------------------------------- | ---------------- | ------------------------------ | ----------- | ---------------- | -------- |
| **A. Your machine**                         | App is down      | You                            | Unsafe      | Fully            | Small    |
| **B. Our cloud, for every artifact**        | Works            | Us                             | Isolated    | No               | Large    |
| **C. Private at home, shared in the cloud** | Shared apps work | Whoever owns the cloud account | Isolated    | Mostly           | Large    |
| **D. A second, always-on Boops machine**    | Works            | You                            | Unsafe      | Fully            | Little   |

**A. Your machine.** Today plus sign-in. It cannot offer a backend: code that a visitor's click
starts would run next to your files and credentials.

**B. Our cloud for everything.** The simplest model, but every private grocery list moves to our
account, and Boops stops being something you host yourself.

**C. Hybrid.** An artifact has one home at a time. Sharing it moves it to the cloud, and unsharing
brings it back. There is no two-way sync, because two copies that both accept saves lose data. The
same code can run in our Cloudflare account or in the owner's own, which covers self-hosters and
keeps us from hosting other people's data until we choose to.

**D. Always-on machine.** Works today: run the bot on a small server with Boops Connect. It is a good
way to run the trial, but asking people to rent a server is what the YC request complains about.

I rejected passing all app traffic through the relay to your machine. It costs nearly as much to
build as hosting, and the app still goes down.

**Why A before C:** hosting needs a separate domain, terms, and someone to publish it, and none of
those exist yet. Sign-in, the share screens, the roles and the page's API carry over to C. The
machine's own storage of people, its cookies and its live updates are thrown away.

### How the hosted home would work

- **Page:** kept in Cloudflare's file storage (R2) and served in the same sandboxed frame as now.
- **State:** each app gets its own small server with its own database (a Durable Object). It holds
  the data, the people and the live connections. One app cannot reach another's data.
- **Functions:** the bot's server code runs in an isolated runner (a Dynamic Worker) with no network
  by default. Calls go through a gateway we write. It allows named hosts and adds the secret on the
  way out, so the code never sees it.
- **Schedules:** the app's own timer runs a function without an agent turn.

Moving an app is the hard part. Bot reads, refreshes, thumbnails and Home Screen widgets all read
the local database today, and each must follow the app to its new home.

### What it costs

My estimate from Cloudflare's published prices, for four people per app opening it five times a day,
22 days a month:

| Shared apps | Pages and data                     | If every app also has functions |
| ----------- | ---------------------------------- | ------------------------------- |
| 1,000       | About $5 a month, the plan minimum | About $47                       |
| 10,000      | About $8                           | About $446                      |

- **Functions are the real cost,** about 4 cents per app per month, because Cloudflare charges $0.002
  for each distinct app that runs on a given day. Hosting could be included for everyone, with
  functions capped or paid.
- **This only holds with connections that can sleep.** Today's live updates keep a stream open. Hosted
  that way, an app left open eight hours a day costs about $1 a month, or $1,000 for 1,000 apps.
- **Sign-in is free** up to 50,000 returning users.

## The first slice

**The story:** you open Groceries on your phone, tap Share, add `anna@example.com`, and send her the
link. She signs in, ticks off milk, and your phone shows it, last changed by Anna.

1. **People on a share.** A third option, "People you choose", takes email addresses. On web, desktop
   and mobile.
2. **A link that lasts.** Shared apps get `app.getboops.com/a/<id>`. Visitors go there to sign in
   anyway. It sends them to wherever the app lives, says "Peter's machine is asleep" when it is, and
   survives a later move to hosting.
3. **Sign-in for visitors.** After sign-in, the page asks "Continue to Groceries as
   anna@example.com?". The relay then signs a pass for that person, that app and that machine. It
   works once and lasts a minute. Your machine already holds the relay's public key, so it can check
   the pass against your list. It then sets a cookie for that person and app only.
4. **Saves by others, with an author.** The machine records who made each save. The page cannot fake
   it. `boopsData.viewer` also tells the page who is using it.
5. **Protection for your bot.** When others can save, the bot is told their text came from other
   people, and refreshes of that app run with restricted permissions.
6. **Staying correct with several users.** Removing someone closes their open pages at once. Open
   pages reload when the bot publishes a new version, because saves from an old version are refused.
   Existing artifacts get the new page API when served, without republishing.

**Not included:** your machine must be awake, Boops does not send the email, and there are no files,
functions or view-only people.

**Will it fit in a week?** Yes, if decisions come quickly. The chosen name took me under two hours,
review included, and this is about three times that. The rest of the week is a relay deploy, an
`app.getboops.com` deploy, Clerk changes, a phone build and the trial itself.

**Done when** someone who has never used Boops opens a link on their own phone, signs in, saves a
change you see live, and is shut out the moment you remove them.

**Then decide.** Run the trial from a machine that stays awake, so you measure demand and not uptime.
The share screen shows when each person last opened the app. If two people other than you use it on
several days within two weeks, build hosting. If not, stop: the slice stands on its own.

## After that

Sizes are relative to the chosen name, which is S. M is several times that. L is a project with new
infrastructure.

| Phase              | You get                                                                                                 | Size | Needs                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------- |
| 1. People          | The slice above                                                                                         | M    | Clerk changes, relay deploy                                      |
| 2. Hosting         | Shared apps stay up while your Mac sleeps; choose the live version; addresses like `groceries.<domain>` | L    | A separate domain                                                |
| 3. Real data       | Records many people save at once, file uploads, restore to any point in the last 30 days                | M    | 2                                                                |
| 4. Small backend   | Functions, schedules, secrets, calls to other services                                                  | L    | 2, limits, and your OK to copy chosen vault secrets to the cloud |
| 5. Your own domain | `todo.acme.com` with automatic certificates                                                             | M    | 2                                                                |

Going back a version is not only a pointer. All versions share one data value, so an old page may not
understand newer data. Phase 2 should save a copy of the data with each version.

## Addresses

### Your name on getboops.com

Built and tested. It waits for your go, because turning it on deploys the production relay.

- **Today** each machine on Boops Connect gets one hostname, made from a hash of your account and
  machine. App traffic, shared artifacts, guest links and pairing all use it.
- **With a chosen name,** `peter.getboops.com` is a second hostname on the same tunnel. The generated
  one keeps working, so nothing you shared or paired breaks.
- **Certificates** need nothing. The existing `*.getboops.com` certificate covers any single name.
- **Renaming** keeps your last two names open. Older ones close but stay reserved for your account.
  Links do not redirect, because that would sign your browsers out of private pages.
- **Refused:** names the site uses, well-known brands, a few slurs, and anything that already has a
  DNS record. The brand list is a short one and will need upkeep.
- **Ceiling:** a machine uses up to four DNS records. A free Cloudflare zone allows 200, so about 50
  machines. A paid one allows 3,500.

### Your own domain

Larger, and best after hosting. The design:

1. You enter `todo.acme.com`. Boops shows one record that points it at us and one that proves you own
   it.
2. Cloudflare for SaaS checks both, then issues and renews the certificate.
3. The Worker that serves apps looks up the hostname and shows that app.

The first 100 domains are included, then $0.10 each. A bare domain such as `acme.com` works only if
its DNS provider can alias the root. We must keep checking ownership and drop domains that stop
pointing at us, so nobody can take over an abandoned one.

It waits because a tunnel would need its own route for every domain, and the app would still go down
with your Mac.

## Risks

1. **A coworker's text can steer your bot.** This starts in the first slice. Their text lands in the
   app's data, and your bot reads it while holding your credentials. Item 5 of the slice reduces this
   but does not remove it.
2. **One bad page can hurt all of getboops.com.** If browsers flag a phishing page there, your app,
   relay and sign-in are blocked with it. Hosted apps need their own domain, registered so that apps
   on it cannot share cookies. Until then, share only with people you know.
3. **You become a host.** Other people's data on our account brings privacy duties, terms, an abuse
   contact and takedowns, and Boops has no publishing entity yet. Phase 1 mostly avoids this. Phase 2
   avoids it only while the Cloudflare account is the owner's own.
4. **Pages can send data anywhere.** For shared apps, limit which sites a page may call, and show that
   list when you share.
5. **Visitors become accounts.** Everyone who signs up to open an app can also link machines to Boops
   Connect. Decide whether that is fine.

## Decisions for you

1. **Bring people back, in this narrow form?** I think yes. If not, what remains useful is the chosen
   name and going back to a version.
2. **Which app and which coworker for the trial?** Without both, do not start.
3. **Phase 1 first, or straight to hosting?** I recommend phase 1. Go straight to hosting only if you
   already know you want it.
4. **Drop the password at sign-up?** Sign-ups are open, but Clerk currently requires a password, so
   Anna would have to set one to open a grocery list. I would make it optional.
5. **Which domain for hosted apps?** Needed before phase 2.
6. **Whose cloud account, and who pays?** I suggest your own account first, and hosting for others only
   once there is an entity and a cap on functions.

## Where this comes from

- **Code:** `apps/server/src/artifacts/`, `apps/server/src/mcp/toolkits/artifact/`,
  `apps/server/src/cloud/`, `packages/contracts/src/artifacts.ts`,
  `packages/shared/src/artifactDataScript.ts`, and
  `infra/relay/src/environments/ManagedEndpointProvider.ts`.
- **Prices and limits:** Cloudflare's pages for Dynamic Workers, Durable Objects, R2, DNS and
  Cloudflare for SaaS, and Clerk's pricing page, read on 24 December 2026. Cloudflare does not say
  whether the $0.10 per domain is monthly; I assumed it is.
- **Not verified:** the YC text, which I could not find on their site, and your Cloudflare plan.
