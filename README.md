# Mehkama

A self-hosted pixel-art office built on [WorkAdventure](https://github.com/workadventure/workadventure). Walk up to someone to start a conversation, step into the boardroom to schedule a Teams meeting, or meet in the clubhouse for a game of pool.

The included **Hoonr HQ** campus runs locally on macOS. You can explore every building, try proximity chat and play the games without connecting a Microsoft account.

[Quick start](#quick-start) · [Campus tour](#campus-tour) · [Microsoft Teams](#microsoft-teams) · [Customize the campus](#customize-the-campus)

![The Mehkama garden with four entrances, a koi pond, a central lawn and a telephone booth](hoonr/art/garden.png)

## Quick start

Install Git, Node.js 22.2 or newer, the Docker CLI with Docker Compose v2, and Colima. From a terminal on your Mac, run

```sh
git clone https://github.com/akarshagrawal/mehkama.git
cd mehkama
sh hoonr/start.sh
```

The first run downloads the base images, generates the maps and local keys, and builds the client. When the launcher reports that the office is ready, open **[localhost:8787](http://localhost:8787/)** in Chrome. Pick a display name and an avatar, then review your camera and microphone settings.

> [!TIP]
> To try a call on one Mac, join from a second browser profile or an incognito window. Mute one microphone to avoid feedback.

## Talk in the office

Open **Office chat** at the bottom left. Choose **Room** to reach everyone on this map, or select a person in view for a direct message. From a direct conversation, choose **Invite to an audio or video chat**. The recipient can choose **Walk over to join**.

You can also walk up to someone. A circle marks the conversation. Use **Nearby chat** to type to the group and the microphone and camera buttons in the top bar to control what you share. Walk away to disconnect. Anyone nearby can join, up to four people. [How messages and invitations work](hoonr/README.md#office-chat-and-calls)

The launcher uses the `colima` Docker context and [campus Compose file](hoonr/compose.yaml). Running Compose at the repository root starts the upstream development environment instead.

## Campus tour

Move with **WASD** or the **arrow keys**. Walk up to a garden door to enter a building, or choose **Campus** in the top bar and select a numbered destination. Press **Space** when an activity prompt appears. Follow the white arrows at the bottom of each interior to return to the garden.

| [Hoonr HQ](hoonr/art/office.png) | [Clubhouse](hoonr/art/games.png) |
| --- | --- |
| ![Reception, lounge, boardroom and two rows of workstations](hoonr/art/office.png) | ![Arcade cabinets, console lounge, pool table and music corner](hoonr/art/games.png) |
| Start a chat in the lounge, schedule a meeting in the boardroom or catch up at the coffee bar. | Match avatar pairs, race through traffic, shoot pool or record a drum loop and play piano over it. |

Outside, cross the koi bridge or try the telephone booth. In the [cafeteria](hoonr/art/cafe.png), the water cooler opens a Teams chat. The [library and wellness pavilion](hoonr/art/library.png) has quiet spaces for reading, yoga, art and chess.

Clubhouse games and audio run in the activity window. Pool supports two players taking turns on the same screen. See the [station controls](hoonr/README.md#explore-the-campus) for details.

## Microsoft Teams

Choose **Teams** in the top bar to open Teams, draft a chat, start a call or schedule a meeting. Review and confirm the action in Teams. You can also pin a channel or recurring meeting in your browser.

For group chats and the next seven days of calendar events, follow the [Microsoft Entra setup guide](hoonr/README.md#connect-group-chats-and-events). The optional connection uses delegated access and keeps tokens in memory for up to eight hours. Messages stay in Teams. No client secret is needed.

## Manage the local office

Run these commands from the repository root. To start again after stopping or updating the campus, rerun `sh hoonr/start.sh`.

```sh
# Check services and inspect recent logs
docker --context colima compose --project-directory hoonr ps
docker --context colima compose --project-directory hoonr logs --tail 50

# Stop the office and keep its data
docker --context colima compose --project-directory hoonr stop
```

> [!IMPORTANT]
> The default setup accepts anonymous visitors and listens only on `127.0.0.1:8787`. A localhost link works only on the host Mac. Before giving a team remote access, [configure HTTPS, authentication and networking](hoonr/README.md#before-a-team-rollout). Keep `hoonr/.env`, generated files, personal Teams links and logs out of commits.

## Customize the campus

| To change | Start here |
| --- | --- |
| Doors, walkable paths, furniture boundaries and activity zones | [World layout](hoonr/world.mjs) |
| Map generation and avatar scale per room | [Map generator](hoonr/decor.mjs) |
| Character palettes and walking animations | [Sprite generator](hoonr/sprites.mjs) |
| Room artwork | [Map images and art notes](hoonr/art/README.md) |
| Toolbar buttons and interactive stations | [Office script](hoonr/web/office.js) |
| Microsoft sign-in and data access | [Local bridge](hoonr/teams/server.mjs) and [Graph client](hoonr/teams/graph.mjs) |

Edit the source files, then regenerate and test the campus without starting Docker.

```sh
node hoonr/prepare.mjs
node --test hoonr/*.test.mjs
```

The tests check map connectivity, return doors, playable stations, avatar sheets, Teams links and simulated Microsoft Graph responses. To contribute, work on a branch and open a pull request against `master`. Include the checks you ran and describe any changes to movement or room interactions.

## Pull request checks

Every pull request runs [Continuous Integration](.github/workflows/continuous_integration.yml). The checks cover the campus, Docker startup, secret scanning, Play builds and tests, and the other monorepo packages. The Docker check uses temporary settings and tests the signed-out Teams bridge. It never needs a Microsoft account.

Keep your branch up to date with `master`. The **Mehkama PR gate** requires every validation job to succeed and waits for other checks on the revision. A maintainer must approve workflow runs from outside contributors. If a check fails, open **Checks** on your pull request and inspect the failed step. Push a fix to run the checks again.

For the full upstream cross-browser suite, use **Actions → WorkAdventure browser matrix → Run workflow**. Publishing packages and deploying to upstream infrastructure are separate from PR validation.

## Credits and licensing

Mehkama is a fork of [WorkAdventure](https://github.com/workadventure/workadventure). Thanks to the upstream contributors for the multiplayer engine, map tools and communication features.

Most upstream code is licensed under the [GNU AGPL v3 with the Commons Clause](play/LICENSE.txt). Individual packages can have different terms, including the [MIT-licensed Room API client](libs/room-api-clients/room-api-client-js/LICENSE.txt). Check the license in each component you use.
