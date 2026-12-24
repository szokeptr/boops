# A library of ready-made boops

Plan, 24 December 2026, for Peter to decide from. Nothing here is built.

Grok Bot is a real product, in beta since August, and it has a
[marketplace](https://grok.com/marketplace) of 97 ready-made bots. You press Add and get your own
copy. This is the Boops version: you meet one, tap once, and it says hi.

Here a **boop** is a ready-made bot, and a **template** is the folder of text it is made from.

## The short version

**Recommendation: put six boops of our own in the app and try them with five people. Open sharing
only when someone asks for a copy of a friend's bot.**

| Step               | What                                                                | Go on when                                                 |
| ------------------ | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| **1. Six boops**   | A "Meet someone" screen on mobile and desktop. One tap, no accounts | Three of five people still talk to theirs after a week     |
| **2. Twelve**      | The rest, a page for each on getboops.com, and updates              | Someone asks for a copy of a friend's bot                  |
| **3. Safe guests** | Stricter limits for a bot somebody else wrote                       | The tests pass on Claude and Codex                         |
| **4. Share**       | "Share as template" makes a clean copy behind a link                | People we do not know use links, and Boops has a publisher |
| **5. Submissions** | A public marketplace, reviewed by a person. Maybe never             |                                                            |

Three things shaped this:

- **Accounts are the friction, not the tap.** Connecting Gmail takes your own Google Cloud project,
  or a Composio account. So none of the first six needs a connection.
- **A stranger's template is a stranger's instructions, running as you.** The app cannot contain
  that today. Our own templates can ship now. Other people's cannot.
- **Nobody knows yet if ready-made beats the blank interview.** A bot written for you by someone who
  knows you is different from one off a shelf. Step 1 is there to find out.

My questions for you are [at the end](#decisions-for-you).

## What makes adding one effortless

| Product         | Take                                                                                                                                                                             | Avoid                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grok Bot        | Your own copy: "[recipe, not meal](https://grok.com/guides/bot/templates-for-grok-bot)". Routines arrive paused                                                                  | Listings promised skills that [never arrived](https://forum.cursor.com/t/grok-bot-templates-preview-shows-skills-but-the-export-ships-skills-skills-are-never-delivered/169911). Checking safety is left to you |
| GPT Store       | People wanted [ordinary jobs](https://stealwhatworks.com/blogs/news/custom-gpts-most-users-now), often in their own language                                                     | A prompt with a name was not enough. OpenAI [retired custom GPTs](https://help.openai.com/en/articles/11325361-troubleshooting-gpts) on 11 December                                                             |
| Character.AI    | A personality is a reason to come back                                                                                                                                           | Borrowed characters. [Disney had theirs removed](https://techcrunch.com/2025/10/01/character-ai-removes-disney-characters-after-receiving-cease-and-desist-letter/)                                             |
| Apple Shortcuts | [Import questions](https://support.apple.com/guide/shortcuts/add-import-questions-to-shared-shortcuts-apdf330fd3a0/ios): sharing clears personal fields and asks the next person | Showing technical steps as the preview                                                                                                                                                                          |
| Raycast         | One public repository. A [pull request](https://developers.raycast.com/basics/publish-an-extension) is the submission                                                            | Slow review: a recent notice warned of up to 15 business days                                                                                                                                                   |

Claude's and ChatGPT's plugins set up a whole role in one install, but they are tools for work
teams, not someone to talk to. Poe is mostly a way to pick models.

From that, five rules:

1. **One decision.** Tap a face. Name, look and model already have good answers, and you can change
   them later.
2. **It speaks first, and helps before it asks for much.** Three questions at most, with answers to
   tap.
3. **It asks for a connection when a job needs one,** and says why.
4. **One short card** shows what it does alone and what it can reach, before you add it.
5. **Routines start when you say so,** in the chat.

## What a bot is today

A folder on your machine, a few settings, and one long conversation. You pick a name, a look and a
model. The bot then interviews you and writes down who it is. The app calls this hatching.

| Part              | Today                                                                   | In a template?                                |
| ----------------- | ----------------------------------------------------------------------- | --------------------------------------------- |
| Persona           | `PERSONA.md`. The bot writes it at hatching and keeps editing it        | Yes, written fresh, about nobody              |
| Memory            | Notes in `memory/`, one topic per file                                  | **Never** yours. Questions take its place     |
| Know-how          | Mixed into memory: which price source to trust, how to run a tool       | Yes, as clean starter notes                   |
| Routines          | A title, a prompt and a schedule. Each runs in the background           | Yes, paused                                   |
| Background checks | A heartbeat every 6 hours, and a Home check-in once a day               | Yes: how often, or none                       |
| Look              | Five settings: shape, eyes, accessory, two colours. The server draws it | Yes                                           |
| Voice             | A voice and a language for calls                                        | The voice. The language is yours              |
| Model             | Chosen per bot                                                          | No, it takes your default                     |
| Connections       | You sign in once per machine, then turn a service on per bot            | Which services and why. **Never** the sign-in |
| Secrets, Telegram | Kept on the server. Telegram needs a token of your own                  | **Never**                                     |
| Reach             | Full access, or "stay in its home folder"                               | It asks, and the card shows it                |
| Child bots        | A bot can create others, and you approve each                           | Not in version 1                              |
| The rest          | Scripts, files, artifacts, conversations, webhooks, ids                 | **Never** in version 1                        |

**Copying a bot's folder is not a template.** A persona that has been in use is full of its owner:
names, places, accounts, habits. A template has to be written, not exported.

**Background checks cost turns.** At today's defaults, five bots take 25 background turns a day
from your own plan before they do anything you asked for. A boop should bring its own rhythm: once a
day, or none.

## Popular bots out there → our take

Grok publishes no usage numbers. These counts come from other sites, so compare them only within one
source.

| What is popular, and the hook                                                      | Evidence                                                                                                                                                                        | Our take                           | Why ours is better                                                      |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------- |
| **Deal watchers** (Deal Hunter). Silent until the price is right                   | [14,000 adds](https://grok-bot.directory/bots/deal-hunter), the most in its directory. It took off around Black Friday, after a post by Elon Musk                               | **Magpie**                         | Remembers your sizes, your shops and what you own. Pings your phone     |
| **Chief of staff, inbox, morning brief.** One place to look each day               | The most [documented use](https://www.aibuilderclub.com/blog/grok-bot-guide) of Grok Bot                                                                                        | **Fern** at home, **Otis** at work | Puts cards on Home, can call you, and works with files on your machine  |
| **Research with sources** (Researchy, Radar, Scholar GPT). Answers you can check   | 42 million chats for Scholar GPT, [1,042 adds](https://openvibes.si/grokbot) for Radar                                                                                          | **Quill**                          | Keeps what it found, and hands you a page to reopen and share           |
| **Family cook** (Chef). One less decision each evening                             | 469 adds                                                                                                                                                                        | **Dumpling**                       | Knows what is in your freezer, and answers in the family Telegram group |
| **Save everything** (INDEXX). Nothing gets lost                                    | 801 adds                                                                                                                                                                        | **Acorn**                          | What you save stays as ordinary files on your machine                   |
| **Money** (Bookkeeper, Money Back, Finance Coach). No nasty surprises              | 242, 62 and 53 adds, so the pull is weaker                                                                                                                                      | **Penny**                          | Keeps its ledger on your machine, and warns you before the money goes   |
| **Someone to talk to** (Psychologist, Grok's companions). It listens and remembers | [197 million chats](https://arxiv.org/html/2505.13354v1) on Character.AI. Grok [retired its companions](https://www.roborhythms.com/grok-companions-discontinued/) in September | **Biscuit**, a journal             | Its notes are files you can read and delete                             |
| **Language tutors.** Practice without embarrassment                                | Picked by Character.AI's staff. I found no usage counts                                                                                                                         | **Olive**                          | Talks out loud on a call, and remembers your mistakes                   |

**Popular, but not a boop.** Making sites, designs and texts leads the GPT list, and every bot here
already makes artifacts. An overview of all your bots is Home. A bot that builds bots, dr eggbot,
belongs in "Make your own". Privacy clean-up (Ghost, 3,060 adds) sends requests in your name, so it
can come later. Fan and romance characters fill most of Character.AI's top 15, and are not for us.

**What to learn from them:** the winners do one ordinary job. About 170 of the 389 million chats in
the GPT top ten went to plain chat in someone's own language, so a boop should open in yours. The app
passes your language along when it creates one.

**Where Grok is ahead.** Its routines keep running when your laptop is shut, and its apps connect
with less setup. It has memory and routines too, so those alone are not an advantage. Ours are your
real machine and home network, notes you can open, voice calls, Telegram groups, and no second
subscription.

**What we may copy**

- **Jobs are free to copy. Expression is not.** We write each persona, name and look from scratch,
  and never start from someone's listing.
- **No borrowed characters,** and nothing "in the style of" one. That covers films, artists, brands
  and real people.
- **Our looks help.** An avatar is five settings, not an upload, so nobody can add a famous face.
- **Still to do:** a trademark check on the twelve names. I have not done one, and this is not legal
  advice.

## The seeds

Seven are distilled from real bots: the job and the method, not the details. Five answer a popular
job from the table above.

| Boop         | One line                                                                          | Needs                                      | When      |
| ------------ | --------------------------------------------------------------------------------- | ------------------------------------------ | --------- |
| **Fern**     | Keeps your day straight: a short morning brief, reminders the evening before      | Nothing. Better with a calendar and mail   | Step 1    |
| **Dumpling** | Plans dinners, writes the shopping list and reminds you to defrost                | Nothing                                    | Step 1    |
| **Magpie**   | Watches the things you want, and speaks up only at your price                     | Nothing                                    | Step 1    |
| **Quill**    | Digs into a question and comes back with an answer you can check                  | Nothing                                    | Step 1    |
| **Acorn**    | Send it anything worth keeping. It finds it when you half remember                | Nothing                                    | Step 1    |
| **Chip**     | Turns a photo and a measurement into something you can 3D print                   | Installs OpenSCAD, so it needs full access | Step 1    |
| **Juno**     | Keeps a log of your wins and gets you ready for the review                        | Nothing                                    | Step 2    |
| **Penny**    | Knows every bill and subscription, and warns you before the money goes            | Mail                                       | Step 2    |
| **Otis**     | Holds a small company's loose ends: brief, follow-ups, Friday status              | Mail, calendar, a task tracker             | Step 2    |
| **Moss**     | Looks after your home network and smart home, and asks before it touches anything | Your router or Home Assistant              | Step 2    |
| **Olive**    | Five minutes of a new language a day, out loud                                    | An OpenAI key, for calls                   | Step 2    |
| **Biscuit**  | Asks one good question in the evening, and remembers what you said                | Nothing                                    | Your call |

**Biscuit needs a decision.** California's
[SB 243](https://calmatters.digitaldemocracy.org/bills/ca_202520260sb243) covers bots that meet
social needs through a lasting relationship. It asks for a self-harm protocol and a clear notice that
this is AI. If Biscuit ships, it is a journal and not a therapist. It points to real help when
someone is in trouble, and it has no streaks and no affection points.

## Adding one

**The screen.** "New bot" opens "Meet someone": faces, names, one line each, and "Make your own"
below, which is today's screen. The welcome wizard ends on the same faces.

**The card.** Tap Dumpling and it waves. The card says what it does, what it does alone, what it can
reach and what it won't do.

**The chat.** It opens like any conversation, and Dumpling has already written. Two taps, and you
have something to cook. It sits in your list like a new contact, with its own face, and you can
rename it.

<!-- example -->

The card:

- **Dumpling** plans dinners and writes the shopping list.
- **On its own:** nothing until you say so. Then it plans the week, once a week.
- **Can reach:** the web. It can read files on this Mac, but changes only its own.
- **Won't:** place or pay for an order.
- Lives on your MacBook, and works while it is awake. Uses your Claude plan.

The first chat:

- **Dumpling:** Hi, I'm Dumpling. I sort out dinners. Who's eating? _(Just me, Two of us, Family with
  kids)_
- **You:** Family with kids
- **Dumpling:** Anything I should leave out? _(Nothing, Meat, Dairy)_
- **You:** Nothing
- **Dumpling:** Then tonight: lemon chicken with rice. 25 minutes, six things to buy. Want me to plan
  the whole week like this, every Sunday at 5? _(Yes, Sundays, Another time, Not now)_

<!-- /example -->

## The template format

Only text. No scripts and no server addresses, so adding one runs nothing.

```text
dumpling/
  template.json     who it is, how it looks, what it asks for
  PERSONA.md        its character and its job, about nobody
  memory/           starter know-how, such as how to scale a recipe
  routines/         one prompt per routine
```

```json
{
  "id": "dumpling",
  "version": 1,
  "name": "Dumpling",
  "job": "Plans dinners and writes the shopping list",
  "look": {
    "shape": "round",
    "face": "sleepy",
    "extra": "none",
    "coat": "#fff0d6",
    "accent": "#ff6742"
  },
  "interview": [
    { "ask": "Who's eating?", "choices": ["Just me", "Two of us", "Family with kids"] }
  ],
  "routines": [
    {
      "title": "Plan the week",
      "prompt": "routines/weekly-menu.md",
      "schedule": { "type": "fixed_time", "timeOfDay": "17:00", "weekdays": [0] }
    }
  ],
  "backgroundChecks": "none",
  "needs": { "reach": "home-folder", "connectors": [] },
  "wont": ["Place or pay for an order"]
}
```

**The card is built from this file,** so an author cannot leave out a routine or a service. "Won't"
is the exception. It is a promise in the instructions, not a lock, and the card should say so for
other people's boops.

**Updates.** A boop's `PERSONA.md` changes as it gets to know you, so an update must not overwrite
it.

1. Each boop records its template, the version and the original text, from step 1 on.
2. Its profile says what is new: "Dumpling can now read supermarket leaflets."
3. If you accept, the boop folds the change in and keeps what it learned about you.
4. A new routine, service or wider reach shows you the card again.

Nothing updates by itself. One exception: if a shared template is withdrawn as harmful, we pause its
routines and tell you.

## Safety

**This has already gone wrong elsewhere.** In February, researchers
[found 341 malicious add-ons](https://thehackernews.com/2026/02/researchers-find-341-malicious-clawhub.html)
among 2,857 in OpenClaw's marketplace, most of them there to steal passwords. The marketplace added
scanners, and [five more got through](https://unit42.paloaltonetworks.com/openclaw-ai-supply-chain-risk/).
Two of those had no malware at all, only instructions. "Text only" helps, but text is enough to do
harm.

**What Boops can promise today**

| Protection              | What it does                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Stay in its home folder | Blocks changes elsewhere on Claude, Codex and Cursor. The bot can still **read** your files and use the network     |
| Asking first            | With full access, the default, nothing forces a bot to ask                                                          |
| Connections             | You turn on each service per bot, and it never sees the token. Once on, it is all or nothing: there is no read-only |
| Bots on one machine     | Not separated from each other                                                                                       |

So trust depends on who wrote it:

| Written by          | Reach                                                                                  | Checked by                       |
| ------------------- | -------------------------------------------------------------------------------------- | -------------------------------- |
| Us, in the app      | Its home folder, unless the job needs more, as Chip's does                             | Reviewed and tested like code    |
| Someone with a link | Its home folder only. It cannot read outside it or create bots, and every service asks | You, on a card naming the author |
| A marketplace       | The same, and only the sites it named                                                  | A person, for every version      |

**Our own boops carry a risk too.** Magpie, Quill and Acorn read pages other people wrote, and a page
can hold instructions meant for the bot. Our review does not stop that. Blocking reads outside the
folder would limit the damage, so step 3 helps every boop.

**Step 3 means:** a bot's reads stop at its folder too, and services get a read-only switch. Service calls already pass through our server, so we can enforce
that there. First we test what Claude's and Codex's sandboxes can really block. A provider that
cannot do it does not get shared boops.

## Getting to a library worth opening

**Where it lives.** Templates are folders in the Boops repository. The first six ship inside the app
and work offline. From step 2, the site also publishes the list, and a page for each at
`getboops.com/bots/dumpling`. Apps fall back to their built-in copy, as the model list does today.

**Links.** `app.getboops.com/add/dumpling` opens the app on the card. A link never adds anything by
itself.

**Share as template.** In your bot's profile:

1. The bot drafts a clean template: the job and the method, without you.
2. Boops looks for emails, phone numbers, keys, paths and names from its memory. A second agent that
   knows nothing about you reads it too.
3. **You read every line others will see,** and then get a link.

The checks will miss things, so your reading is the real protection. The link points to a frozen copy
on our relay. It works while your Mac sleeps, and you can withdraw it.

You removed bot sharing on 10 December, because "collaboration in Boops was not worth its weight".
This is lighter: the other person gets a copy, and nothing stays connected. It is still a reason to
wait until someone asks.

**Submissions** would be pull requests to a separate public repository, with a person reading every
version.

**Finding the right one.** Twelve need no search: one list, grouped by Home, Work, Learn and Make. A
bot you already have can suggest one, and you approve it on the same card. Past about 30, add search,
and never rank by adds alone, because the first ones in stay on top.

**Apple.** [Guideline 4.7](https://developer.apple.com/app-store/review/guidelines/) covers chatbots
offered inside an app. It asks for filtering, reporting, blocking abusive users and a public index.
Twelve of our own are easy to stand behind. A marketplace needs all of it, plus terms and a
publisher, and Boops has neither yet.

## Three options

|                 | A. Our own boops                            | B. Library with links       | C. Marketplace                        |
| --------------- | ------------------------------------------- | --------------------------- | ------------------------------------- |
| **Steps**       | 1 and 2                                     | 1 to 4                      | 1 to 5                                |
| **Who writes**  | Us                                          | Us, and people you know     | Anyone                                |
| **Main risk**   | Pages that trick a boop. Boops nobody needs | Personal details in a share | Malicious authors, rights claims      |
| **Needs first** | Nothing                                     | Stricter limits             | A publisher, terms, review every week |
| **Size**        | Small                                       | Medium                      | Large, and it never ends              |

**I recommend A, built so that B can follow.** An
[unofficial directory](https://www.grokbottemplates.dev/) lists 12,869 Grok bots shared by link,
against 97 in Grok's own gallery. That suggests links spread bots, not storefronts, so I would not
plan C yet.

## The first slice

One week to build and tune, then one week of trial.

**Start without a screen.** Write Fern, Dumpling and Magpie by hand and try them on two friends'
machines. If their first messages fall flat, fix that before building anything.

**Then build**

- **The screen and the card,** in the New bot dialog, on mobile and in the welcome wizard. Claude and
  Codex only, and Add checks that the machine can enforce the home folder.
- **Adding from a template.** The server writes the files, sets the reach before the first turn, adds
  the routines paused and saves the version.
- **A first message for boops.** Today, having a `PERSONA.md` switches the interview off, and the
  standing instructions tell every bot to create routines and use full access. Both need a variant
  for boops, with an eval on Claude and Codex: useful within two replies, and no routine before a yes.
- **Quiet by default.** A boop can turn off its heartbeat and its daily Home check-in. Only the
  heartbeat can be turned off per bot today.
- **Late instead of never.** Today a daily routine is skipped if the machine wakes more than ten
  minutes after its time. A morning brief should arrive when you open the laptop.

**Not in it:** links, sharing, updates, web pages, and anything written by others.

The code is the small part: a few hours of agent work, most of it test runs and simulator checks.
What takes the week is reading all six out loud and fixing what sounds wrong. The mobile part starts
after the avatar editor lands, because both touch the New bot screen.

**The trial.** Five people who are not you. Each needs a computer that is awake most of the day and a
Claude or ChatGPT plan. The desktop app is enough. A phone also needs your TestFlight build.

- **It worked if** four get something useful in five minutes without help, and three still talk to
  their boop after a week.
- **Watch what they pick.** "Make your own" sits on the same screen, so you see which one people
  choose and which one lasts. Five people give a hint, not proof.
- **If they get stuck before the library,** then installing Boops and signing in is the real problem.
  Work on that first.

## Risks

- **They all sound the same.** A vague persona turns into a cheerful assistant. Each needs its own
  voice, and someone with taste has to read it.
- **They differ by provider.** The same template behaves differently on Claude and Codex, so both are
  tested.
- **Upkeep.** Shops and sites change. Twelve boops need someone to look after them.

## Decisions for you

1. **Six boops of our own first, and no sharing yet?** _I say yes._
2. **Who are the five people?** Without them I would not build the screen.
3. **Are these the right six?** Chip is the odd one, there to show off the real machine. Juno is the
   safe swap.
4. **Does Biscuit ship?** _I would wait for a publisher and a self-harm protocol._
5. **Home folder by default for our own boops,** except Chip? _I say yes._
6. **Do the names feel right?** They need a trademark check either way.

## Where this comes from

I read the bot code and, without changing anything, your own bots. I did not try Grok Bot: I read its
docs, marketplace and terms. The popularity counts come from sites that do not say how they count. A
fresh reviewer checked this plan against the code, and I corrected it.
