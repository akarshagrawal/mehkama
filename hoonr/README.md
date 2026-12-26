# Mehkama · Hoonr HQ

[Enter the local office](http://localhost:8787/) with Chrome on this Mac. Choose a display name and avatar, then review the camera and microphone settings. Use arrow keys or WASD to move. A second browser profile or incognito window can join as a second person. Walk close to trigger a proximity conversation.

## Office chat and calls

Open **Office chat** at the bottom left. The badge counts unread messages. Press **Esc** while typing to minimize the panel.

- **Room** reaches visitors on the same map, including people off screen. Each building and the garden have separate conversations.
- **Direct message** targets the selected visitor in view. If they leave your view, sending pauses. Display names are self-selected, so check who you are talking to before sharing anything sensitive.
- **Invite to an audio or video chat** sends a request. Choosing **Walk over to join** moves your avatar beside the sender. You can ignore a request and keep typing. If someone moves away during the walk, move closer to reconnect.
- **Nearby chat** opens the built-in chat for your circle. Proximity calls are open to people who approach, even when the invitation was direct. Up to four people can talk at once. Use the top bar to mute, toggle video or share your screen. Leave the circle to disconnect.

Room and direct messages use the local office connection. The panel holds the last 100 messages in memory and clears them on a map change or reload. There is no offline delivery. Teams is separate and optional.

If your video tile shows **Turn on**, away mode has paused your devices. Use that button when you're ready to resume. If camera or audio is still unavailable, check the browser's site permissions for localhost and the device selected in the media settings.

## Explore the campus

Choose **Campus** in the top bar to jump to a room or a numbered destination. You can also walk north through any of the four garden doors. Follow the small white arrows at the bottom of each interior to return. All five maps have their own collision grid and avatar scale. People in different buildings are in different proximity rooms.

- The **garden** includes a koi bridge, lawn, telephone booth and picnic area.
- **Hoonr HQ** has a reception desk, lounge, boardroom, workstations and coffee bar.
- The **cafeteria** has a lunch counter, water cooler, café seating and a communal table.
- The **library** has reading, yoga, painting and chess areas for gathering. The equipment in these areas is decorative.
- The **clubhouse** has five playable stations. Walk close and press **Space** when prompted. If your keyboard is still controlling the office, click inside the activity first. Close the activity with the × button.

| Clubhouse station | How to play |
| --- | --- |
| Arcade | Find the eight matching avatar pairs in Pocket pairs. |
| Racing console | Start Violet Run, steer with A and D or the arrows and collect stars. The best distance stays in the browser. |
| Pool table | Drag back from the white ball to aim and set power. Release to shoot. Play alone or take turns on the same screen. |
| Piano | Click notes or press the labelled keys. Combine keys for chords. |
| Drum kit | Tap one of six pads or use A through H. Record up to 15 seconds of notes and play along on the other instrument. Closing the studio clears the loop. |

The games and synthesized audio run in the local activity window. There is no cross-browser game state or instrument audio broadcast.

## Teams

Use **Teams → Open Teams** from the top bar. Press **Space** in the lounge or at the water cooler for chat, by the telephone booth for a call, or in the boardroom for scheduling. The [Teams panel](http://localhost:8787/hoonr/teams.html) works in its own tab.

- Use work email addresses, separated by commas. Review the draft, confirm the call or choose a meeting time in Teams. The panel never sends messages on its own.
- Expand **Pin a channel or recurring meeting** and paste a Teams channel or meeting link. You can pin one of each. Links stay in local storage for this browser profile. Anyone using the same profile can see and open them. Use **Unpin** to remove a link.
- These actions use Microsoft’s [chat links](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/build-and-test/deep-link-teams) and [call and meeting links](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/build-and-test/deep-link-workflow). Teams may require sign-in. Recipients and draft text travel in the Teams URL and may appear in browser history. Avoid putting sensitive details in the draft.
- Display names are local. Microsoft sign-in is optional and separate from your in-game identity.

### Connect group chats and events

The optional Microsoft connection uses delegated access for the signed-in user. Keep local configuration out of Git. Never paste a client secret or token into the panel.

1. In [Microsoft Entra app registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), create a single-tenant registration named Mehkama.
2. Under **Authentication → Add a platform → Mobile and desktop applications**, add the redirect URI `http://localhost:8787/ms/callback`. Use the localhost spelling to open the office.
3. Add Microsoft Graph delegated permissions `Chat.ReadBasic` and `Calendars.ReadBasic`. Your organization may require an administrator to approve consent.
4. In **Teams → Connect Microsoft account**, enter the public application and directory IDs from Overview. Select **Sign in with Microsoft**. No client secret is used. The browser remembers those two public IDs. Alternatively, set `MS_TEAMS_CLIENT_ID` and `MS_TEAMS_TENANT_ID` in the private .env file and rerun the launcher.
5. The panel reads [group chat metadata](https://learn.microsoft.com/en-us/graph/api/chat-list?view=graph-rest-1.0) and [seven days of calendar events](https://learn.microsoft.com/en-us/graph/api/calendar-list-calendarview?view=graph-rest-1.0). It shows group links, event details and Teams join links when available. It refreshes every five minutes while open and visible, or on demand. Direct chats, meeting chats, channel lists and message contents are excluded.

The bridge uses [authorization code flow with PKCE](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) and requests offline_access for token renewal. Tokens live in the bridge process for up to eight hours. A local HTTP-only session cookie identifies this browser. Disconnect removes the local session. It does not sign you out of Microsoft or revoke the app grant. Only sign in from a browser profile you trust. Anyone controlling this Mac or the signed-in profile can use the local office.

## Run on this Mac

The launcher uses Node 22.2+ with built-in zlib CRC32, Docker Compose and Colima. From the checkout root, run

```sh
sh hoonr/start.sh
```

Run it again after restarting the Mac or changing office files. It starts Colima if needed, generates local assets and keys, builds the game client, office and Teams bridge, and waits for the game and map. It leaves the default Docker context alone. To use another one, such as OrbStack, run it with `DOCKER_CONTEXT=orbstack` and use that name in the commands below. No login item is installed.

```sh
# Status, logs and shutdown
docker --context colima compose --project-directory hoonr ps
docker --context colima compose --project-directory hoonr logs --tail 50
docker --context colima compose --project-directory hoonr stop

# Regenerate assets and test without Docker
node hoonr/prepare.mjs
node --test hoonr/*.test.mjs
```

Use the Hoonr Compose project for this office. The root Compose file starts upstream development services. Only 127.0.0.1 port 8787 is published. nginx shares the backend network namespace so the backend can read the local map. The real-time endpoint goes to Play on port 3001. Redis and map storage use Docker volumes. Keep the ignored `.env` private. The generated directory is disposable.

## AI agents

Choose **Agents** in the campus to make an agent. Give it a name, a character, a desk and instructions, then choose Claude or OpenAI Codex, a model and a reasoning level. The agent appears at its desk in Hoonr HQ. Walk up and press Space, or click it, to chat. **Show me in the office** in its chat walks you there from any room. You can switch harness at any time and the conversation continues.

A small helper on your computer runs the agents with your own sign-in, so only you see them and they work only while the helper is running. They cannot run commands or browse.

An agent is chat only until you choose folders in its settings. **Choose folder** opens the Mac folder window. On other systems it asks for the path. It can then list, read and search text files in those folders, and the chat shows what it opened. Set a folder to **Ask before editing** to let it change and create text files there. The chat shows each change, and only what you approve is saved. With **Edit without asking**, changes are saved straight away, except to hidden files, programs and instructions for AI tools such as `CLAUDE.md`, which always need your approval. Use it for notes and documents, not code: text in a file could trick an agent into a bad change. **Undo** puts a file back, unless the file has changed again. Agents cannot delete files. What it reads goes to Claude or OpenAI with your own sign-in. It cannot follow a link out of a folder, and it never sees `.env` files, keys, sign-ins or `.git`, whichever folder they are in. This works by file name, so a password inside an ordinary file is not hidden. Your whole home folder and most of `~/Library` cannot be chosen. All of these limits are in `agents/files.mjs` and apply to every harness, whose own file and command tools stay off.

Agents that run on Claude can also use the tools connected to your Claude account, such as Plane or Gmail. Tick them for each agent in its settings. The agent uses them as you. It looks things up without asking, so with Gmail ticked it can read your email. The chat shows everything else in full, and it happens only if you approve. It cannot be undone from the chat. Only tools marked by their connector as reading and nothing else count as looking something up. Plane marks almost none, so there Mehkama goes by the action, such as `list` or `count`. Tools set up only on this computer are not included.

Each harness keeps its sign-in in its own folder under `~/.mehkama`, so agents do not inherit the hooks, API keys or local connectors of your everyday Claude or Codex, and use a tool from your Claude account only after you tick it. Mehkama does not read or copy the sign-in. For Codex, choose **Sign in with ChatGPT** to use your plan.

```sh
npm ci --ignore-scripts --prefix hoonr/agents

# Sign in once
CLAUDE_CONFIG_DIR="$HOME/.mehkama/claude" claude auth login
mkdir -p "$HOME/.mehkama/codex" && CODEX_HOME="$HOME/.mehkama/codex" codex login

# Start the helper, and keep it running while you use agents
npm start --prefix hoonr/agents
```

Agents are saved in `~/.mehkama/agents.json` and their conversations in `~/.mehkama/chats`, readable only by your account. A conversation keeps its last 200 messages, with the parts of files that the agent changed, so that **Undo** still works after a restart. **New chat** deletes it. The helper listens on `localhost:8788` and answers only the campus page at `localhost:8787`. It runs at most two agents at once, stops an agent after five idle minutes, ends any answer that takes over three minutes, and allows 60 messages an hour.

To check the harnesses themselves:

```sh
# Ask each one a real question. This counts towards your plan.
node hoonr/agents/ask.mjs claude codex

# Check that no harness can run commands, touch files or inherit connectors. Needs no sign-in. Repeat with codex and goose.
# Add "folders" to also check that an agent with a folder stays inside it. With claude, add "tools" to check
# that a connected tool runs only after approval, with exactly what was shown.
docker build -t mehkama-agents hoonr/agents
docker run --rm --network none mehkama-agents node probe.mjs claude
```

Run the check again after changing any harness version. A new version can add tools that the current limits do not cover.

## Customize

- `world.mjs` defines walkable areas, furniture footprints, doorways and destinations. `decor.mjs` builds the Tiled maps and sets avatar scale. The original [campus artwork and generation prompts](art/README.md) are in the art directory.
- `sprites.mjs` draws eight original 96 × 128 sheets. Each row is left stride, idle, right stride. The four directions are down, left, right and up. The built-in avatar collection stays available. Review `.generated/crew.png` after changing the art.
- `web/office.js` connects map zones to panels. `web/links.mjs` defines Teams destinations. `teams/graph.mjs` reads Microsoft Graph and `teams/server.mjs` owns the temporary sessions.
- The Docker image tag matches upstream commit `cb8df1ddb`. The Play image includes the local avatar catalog, logo configuration and Matrix startup guard. For future upgrades, match the image tag in the private environment and generator with the source revision, then check the copied modules and play-test the room.

## Before a team rollout

This setup allows anonymous access on this Mac only. Sharing the localhost link with colleagues will point them at their own computers. For remote use, deploy behind HTTPS with a reachable hostname, restrict sign-in to the intended Microsoft Entra tenant and users, and replace every localhost room and service URL. Review the hosted map and script origins. Configure TURN for difficult networks and LiveKit for groups larger than four. Review the [self-hosting guide](../docs/others/self-hosting/install.md) and [upstream terms](../play/LICENSE.txt) before sharing a modified service.
