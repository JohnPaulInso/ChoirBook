# Graph Report - Choir Book Pro  (2027-01-01)

## Corpus Check
- 74 files · ~264,410 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 37 file(s) not represented in the graph (top: .xml 11, .woff2 8, (none) 3)

## Summary
- 592 nodes · 1638 edges · 40 communities (23 shown, 17 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 47 edges (avg confidence: 0.91)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- PPT Presentation & Psalm Engine
- Song List & Modal Views
- Line Parser & Voice Markers
- Core App & SVG Diagrams
- Cloud Sync & Theme Logos
- Capacitor & NPM Config
- Document & PPTX Export Tools
- Android Launcher & Splash Icons
- Firestore Offline Queue
- Android Input & Mouse Events
- Daily Psalm Calendar Fetcher
- Metadata Store Getters
- GoogleOneTap Native Bridge
- Chord Voicing & Audio Baking
- Device Sync & GSMA Specs
- Android Unit & Instrumented Tests
- Web App Manifest Config
- All Seasons Choir Branding
- Chord Syntax & Prompt Docs
- Song & Setlist Store API
- Architecture & Setup Docs
- PWA App Icon Assets
- Web Audio Piano Playback
- Liturgical Mass Ordering
- St. Vincent Ferrer Parish Seal
- HTML Shell & GIS Scripts
- Vercel Psalm Serverless Proxy
- Legacy Service Worker
- Root Service Worker Cache
- Setup Instructions Doc

## God Nodes (most connected - your core abstractions)
1. `renderViewer()` - 80 edges
2. `wireModal()` - 66 edges
3. `renderListView()` - 55 edges
4. `renderEditor()` - 46 edges
5. `modalHtml()` - 44 edges
6. `escapeHtml()` - 39 edges
7. `isPptOnlyUser()` - 39 edges
8. `wirePptOverlayEvents()` - 35 edges
9. `renderSongSheetContent()` - 33 edges
10. `get()` - 29 edges

## Surprising Connections (you probably didn't know these)
- `All Seasons' Choir Logo (White Transparent PNG)` --semantically_similar_to--> `All Seasons' Choir Icon Logo (White WebP)`  [INFERRED] [semantically similar]
  all_seasons_choir_logo_white_transparent.png → icons/choir-logo-white.webp
- `All Seasons' Choir Logo (Black PNG)` --semantically_similar_to--> `All Seasons' Choir Icon Logo (White WebP)`  [INFERRED] [semantically similar]
  asclogo_black.png → icons/choir-logo-white.webp
- `All Seasons' Choir Icon Logo (White WebP)` --implements--> `White Foreground Dark-Surface Brand Mark Variant`  [INFERRED]
  icons/choir-logo-white.webp → all_seasons_choir_logo_white_transparent.png
- `Shrine Logo WebP Variant (icons/shrine-logo.webp)` --compressed_variant_of--> `St. Vincent Ferrer Parish Transparent Seal (st_vincent_ferrer_logo_transparent.png)`  [INFERRED]
  icons/shrine-logo.webp → st_vincent_ferrer_logo_transparent.png
- `Google Auth & One-Tap Integration Guide` --conceptually_related_to--> `Choir Book Pro Architecture Blueprint`  [INFERRED]
  GOOGLE_AUTH_SETUP.md → DESIGN_PLAN.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Choir Book Documentation & Architecture Suite** — design_plan_architecture_blueprint, google_auth_setup_guide, improvements_changelog, mass_flow_liturgy_structure, setup_instructions_dev_guide [EXTRACTED 1.00]
- **All Seasons' Choir Logo Asset Suite** — all_seasons_choir_logo_white_transparent_logo, asclogo_black_logo, icons_choir_logo_white_logo [INFERRED 0.95]
- **Choir Book Pro PWA Icon and Branding Suite** — icons_icon_192_pwa_icon_192, icons_icon_512_pwa_icon_512, icons_logo_1024_master_logo_1024, icons_newer_logo_updated_logo, icons_logo_1024_gold_clef_book_cross_emblem [EXTRACTED 1.00]
- **Android Brand Identity Assets (Splash & Launcher Icons)** — android_app_src_main_res_drawable_splash_logo_image, android_app_src_main_res_mipmap_xxxhdpi_ic_launcher_image, android_app_src_main_res_drawable_splash_logo_choir_book_pro_emblem, android_app_src_main_res_mipmap_xxxhdpi_ic_launcher_android_launcher_icon_family [INFERRED 0.95]

## Communities (40 total, 17 thin omitted)

### Community 0 - "PPT Presentation & Psalm Engine"
Cohesion: 0.05
Nodes (80): acquirePptWakeLock(), autoApplyTodayPsalmToSong(), buildGospelPptSlides(), buildPptSectionAnchors(), buildPptSlides(), extractDefaultPrayerResponse(), findMassPartCue(), getActivePptChoir() (+72 more)

### Community 1 - "Song List & Modal Views"
Cohesion: 0.10
Nodes (67): autoOrganizeAllSongsByTitle(), buildSongListRowsHtml(), canAccessPersonalLibrary(), cleanSongTitleForDisplay(), closeActiveModal(), countUniqueFolderSongs(), currentSong(), deleteFromTrashForever() (+59 more)

### Community 2 - "Line Parser & Voice Markers"
Cohesion: 0.06
Nodes (59): applyPrayerResponseToBody(), classifyLine(), closeEditorOverlay(), decodeEditorVoiceMarkers(), detectVoiceBlockHeader(), encodeEditorVoiceMarkers(), escapeHtml(), extractPriestData() (+51 more)

### Community 3 - "Core App & SVG Diagrams"
Cohesion: 0.05
Nodes (24): autoAssignFoldersByTitle(), buildFretboardSVG(), buildKeyboardSVG(), canEditLiturgicalDialogues(), currentSetlist(), formatRelativeTime(), getCueChordMap(), getCueChordText() (+16 more)

### Community 4 - "Cloud Sync & Theme Logos"
Cohesion: 0.11
Nodes (33): applyCloudDeltaDocs(), applyFolderTheme(), compressLogoFileToDataUrl(), dedupeSongsArray(), ensureCollectInPsalmCue(), ensureGreatAmenMigration(), getActivePptParish(), getLastSyncAt() (+25 more)

### Community 5 - "Capacitor & NPM Config"
Cohesion: 0.07
Nodes (25): config, author, dependencies, @capacitor/android, @capacitor/app, @capacitor/cli, @capacitor/core, @capacitor-firebase/authentication (+17 more)

### Community 7 - "Document & PPTX Export Tools"
Cohesion: 0.13
Nodes (15): blobToBase64(), buildExportBlocks(), buildPptxBlob(), buildPrintableSongHtml(), buildStoredZipBlob(), computePptSlideFontPt(), crc32Bytes(), escHtml() (+7 more)

### Community 8 - "Android Launcher & Splash Icons"
Cohesion: 0.12
Nodes (18): Choir Book Pro Golden Treble Clef, Cross & Open Songbook Emblem, Android Splash Screen Logo (drawable/splash_logo.png), Android Adaptive Launcher Foreground HDPI (mipmap-hdpi/ic_launcher_foreground.png), Android Launcher Icon HDPI (mipmap-hdpi/ic_launcher.png), Android Round Launcher Icon HDPI (mipmap-hdpi/ic_launcher_round.png), Android Adaptive Launcher Foreground MDPI (mipmap-mdpi/ic_launcher_foreground.png), Android Launcher Icon MDPI (mipmap-mdpi/ic_launcher.png), Android Round Launcher Icon MDPI (mipmap-mdpi/ic_launcher_round.png) (+10 more)

### Community 10 - "Firestore Offline Queue"
Cohesion: 0.18
Nodes (17): clearOfflineDeleteKey(), clearOfflineDirtyKey(), _col(), delete(), deleteSetlist(), deleteSong(), flushOfflineDirtyQueue(), getAllDocsOnce() (+9 more)

### Community 12 - "Daily Psalm Calendar Fetcher"
Cohesion: 0.23
Nodes (15): autoSyncDailyPsalmsInBackground(), decodeHtmlEntitiesPlain(), ensurePsalmSeedLoaded(), fetchPsalmForDate(), fetchPsalmViaApi(), fetchUniversalisJsonp(), formatFriendlyIsoDate(), formatIsoDateLocal() (+7 more)

### Community 13 - "Metadata Store Getters"
Cohesion: 0.13
Nodes (15): get(), getArtists(), getCategories(), getCueChords(), getCustomCues(), getDeletedSongKeys(), getFolderColors(), getMassParts() (+7 more)

### Community 15 - "Chord Voicing & Audio Baking"
Cohesion: 0.22
Nodes (13): bakeChordAudioBuffer(), chordTones(), detectKeyFromBody(), extractChordsFromBody(), getChordVoicingNotes(), getGuitarShape(), getUniqueSongChordsInOrder(), noteIndex() (+5 more)

### Community 16 - "Device Sync & GSMA Specs"
Cohesion: 0.24
Nodes (11): Device Buckets (Phone, Tablet, Desktop), Firestore Per-Song Sync, GSMA/GSM Export & Import (.gsma / .gsm), Offline Dirty Queue (cbp_offline_dirty), pptLinesByDevice, pptSlideIndex, pptZooms, viewerAutoscrollByDevice (+3 more)

### Community 18 - "Web App Manifest Config"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, orientation, short_name, start_url (+1 more)

### Community 19 - "All Seasons Choir Branding"
Cohesion: 0.54
Nodes (8): All Seasons' Choir Wordmark and Brand Identity, White Foreground Dark-Surface Brand Mark Variant, All Seasons' Choir Logo (White Transparent PNG), Christian Cross, Treble Clef, and Praying Figure Emblem, Black Foreground Light-Surface Brand Mark Variant, All Seasons' Choir Logo (Black PNG), Compressed WebP App Icon Asset, All Seasons' Choir Icon Logo (White WebP)

### Community 20 - "Chord Syntax & Prompt Docs"
Cohesion: 0.29
Nodes (8): Choir Book Pro, Per-Device Settings & Firestore Sync Reference, Choir Book Pro, Chord Line Prefix (> ), Gemini Prompt — Songbook Chord & Lyrics Formatter, Short Readable Lyric Line Formatting, Song Section Labels & Arrangement Cues, Syllable-Aligned Chord Placement

### Community 21 - "Song & Setlist Store API"
Cohesion: 0.29
Nodes (7): getAll(), getAllSetlists(), getAllSongs(), getSetlist(), getSong(), listSetlists(), listSongs()

### Community 22 - "Architecture & Setup Docs"
Cohesion: 0.33
Nodes (6): Choir Book Pro Architecture Blueprint, Information Architecture & Navigation, Offline-First Storage Engine, Google Auth & One-Tap Integration Guide, Choir Book Pro Improvements & Changelog, Liturgical Mass Order & Cues Structure

### Community 23 - "PWA App Icon Assets"
Cohesion: 0.60
Nodes (6): PWA App Icon 192x192 (icon-192.png), PWA Manifest App Icon Sizing (192px & 512px), PWA App Icon 512x512 (icon-512.png), Choir Book Pro Gold Emblem (Open Book, Treble Clef, Cross), Master Brand Logo 1024x1024 (logo-1024.png), Updated Brand Logo Asset (NEWER LOGO.png)

### Community 24 - "Web Audio Piano Playback"
Cohesion: 0.33
Nodes (6): ensurePianoAudioBus(), findAudioStartOffset(), handleStaffPlayClick(), playPianoNote(), preloadPianoSamples(), stopActiveMelodyPlayback()

### Community 25 - "Liturgical Mass Ordering"
Cohesion: 0.33
Nodes (6): getLiturgicalDialogueSongs(), getOrderedSongSections(), isSeededDefaultSong(), isSongMatchingMassPart(), matchesAnchorPart(), syncLiturgicalDialogues()

### Community 26 - "St. Vincent Ferrer Parish Seal"
Cohesion: 0.60
Nodes (5): Shrine Logo WebP Variant (icons/shrine-logo.webp), Lightweight Shrine Branding & App Icon Asset, St. Vincent Ferrer Parish Transparent Seal (st_vincent_ferrer_logo_transparent.png), Archdiocesan Shrine and Parish of Saint Vincent Ferrer (Bogo City, Cebu), Octagonal Emblem of Saint Vincent Ferrer

### Community 27 - "HTML Shell & GIS Scripts"
Cohesion: 0.40
Nodes (4): #app Container, css/fonts.css, Google Identity Services (GIS) SDK, css/style.css

## Knowledge Gaps
- **35 isolated node(s):** `@capacitor-firebase/authentication`, `@capacitor/android`, `@capacitor/app`, `@capacitor/core`, `@capacitor/screen-orientation` (+30 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 136 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **17 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Firestore Per-Song Sync` connect `Device Sync & GSMA Specs` to `Chord Syntax & Prompt Docs`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `renderEditor()` (e.g. with `isRealChordToken()` and `tokenLooksLikeChord()`) actually correct?**
  _`renderEditor()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `@capacitor-firebase/authentication`, `@capacitor/android`, `@capacitor/app` to the rest of the system?**
  _35 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `PPT Presentation & Psalm Engine` be split into smaller, more focused modules?**
  _Cohesion score 0.05443037974683544 - nodes in this community are weakly interconnected._
- **Why does `renderEditor()` connect `Line Parser & Voice Markers` to `Song List & Modal Views`, `Core App & SVG Diagrams`, `Cloud Sync & Theme Logos`, `Chord Voicing & Audio Baking`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **Should `Song List & Modal Views` be split into smaller, more focused modules?**
  _Cohesion score 0.09724106739032112 - nodes in this community are weakly interconnected._
- **Why does `MainActivity` connect `Android Input & Mouse Events` to `Android MainActivity Imports`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._