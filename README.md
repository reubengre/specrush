# Specsavers Toybox Brawl

A mobile-landscape 4-player side-scroller platform fighter featuring an integrated 3D toybox diorama stage, Snellen eye-chart ramp, 8 Specsavers-themed fighters, grapple hooks, ranged pokes, powerups, and damage-charged Finishers.

- **Modes:** 4P Co-op (Waves), 4P Solo (FFA), 2v2 Teams
- **Controls:** Virtual joystick + Jump (×2/×3) + 3 unique skills + Finisher (or WASD / Arrows + Space + J/K/L + F/4)

## Play with friends

1. Choose a mode, tap **Play with friends**, then **Create room**. Share the invite link or tap the four-character code to copy it.
2. Friends can open the link directly or paste a code or link into **Play with friends** and tap **Join**. Each player can edit their tag and fighter in the lobby.
3. Check the roster before tapping **Start match**. Turn off **Fill with bots** to play with just the connected players. In team mode with bots off, the first two players are opponents.

The host runs the game. Keep that tab open. Switching away pauses the match. From pause or results, the host can choose **Lobby** to change fighters and invite more players without changing the code. **End room** disconnects everyone. A guest can leave independently. A disconnected fighter is temporarily controlled by AI, and the guest can reconnect from the same tab during the match.

Online rooms use PeerJS Cloud for signaling and WebRTC for gameplay. All players should refresh to the same version. A network that blocks WebRTC can allow room creation but prevent joining. Try switching between Wi-Fi and mobile data if the connection times out.

## Multiplayer checks

The test runs a local PeerServer and separate Chromium sessions. No test dependencies are needed to play.

```sh
npm install --no-save --no-package-lock playwright peer@1.0.2 peerjs@1.5.5
npx playwright install chromium
node tests/multiplayer.cjs
```

Set `CHROMIUM` to use an existing Chromium executable. For environments where Chromium supplies no ICE candidates, the optional loopback test runs WebRTC through Werift on the same machine. It uses a local STUN endpoint on UDP port 3481 and does not verify a public network connection.

```sh
npm install --no-save --no-package-lock playwright peer@1.0.2 peerjs@1.5.5 werift@0.22.9 node-turn@0.0.6
LOOPBACK=1 node tests/multiplayer.cjs
```
