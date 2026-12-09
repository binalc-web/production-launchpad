# Product

## Register

product

## Users

York product teams and stakeholders use LaunchPad to onboard projects, connect Figma, and review a live preview. A designer installing the Figma plugin signs in through this app so the plugin can load their screens.

## Product Purpose

Give a signed-in person a reliable path from “connect the Figma plugin” to screens loading, and a clear way out when that handoff stalls.

## Primary journeys

### Connect the Figma plugin

- Persona job: add the new plugin session token and load Figma screens.
- Entry: `/login?state=<writeKey>` (plugin route; `client` omitted means Figma) or `/auth/callback` after Google sign-in.
- Success outcome in preview: `POST /api/figma/complete` returns and the page says authentication is complete so the plugin can load screens.
- Loading / empty / error covered: yes. The handoff times out after 60 seconds, shows the timeout or API error, and offers Try again. It does not spin until the proxy drops the socket.

### Sign in and open projects

- Persona job: enter LaunchPad and reach the project list.
- Entry: `/login` → Sign in with Google.
- Success outcome: session stored, navigate to `/projects`.
- Loading / empty / error covered: yes (signing-in state and sign-in error alert).
