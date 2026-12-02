# Minard TikTok Video

A 24-second, 9:16 factual explainer based on Charles Minard's public-domain
1869 map of Napoleon's 1812–1813 Russian campaign. The video animates the
chart's visual encodings; it does not narrate or invent historical scenes.

## Preview

```bash
npm install
npm run dev
```

The main composition is **MinardTikTok**. Scene components are separately
registered under **Scenes** for review and adjustment in Remotion Studio.

## Render after approval

```bash
npx remotion render MinardTikTok out/minard-tiktok.mp4 --license-key=free-license --is-production=false
```

`out/` is gitignored. This project does not upload or publish the rendered
video.

## Source

- **Minard.png** — Charles Minard, 1869; public domain, Wikimedia Commons:
  <https://commons.wikimedia.org/wiki/File:Minard.png>
- The chart itself lists approximately 422,000 men at the starting point.
  Other values and labels are shown only where visible in the source graphic.

The source image and its derivative crops in `public/` retain the public-domain
status of the original work. Attribution is included in the video.

## Agent setup

Remotion Agent Skills are installed in `.agents/skills/`. OpenCode can edit
the React composition in this project. Review all generated changes and
historical claims in Studio before rendering or publishing.
