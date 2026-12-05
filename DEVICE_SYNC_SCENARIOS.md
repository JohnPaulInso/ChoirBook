# Per-Device Settings & Firestore Sync Reference

This document records how per-song viewer and presentation settings are separated, saved to Firestore, and preserved across **Phone**, **Tablet**, and **Desktop** in Choir Book Pro.

---

## 1. Device Buckets

Each device is automatically classified into one of three independent buckets:

| Bucket | Detection Rule |
| :--- | :--- |
| **Desktop** | Fine pointer / mouse (`(hover: hover) and (pointer: fine)`) |
| **Tablet** | Touch device with shortest screen edge `>= 600px` or width `>= 768px` |
| **Phone** | Touch device smaller than Tablet (`< 600px` shortest edge and `< 768px` width) |

---

## 2. Per-Song Settings Saved in Firestore

Every setting below is stored inside each song document in Firestore (and also preserved inside `.gsma` / `.gsm` exports and imports):

| Setting | Saved Per Song? | Separate by Device? | Firestore Field | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Viewer Font Size (Chords & Lyrics)** | Yes | Phone / Tablet / Desktop | `viewerFontSizes` (`{bucket}_{mode}`) | Chords mode and Lyrics mode also save separately. Desktop falls back to Tablet if not yet customized. |
| **Autoscroll Speed** | Yes | Phone / Tablet / Desktop | `viewerScrollSpeeds` (`{bucket}`) | Adjusting speed on Phone does not overwrite Tablet or Desktop. |
| **Autoscroll ON / OFF** | Yes | Phone / Tablet / Desktop | `viewerAutoscrollByDevice` (`{bucket}`) | Saved whenever you tap Play or Pause; automatically restored next time you open that song on that device. |
| **PPT Lines (1L–4L)** | Yes | Phone / Tablet / Desktop | `pptLinesByDevice` (`{bucket}`) | Each device remembers its preferred line count per song. |
| **PPT Zoom (%)** | Yes | Phone / Tablet / Desktop | `pptZooms` (`{bucket}_{lines}`) | Saved per device AND per line count (1L, 2L, 3L, 4L). |
| **PPT Last Slide** | Yes | Shared per song | `pptSlideIndex` | Reopening PPT mode returns to the exact slide you left off on. |

---

## 3. Example Scenarios

### Scenario A — Same Song on Tablet vs. Phone
Suppose for **Gather the People**:
- **On Tablet**: You set larger fonts, slower autoscroll speed, and tap Pause so autoscroll is **OFF**.
- **On Phone**: You set smaller fonts, faster autoscroll speed, and tap Play so autoscroll is **ON**.

**Result:**
- Reopening **Gather the People** on **Tablet** restores the larger font, slow speed, and autoscroll **OFF**.
- Reopening **Gather the People** on **Phone** restores the smaller font, fast speed, and autoscroll **ON**.
- Neither device overwrites the other's settings in Firestore.

### Scenario B — Desktop Preparation + Live Mobile/Tablet Use
- You open a song on **Desktop** to edit lyrics, adjust desktop preview zoom, or test PPT mode at `2L` / `90%`.
- Your **Phone** (`2L` / `80%`) and **Tablet** (`3L` / `100%`) keep their own independent viewer font sizes, speeds, autoscroll states, and PPT zooms.

### Scenario C — Confirming Firestore Push & Offline Queue
- Changes save locally immediately and sync to Firestore in the background.
- If your tablet or phone is **offline** when you edit songs, speeds, fonts, or flags:
  1. Every change is saved immediately to local storage and added to the offline dirty queue (`cbp_offline_dirty`).
  2. As soon as the device reconnects to the internet (or when you pull down to refresh on the song list), the app automatically flushes all queued offline edits up to Firestore, and other signed-in devices receive them live via Firestore's real-time listener.
  3. **Conflict note**: Because each song is stored as one document, if you edit the **same song** offline on Tablet AND also edit that **same song** on Phone before Tablet reconnects, whichever device uploads last overwrites that song document. Editing **different songs** offline or editing on one device while offline syncs cleanly with zero conflict.
- Exporting to `.gsma` includes all per-device fields (`viewerFontSizes`, `viewerScrollSpeeds`, `viewerAutoscrollByDevice`, `pptZooms`, `pptLinesByDevice`, `flag`, etc.) so backups restore your exact multi-device setup.
