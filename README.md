# Media Deck (GIF + MP4 + YouTube)

A lightweight HTML/CSS/JS “deck” that can cue GIFs, MP4s, and YouTube links in sequence, plus a spacebar-triggered liminal visual and a bottom “Highlights of the year” panel that emits floating text entries over time.

## Run

Because browsers restrict local media playback + object URLs in some contexts, run from a local server:

```bash
python -m http.server 8000
```

Then open:

- http://localhost:8000

## Controls

- **Tiny left circle**: open/close Media panel
- **Tiny bottom circle**: open/close Highlights panel
- **Start** button: enables playback (browser gesture requirement)
- **Arrow keys**: previous/next cue
- **Spacebar**: toggle liminal space
  - In liminal space: drag to create more planes

## Skip toggles

Each cue has a **Skip/Unskip** button in the media panel.
- Skipped cues stay in the lineup but are bypassed by autoplay and arrow key navigation.
- If everything is skipped, playback stops until at least one item is unskipped.

## FX hotkeys (live filters + interactive overlays)

Click the viewer to focus it, then press:
- **1**: Deepfry filter
- **2**: Glitch filter
- **3**: Planes overlay (drag to spawn planes)
- **4**: Glitter trail (move mouse)
- **5**: Fireworks (click to spawn)
- **6**: Noir grain (black & white + grain)
- **7**: CRT/VHS (scanlines + noise)
- **8**: Ripples (click)
- **9**: Confetti cannon (click/drag)
- **0**: Clear FX

## YouTube notes

If YouTube embeds fail to load for you, make sure you are running via **http://localhost** (not `file://`).

FX hotkeys are ignored while typing in any input/textarea/number box.

## Notes

- The playlist is in-memory (local file handles cannot be persisted safely in a plain browser app).
- The Highlights library *is* saved in `localStorage` and persists across refreshes.
