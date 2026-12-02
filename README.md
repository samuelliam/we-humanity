# WE, HUMANITY

**Live Instagram:** [@by.wehumanity](https://www.instagram.com/by.wehumanity/)

WE, HUMANITY is an AI-assisted editorial production system for researching, designing, reviewing, and publishing source-backed social carousels about human creativity, engineering, craft, and information design.

It turns a broad editorial brief into a publishable multi-slide story while keeping the process accountable: research is grounded in named sources, images are checked against licence rules, AI-generated visuals are labelled, and a human approval step is required before publication.

## The problem it solves

High-quality editorial social content normally involves several manual jobs: choosing a worthwhile subject, researching it, verifying claims, finding legally usable imagery, writing platform-specific copy, designing slides, and coordinating approval and publishing.

WE, HUMANITY organizes those jobs into a connected workflow. It gives a small editorial team a reusable production system rather than a one-off content generator.

## How the workflows connect

```mermaid
flowchart LR
    A[Editorial brief] --> W1[WF1: Research backlog]
    W1 --> W2[WF2: Draft source-backed story]
    W2 --> W3[WF3c: Find and verify visuals]
    W3 --> W4[WF4: Write, design, and render carousel]
    W4 --> H[Human review and approval]
    H --> P[Instagram, LinkedIn, and X publishing]
    S[WE, HUMANITY Studio] --> W2
    S --> H
```

## Workflow details

### WF1 — Research backlog

**Purpose:** Finds a small set of potential stories that fit the series: real objects, structures, instruments, or information-design systems shaped by a concrete human constraint.

**How it works:** It checks existing Airtable story titles to avoid duplicates, asks the research model for documented candidates across the rotating editorial themes, and places the strongest candidates into a backlog for later drafting.

**Output:** A queue of researchable subjects with enough factual grounding to begin the story workflow.

### WF2 — Draft story

**Purpose:** Turns a selected backlog subject into a source-backed editorial story.

**How it works:** Before drafting, it checks whether the backlog item already links to a Story. If so, it marks the backlog item `used`, skips the story-generation model, and sends that Story directly to WF3c for image research. It also checks for an existing Story with the same title as a fallback and marks that backlog item `used` before handoff. Only new subjects go through the four narrative layers: **Glance**, **Explore**, **Deep Dive**, and **Remember**, with source context and review flags.

**Guardrail:** The workflow does not automatically approve a story. Any dates, quantities, quotations, or strong historical claims are surfaced for human review.

### WF3c — Image research and asset verification

**Purpose:** Finds visuals that accurately represent each part of the story and can be used legally.

**How it works:** It plans 4–7 slide-specific image subjects, searches Wikimedia Commons first, then Openverse, and applies deterministic checks to each candidate. It accepts only public-domain, CC0, CC BY, or CC BY-SA imagery with source-page and resolution requirements. When no valid source image exists, it can request a documentary-style AI visual and labels it as AI-generated.

**Output:** Selected assets with source URLs, licence data, attributions, confidence, and review status. Failed downloads and unresolved image matches are recorded for follow-up rather than silently passing through.

**Asset storage:** WF3c stores image bytes and per-slide source, licence, credit, and review metadata in a private Firebase Storage manifest. Airtable remains the source for Stories and Backlog, but new runs no longer create one Airtable Asset record per slide. WF4 reads the manifest and private objects through the loopback-only Studio service, with a fallback for legacy Airtable `File` attachments. Research images do not receive public Firebase download tokens.

### WF4 — Carousel production and publishing

**Purpose:** Converts an approved story and its verified assets into platform-ready social content.

**How it works:** It polishes carousel and caption copy, selects a slide layout and typography treatment, runs deterministic 2D SVG overlap checks, renders 4–7 `1080 × 1350` SVG slides, converts them to PNGs through the local render service, and prepares captions for Instagram, LinkedIn, and X. The Studio supports previews, reruns (`Re-style Carousel`), `.zip` downloads, **Recommended IG Music**, a **Google Flow Reel** tab (per-scene `9:16` video prompts + voiceover script), **Delete**, and direct Instagram publishing via temporary Firebase Storage URLs (with automatic Storage and local `assets/` cleanup after publish).

**Performance feedback:** Studio supports manually recording 24-hour and 7-day Instagram/TikTok post metrics per story. It shows save, share, and follow rates, summarizes trends only after at least three posts have comparable 7-day data, and passes those aggregate observations to WF1 as a non-binding story-selection signal. Snapshots are stored in local `renders/<storyId>.meta.json` metadata; they are not yet synced to Airtable.

**Guardrail:** Instagram publishing requires approval in Studio. WF4 still calls the publish endpoint after rendering, but the publisher returns `approvalRequired` and uploads nothing until a person approves; re-rendering any slide makes the approval stale. Publishing status is recorded so retries do not duplicate posts when one platform succeeds and another fails.

**Editorial profile:** `config/carousel-profile.json` currently selects `legacy`, restoring the previous 4–7-slide planning and copy prompts. To try the factual four-slide format again, set `"mode": "factual-explainer-4"`. The profile is read at runtime; already-rendered or published posts are not changed. WF4 shares carousel copy and slide renders across platforms, so the profile affects shared outputs rather than TikTok alone. Existing stories with previously researched assets retain their existing slide count when rerendered.

### Story videos (WF5 + Remotion)

**Purpose:** Turns an approved carousel into a narrated 25–90 second 1080×1920 MP4, with code written for that story.

**How it works:** In Studio's **Video** tab, **Generate Video** starts `scripts/video/job.js` as a detached process. It collects the approved copy and the story's private images, has Gemini TTS (`gemini-3.8-flash-tts`, voice Rami) read each slide's heading and body word for word (cached, so regenerating costs no new speech), has Claude Code write `Scene.tsx`, checks it, allows up to two repairs, and renders it with Remotion (`video/reels/`). If Claude is signed out or out of usage, OpenCode takes over; any other failure stops the job. WF5 starts the same job from n8n and finishes at "ready for review".

**Guardrails:**
- The agents have file tools only, work in a folder outside the repo, get no project secrets, and run inside a macOS sandbox. The scene code is checked before it runs and renders in a second sandbox with no network.
- Words appear only through kit components: approved text word for word, numbers found in that text, short labels without digits, and a credit on every photo.
- A video needs its **own approval**, tied to that exact file and to the approved carousel. Re-styling, re-approving or regenerating voids it. Nothing is uploaded before then.
- TikTok receives an inbox draft only. Instagram publishes a public Reel. If a reply is lost, Studio asks you to check before sending again.

**Set up once:**

```bash
cd video/reels && npm install --ignore-scripts && npx remotion browser ensure
```

```bash
claude auth login
```

Narration needs `GEMINI_API_KEY` in `.env`; `VIDEO_TTS_VOICE` (default `Rami`), `VIDEO_TTS_MODEL` (default `gemini-3.8-flash-tts`) and `VIDEO_NARRATION=off` (silent videos) and `VIDEO_TTS_PER_MINUTE` (default 8, under Gemini Tier 1's 10 requests per minute) are optional. Other optional settings: `VIDEO_OPENCODE_MODEL` (backup model; without it there is no backup), `VIDEO_CLAUDE_MODEL` (default: your account's default), `VIDEO_MAX_USD` (cap per Claude call, default 3). Only stories whose images are in private Firebase Storage can have a video. Requires macOS (`sandbox-exec`, `sips`) and Homebrew `ffmpeg`.

### Remotion video pilot

`video/remotion-minard/` is a separate OpenCode/Remotion prototype for a silent, 24-second, 9:16 TikTok explainer using Charles Minard's public-domain chart. Preview it with `cd video/remotion-minard && npm install && npm run dev`; after human approval, `npm run render` creates `out/minard-tiktok.mp4`. It is not connected to WF4 and does not upload or publish.

## Why this is more than content generation

The system connects models to bounded tools and stateful business data:

| Concern | How it is handled |
| --- | --- |
| Research quality | Subject-specific prompts, source requirements, validation flags, and review gates |
| Asset rights | Deterministic licence and metadata filters before an image can proceed |
| Operational state | Airtable records track briefs, stories, assets, review status, and publishing outcomes |
| Tool use | n8n workflows call research, image, rendering, storage, and publishing services in sequence |
| Human control | Workflows do not automatically approve stories; publication requires explicit review |
| Failure handling | Image failures and publishing status are recorded so runs can be reviewed or resumed safely |

## Technology

- **Orchestration:** n8n workflows (`WF1`, `WF2`, `WF3c`, and `WF4`)
- **AI models:** Gemini, OpenAI, Anthropic, and other configured providers through n8n
- **Editorial database:** Airtable
- **Studio:** Node.js local web application
- **Rendering:** SVG generation plus a headless-Chrome PNG render service
- **Publishing & Media Hosting:** Instagram Graph API ([@by.wehumanity](https://www.instagram.com/by.wehumanity/)) backed by temporary Firebase Storage URLs, with architecture for LinkedIn and X distribution
- **Image sources:** Wikimedia Commons, Openverse, and labelled AI-generated fallback imagery

## Repository guide

| Path | Purpose |
| --- | --- |
| [app/](app) | Local WE, HUMANITY Studio server and browser interface |
| [video/reels/](video/reels) | Remotion kit, agent guide, and sandbox profiles for per-story videos |
| [scripts/video/](scripts/video) | Video job runner, checks, and agent adapters |
| [video/remotion-minard/](video/remotion-minard) | Separate Remotion Studio project and local Minard TikTok video pilot |
| [n8n/](n8n) | Sanitized workflow exports and import instructions |
| [scripts/](scripts) | Carousel rendering, PNG conversion, and Instagram publishing helpers |
| [licence-filter.js](licence-filter.js) | Deterministic Wikimedia Commons licence and image-metadata filtering |
| [docs/WE-HUMANITY.md](docs/WE-HUMANITY.md) | Editorial rules, architecture, and workflow responsibilities |
| [docs/GOOGLE-FLOW-REELS-GUIDE.md](docs/GOOGLE-FLOW-REELS-GUIDE.md) | Step-by-step guide for producing `9:16` narrated Reels in Google Flow |
| [docs/fallback-architecture.md](docs/fallback-architecture.md) | Image-source fallback and licensing strategy |
| [docs/downstream-publishing-architecture.md](docs/downstream-publishing-architecture.md) | Social publishing and failure-handling architecture |

## Run locally

### Prerequisites

- Node.js 20 or later
- n8n instance for imported workflows
- Google Chrome for SVG-to-PNG rendering, or `CHROME_BIN` set to a compatible browser binary
- Credentials and accounts for the services you choose to enable

### Start everything

```bash
npm start
```

This runs `scripts/start.sh`: it starts n8n (5678), the render server (5690) and Studio (5695) if they are not already running, waits until each answers, checks the setup (credentials, video packages, Claude sign-in) and opens Studio. `npm run status` and `npm run stop` show and stop them; `scripts/start.sh logs` follows the logs in `$TMPDIR/wehumanity-logs`.

### Start the local tools one by one

```bash
# Start the SVG-to-PNG render service on http://127.0.0.1:5690
node scripts/render-server.js

# In another terminal, start the Studio on http://127.0.0.1:5695
node app/server.js

# Run the deterministic licence and workflow guard checks
node test.js
```

## Import n8n workflows

The workflow exports are deliberately sanitized for this public repository. They omit credentials, account metadata, workflow IDs, active state, and local-machine paths.

1. Import each workflow in [n8n/](n8n).
2. Reconnect credentials in your n8n instance.
3. Set `WE_HUMANITY_ROOT` to the repository’s absolute path in n8n’s environment.
4. Replace the Airtable placeholder identifiers with your own workspace resources.
5. Test every external integration before activating or publishing.

See [n8n/README.md](n8n/README.md) for the full import checklist.

## Status and boundaries

This repository is a shareable portfolio version of the project. It contains the orchestration logic, Studio code, rendering helpers, documentation, and sanitized workflow exports. It intentionally excludes credentials, local renders, operational data, and account-specific workflow metadata.

No licence has been specified. Treat the source as proprietary unless the repository owner adds one.
