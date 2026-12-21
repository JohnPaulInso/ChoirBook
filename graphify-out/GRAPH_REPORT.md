# Graph Report - Choir Book Pro  (2026-12-21)

## Corpus Check
- 66 files · ~174,436 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 34 file(s) not represented in the graph (top: .xml 11, .woff2 6, (none) 3)

## Summary
- 503 nodes · 1341 edges · 30 communities (15 shown, 15 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 17 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 20
- Community 21

## God Nodes (most connected - your core abstractions)
1. `renderViewer()` - 70 edges
2. `wireModal()` - 50 edges
3. `renderListView()` - 49 edges
4. `renderEditor()` - 42 edges
5. `modalHtml()` - 38 edges
6. `escapeHtml()` - 36 edges
7. `renderSetlistEditor()` - 28 edges
8. `get()` - 27 edges
9. `renderSongSheetContent()` - 27 edges
10. `wirePptOverlayEvents()` - 27 edges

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

## Communities (30 total, 15 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.08
Nodes (73): autoOrganizeAllSongsByTitle(), cleanSongTitleForDisplay(), closeActiveModal(), closeEditorOverlay(), countUniqueFolderSongs(), decodeEditorVoiceMarkers(), deleteFromTrashForever(), downloadGSMA() (+65 more)

### Community 1 - "Community 1"
Cohesion: 0.05
Nodes (22): autoAssignFoldersByTitle(), canEditLiturgicalDialogues(), currentSetlist(), ensurePianoAudioBus(), findAudioStartOffset(), getCueChordMap(), getCueChordText(), iconArrowDown() (+14 more)

### Community 2 - "Community 2"
Cohesion: 0.09
Nodes (37): bakeChordAudioBuffer(), buildFretboardSVG(), buildKeyboardSVG(), chordTones(), detectKeyFromBody(), extractChordsFromBody(), formatRelativeTime(), getActiveScopeKey() (+29 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (35): currentSong(), getActiveViewerFontSize(), getCueAccidentalsPref(), getCueKeyIdx(), getCueNoteMode(), getCueSemis(), getSongAutoscrollEnabled(), getSongScrollSpeed() (+27 more)

### Community 4 - "Community 4"
Cohesion: 0.12
Nodes (34): buildPptSlides(), classifyLine(), detectVoiceBlockHeader(), escapeHtml(), extractPriestData(), extractResponseData(), findMassPartCue(), getArrCueClass() (+26 more)

### Community 6 - "Community 6"
Cohesion: 0.08
Nodes (30): Choir Book Pro Architecture & Design Blueprint, Development & Deployment Pipeline (Capacitor, a.bat, g.bat), Dual-Layer Storage Pattern (Local Cache + Cloud Firestore), Information Architecture & Navigation Modules, Meta Documents (meta:categories, meta:massparts), Scalability & Extensibility Roadmap, Setlist / Mass Plan Document Schema (setlist:<uuid>), Song Document Schema (song:<uuid>) (+22 more)

### Community 7 - "Community 7"
Cohesion: 0.07
Nodes (25): config, author, dependencies, @capacitor/android, @capacitor/app, @capacitor/cli, @capacitor/core, @capacitor-firebase/authentication (+17 more)

### Community 8 - "Community 8"
Cohesion: 0.16
Nodes (25): acquirePptWakeLock(), buildPptSectionAnchors(), getDefaultPptZoom(), getFreshPptSlideIndex(), getNextPptTheme(), getPptDeviceBucket(), getPptThemeLabel(), getPptZoomPercent() (+17 more)

### Community 9 - "Community 9"
Cohesion: 0.10
Nodes (25): _col(), get(), getAll(), getAllDocsOnce(), getAllSetlists(), getAllSongs(), getArtists(), getCanonicalUserDocId() (+17 more)

### Community 11 - "Community 11"
Cohesion: 0.13
Nodes (15): blobToBase64(), buildExportBlocks(), buildPptxBlob(), buildPrintableSongHtml(), buildStoredZipBlob(), computePptSlideFontPt(), crc32Bytes(), escHtml() (+7 more)

### Community 12 - "Community 12"
Cohesion: 0.31
Nodes (13): applyCloudDeltaDocs(), applyFolderTheme(), dedupeSongsArray(), ensureCollectInPsalmCue(), getLastSyncAt(), hydrateInitialState(), loadAll(), normalizeSetlist() (+5 more)

### Community 13 - "Community 13"
Cohesion: 0.18
Nodes (13): buildSongListRowsHtml(), canAccessPersonalLibrary(), getCurrentViewSectionTitle(), getExpandedSetlistItemsWithLit(), getFilteredSongsForCurrentView(), getLiturgicalDialogueSongs(), getOrderedSongSections(), getViewerSongList() (+5 more)

### Community 16 - "Community 16"
Cohesion: 0.26
Nodes (12): clearOfflineDeleteKey(), clearOfflineDirtyKey(), delete(), deleteSetlist(), deleteSong(), flushOfflineDirtyQueue(), getOfflineDeleteMap(), getOfflineDirtyMap() (+4 more)

### Community 17 - "Community 17"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, orientation, short_name, start_url (+1 more)

### Community 18 - "Community 18"
Cohesion: 0.33
Nodes (6): publishMasterUidToCloud(), renderAuthView(), resolveMasterUidFromCloud(), seedIfEmpty(), selectAdapter(), syncPptOnlyBodyClass()

## Ambiguous Edges - Review These
- `Android Debug SHA-1 Fingerprint & google-services.json (choirbook-2317)` → `Google Auth Provider, Authorized Domain (127.0.0.1) & Android SHA-1`  [AMBIGUOUS]
  GOOGLE_AUTH_SETUP.md · relation: semantically_similar_to

## Knowledge Gaps
- **9 isolated node(s):** `@capacitor-firebase/authentication`, `@capacitor/android`, `@capacitor/app`, `@capacitor/core`, `@capacitor/screen-orientation` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 110 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `renderEditor()` connect `Community 0` to `Community 1`, `Community 2`, `Community 4`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
- **What connects `@capacitor-firebase/authentication`, `@capacitor/android`, `@capacitor/app` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.08028919330289193 - nodes in this community are weakly interconnected._
- **Why does `renderViewer()` connect `Community 3` to `Community 0`, `Community 1`, `Community 2`, `Community 4`, `Community 8`, `Community 13`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.052854122621564484 - nodes in this community are weakly interconnected._
- **Why does `wireModal()` connect `Community 0` to `Community 1`, `Community 2`, `Community 3`, `Community 4`, `Community 8`, `Community 12`, `Community 13`?**
  _High betweenness centrality (0.004) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Android Debug SHA-1 Fingerprint & google-services.json (choirbook-2317)` and `Google Auth Provider, Authorized Domain (127.0.0.1) & Android SHA-1`?**
  _Edge tagged AMBIGUOUS (relation: semantically_similar_to) - confidence is low._