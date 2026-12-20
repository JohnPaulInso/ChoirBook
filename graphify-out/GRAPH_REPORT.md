# Graph Report - Choir Book Pro  (2026-12-20)

## Corpus Check
- 66 files · ~170,574 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 34 file(s) not represented in the graph (top: .xml 11, .woff2 6, (none) 3)

## Summary
- 486 nodes · 1292 edges · 31 communities (16 shown, 15 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 17 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Modals, Diagrams & Trash
- Song Viewer & Key Finder
- Core App & Song Metadata
- Offline Queue & Delta Sync
- Chord, Voice & Cue Parsing
- Architecture & Design Docs
- Capacitor & Package Config
- PPT Presentation & Zoom
- Lyrics OCR & Document Export
- Chord Editor & Voice Markers
- Android MainActivity & Intents
- Firestore Storage Adapter
- Song List & Mass Sections
- Piano Audio & Chord Synthesis
- Android Native Bridge Plugin
- Android Instrumentation Tests
- Auth, Login & PPT-Only Role
- PWA Web Manifest
- Store Read Helpers
- Legacy JS Service Worker
- Root Service Worker Cache

## God Nodes (most connected - your core abstractions)
1. `renderViewer()` - 69 edges
2. `wireModal()` - 50 edges
3. `renderListView()` - 49 edges
4. `renderEditor()` - 42 edges
5. `modalHtml()` - 38 edges
6. `escapeHtml()` - 36 edges
7. `renderSetlistEditor()` - 28 edges
8. `get()` - 27 edges
9. `renderSongSheetContent()` - 27 edges
10. `render()` - 24 edges

## Surprising Connections (you probably didn't know these)
- `Android Debug SHA-1 Fingerprint & google-services.json (choirbook-2317)` --semantically_similar_to--> `Google Auth Provider, Authorized Domain (127.0.0.1) & Android SHA-1`  [AMBIGUOUS] [semantically similar]
  GOOGLE_AUTH_SETUP.md → SETUP_INSTRUCTIONS.md
- `Offline Dirty Queue (cbp_offline_dirty) & Conflict Resolution` --conceptually_related_to--> `Dual-Layer Storage Pattern (Local Cache + Cloud Firestore)`  [INFERRED]
  DEVICE_SYNC_SCENARIOS.md → DESIGN_PLAN.md
- `Live Real-Time Multi-Device Sync (onSnapshot + Local Mirroring)` --conceptually_related_to--> `Dual-Layer Storage Pattern (Local Cache + Cloud Firestore)`  [INFERRED]
  IMPROVEMENTS.md → DESIGN_PLAN.md
- `Firestore Per-User Security Rules (users/{userId}/data)` --conceptually_related_to--> `Dual-Layer Storage Pattern (Local Cache + Cloud Firestore)`  [INFERRED]
  SETUP_INSTRUCTIONS.md → DESIGN_PLAN.md
- `Future Reliability & Performance Initiatives` --semantically_similar_to--> `Scalability & Extensibility Roadmap`  [INFERRED] [semantically similar]
  IMPROVEMENTS.md → DESIGN_PLAN.md

## Import Cycles
- None detected.

## Communities (31 total, 15 thin omitted)

### Community 0 - "Modals, Diagrams & Trash"
Cohesion: 0.09
Nodes (66): autoOrganizeAllSongsByTitle(), buildFretboardSVG(), buildKeyboardSVG(), canAccessPersonalLibrary(), cleanSongTitleForDisplay(), closeActiveModal(), deleteFromTrashForever(), downloadGSMA() (+58 more)

### Community 1 - "Song Viewer & Key Finder"
Cohesion: 0.08
Nodes (39): currentSong(), findMassPartCue(), getActiveViewerFontSize(), getCueAccidentalsPref(), getCueKeyIdx(), getCueNoteMode(), getCueSemis(), getMassPartCueKey() (+31 more)

### Community 2 - "Core App & Song Metadata"
Cohesion: 0.06
Nodes (14): autoAssignFoldersByTitle(), currentSetlist(), getCueChordMap(), getCueChordText(), getFreshPptSlideIndex(), iconArrowDown(), iconArrowUp(), iconEye() (+6 more)

### Community 3 - "Offline Queue & Delta Sync"
Cohesion: 0.10
Nodes (34): applyCloudDeltaDocs(), applyFolderTheme(), clearOfflineDeleteKey(), clearOfflineDirtyKey(), dedupeSongsArray(), delete(), deleteSetlist(), deleteSong() (+26 more)

### Community 4 - "Chord, Voice & Cue Parsing"
Cohesion: 0.14
Nodes (31): buildPptSlides(), classifyLine(), detectVoiceBlockHeader(), escapeHtml(), extractPriestData(), extractResponseData(), getArrCueClass(), getPsalmSlots() (+23 more)

### Community 5 - "Architecture & Design Docs"
Cohesion: 0.08
Nodes (30): Choir Book Pro Architecture & Design Blueprint, Development & Deployment Pipeline (Capacitor, a.bat, g.bat), Dual-Layer Storage Pattern (Local Cache + Cloud Firestore), Information Architecture & Navigation Modules, Meta Documents (meta:categories, meta:massparts), Scalability & Extensibility Roadmap, Setlist / Mass Plan Document Schema (setlist:<uuid>), Song Document Schema (song:<uuid>) (+22 more)

### Community 6 - "Capacitor & Package Config"
Cohesion: 0.07
Nodes (25): config, author, dependencies, @capacitor/android, @capacitor/app, @capacitor/cli, @capacitor/core, @capacitor-firebase/authentication (+17 more)

### Community 8 - "PPT Presentation & Zoom"
Cohesion: 0.14
Nodes (24): acquirePptWakeLock(), buildPptSectionAnchors(), getDefaultPptZoom(), getNextPptTheme(), getPptDeviceBucket(), getPptThemeLabel(), getPptZoomPercent(), getSongPptLines() (+16 more)

### Community 9 - "Lyrics OCR & Document Export"
Cohesion: 0.13
Nodes (15): blobToBase64(), buildExportBlocks(), buildPptxBlob(), buildPrintableSongHtml(), buildStoredZipBlob(), computePptSlideFontPt(), crc32Bytes(), escHtml() (+7 more)

### Community 10 - "Chord Editor & Voice Markers"
Cohesion: 0.14
Nodes (21): canEditLiturgicalDialogues(), closeEditorOverlay(), countUniqueFolderSongs(), decodeEditorVoiceMarkers(), encodeEditorVoiceMarkers(), getAllKnownArtists(), getAllKnownPersonalArtists(), iconRedo() (+13 more)

### Community 12 - "Firestore Storage Adapter"
Cohesion: 0.13
Nodes (18): _col(), get(), getAllDocsOnce(), getArtists(), getCanonicalUserDocId(), getCategories(), getCueChords(), getCustomCues() (+10 more)

### Community 13 - "Song List & Mass Sections"
Cohesion: 0.16
Nodes (14): buildSongListRowsHtml(), getActiveScopeKey(), getCurrentViewSectionTitle(), getExpandedSetlistItemsWithLit(), getFilteredSongsForCurrentView(), getLiturgicalDialogueSongs(), getOrderedSongSections(), getViewerSongList() (+6 more)

### Community 14 - "Piano Audio & Chord Synthesis"
Cohesion: 0.21
Nodes (13): bakeChordAudioBuffer(), chordTones(), ensurePianoAudioBus(), extractChordsFromBody(), findAudioStartOffset(), getGuitarShape(), noteIndex(), parseChordToken() (+5 more)

### Community 17 - "Auth, Login & PPT-Only Role"
Cohesion: 0.20
Nodes (11): performUserSignOut(), publishMasterUidToCloud(), renderAuthView(), renderSettingsView(), resolveMasterUidFromCloud(), seedIfEmpty(), selectAdapter(), setScreenKeepAwake() (+3 more)

### Community 18 - "PWA Web Manifest"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, orientation, short_name, start_url (+1 more)

### Community 19 - "Store Read Helpers"
Cohesion: 0.29
Nodes (7): getAll(), getAllSetlists(), getAllSongs(), getSetlist(), getSong(), listSetlists(), listSongs()

## Ambiguous Edges - Review These
- `Android Debug SHA-1 Fingerprint & google-services.json (choirbook-2317)` → `Google Auth Provider, Authorized Domain (127.0.0.1) & Android SHA-1`  [AMBIGUOUS]
  GOOGLE_AUTH_SETUP.md · relation: semantically_similar_to

## Knowledge Gaps
- **9 isolated node(s):** `@capacitor-firebase/authentication`, `@capacitor/android`, `@capacitor/app`, `@capacitor/core`, `@capacitor/screen-orientation` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 106 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `renderEditor()` connect `Chord Editor & Voice Markers` to `Modals, Diagrams & Trash`, `Core App & Song Metadata`, `Offline Queue & Delta Sync`, `Chord, Voice & Cue Parsing`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **What connects `@capacitor-firebase/authentication`, `@capacitor/android`, `@capacitor/app` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Modals, Diagrams & Trash` be split into smaller, more focused modules?**
  _Cohesion score 0.08997668997668998 - nodes in this community are weakly interconnected._
- **Why does `renderViewer()` connect `Song Viewer & Key Finder` to `Modals, Diagrams & Trash`, `Core App & Song Metadata`, `Chord, Voice & Cue Parsing`, `PPT Presentation & Zoom`, `Chord Editor & Voice Markers`, `Song List & Mass Sections`, `Piano Audio & Chord Synthesis`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **Should `Song Viewer & Key Finder` be split into smaller, more focused modules?**
  _Cohesion score 0.0796221322537112 - nodes in this community are weakly interconnected._
- **Why does `wireModal()` connect `Modals, Diagrams & Trash` to `Song Viewer & Key Finder`, `Core App & Song Metadata`, `Offline Queue & Delta Sync`, `Chord, Voice & Cue Parsing`, `PPT Presentation & Zoom`, `Chord Editor & Voice Markers`, `Song List & Mass Sections`?**
  _High betweenness centrality (0.004) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Android Debug SHA-1 Fingerprint & google-services.json (choirbook-2317)` and `Google Auth Provider, Authorized Domain (127.0.0.1) & Android SHA-1`?**
  _Edge tagged AMBIGUOUS (relation: semantically_similar_to) - confidence is low._