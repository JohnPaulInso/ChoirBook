(function(){
"use strict";

// (2026-07-13) native GoogleOneTap plugin bridge & wake lock; prev: none
const NativeGoogleOneTap = (typeof window !== 'undefined' && window.Capacitor && typeof window.Capacitor.registerPlugin === 'function')
  ? window.Capacitor.registerPlugin('GoogleOneTap')
  : (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins.GoogleOneTap : null);

let activeWakeLockSentinel = null;

async function setScreenKeepAwake(enable) {
  if (NativeGoogleOneTap && typeof NativeGoogleOneTap.setKeepScreenOn === 'function') {
    try {
      await NativeGoogleOneTap.setKeepScreenOn({ enable: !!enable });
    } catch (e) {}
  }
  if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && navigator.wakeLock) {
    try {
      if (enable) {
        if (!activeWakeLockSentinel) {
          activeWakeLockSentinel = await navigator.wakeLock.request('screen');
          activeWakeLockSentinel.addEventListener('release', () => {
            activeWakeLockSentinel = null;
          });
        }
      } else {
        if (activeWakeLockSentinel) {
          await activeWakeLockSentinel.release();
          activeWakeLockSentinel = null;
        }
      }
    } catch (e) {}
  }
}

function syncWakeLock() {
  const pref = (typeof localStorage !== 'undefined' && localStorage.getItem('cbp_keep_screen')) || 'viewer';
  if (pref === 'off') {
    setScreenKeepAwake(false);
    return;
  }
  if (pref === 'always') {
    setScreenKeepAwake(typeof document === 'undefined' || document.visibilityState === 'visible');
    return;
  }
  const isViewing = (typeof state !== 'undefined' && state.view === 'viewer') && (typeof document === 'undefined' || document.visibilityState === 'visible');
  setScreenKeepAwake(isViewing);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    syncWakeLock();
  });
}

/* ============================================================
   MUSIC THEORY CONSTANTS
   ============================================================ */
// (2026-07-13) default accidentals sharps with Bb instead of A#; prev: A#
const NOTES_SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','Bb','B'];
const NOTES_FLAT  = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const FLAT_KEYS = new Set(['F','Bb','Eb','Ab','Db','Gb','Cb','Dm','Gm','Cm','Fm','Bbm','Ebm']);

// (2026-07-13) expand chord intervals & regex for 2, 4, 5, sus, M7; prev: basic qualities
const QUALITY_INTERVALS = {
  '':[0,4,7], 'maj':[0,4,7], 'M':[0,4,7], '5':[0,7],
  'm':[0,3,7], 'min':[0,3,7],
  '7':[0,4,7,10], 'maj7':[0,4,7,11], 'M7':[0,4,7,11], 'maj9':[0,4,7,11,2],
  'm7':[0,3,7,10], 'min7':[0,3,7,10], 'm7b5':[0,3,6,10],
  'dim':[0,3,6], 'dim7':[0,3,6,9], 'aug':[0,4,8],
  'sus2':[0,2,7], '2':[0,2,7], 'add2':[0,2,4,7], 'sus4':[0,5,7], 'sus':[0,5,7], '4':[0,5,7],
  '6':[0,4,7,9], 'm6':[0,3,7,9],
  '9':[0,4,7,10,2], 'add9':[0,4,7,2], '11':[0,4,7,10,2,5], '13':[0,4,7,10,2,9]
};

const CHORD_RE = /^([A-G])(#|b)?(maj9|maj7|maj|M7|min7|min|m7b5|dim7|dim|sus2|sus4|sus|aug|add9|add2|m6|m7|m|2|4|5|6|7|9|11|13)?(\/([A-G])(#|b)?)?$/;

function noteIndex(letter, acc){
  let i = NOTES_SHARP.indexOf(letter);
  if(acc === '#') i = (i+1)%12;
  if(acc === 'b') i = (i-1+12)%12;
  return i;
}
function parseChord(token){
  const m = CHORD_RE.exec(token);
  if(!m) return null;
  return { root: m[1], acc: m[2]||'', quality: m[3]||'', bassRoot: m[5]||null, bassAcc: m[6]||'' };
}
// (2026-07-13) spell index 10 always as Bb, other accidentals follow preferFlat; prev: raw array
function spellNote(idx, preferFlat){
  const cleanIdx = (idx % 12 + 12) % 12;
  if(cleanIdx === 10) return 'Bb';
  return (preferFlat ? NOTES_FLAT : NOTES_SHARP)[cleanIdx];
}
function transposeToken(token, semis, preferFlat){
  const mWrap = /^([>(]*)(.*?)([.)]*)$/.exec(token);
  const pre = mWrap ? mWrap[1] : '', core = mWrap ? mWrap[2] : token, post = mWrap ? mWrap[3] : '';
  if(core.includes('-') && core !== '-'){
    return pre + core.split('-').map(p => transposeToken(p, semis, preferFlat)).join('-') + post;
  }
  const c = parseChord(core);
  if(!c) return token;
  const newRootIdx = (noteIndex(c.root,c.acc) + semis + 120) % 12;
  let out = spellNote(newRootIdx, preferFlat) + c.quality;
  if(c.bassRoot){
    const newBassIdx = (noteIndex(c.bassRoot,c.bassAcc) + semis + 120)%12;
    out += '/' + spellNote(newBassIdx, preferFlat);
  }
  return pre + out + post;
}
function transposeKeyLabel(key, semis){
  if(!key) return key;
  const minor = /m$/i.test(key.trim()) && !/maj/i.test(key);
  const base = key.replace(/m$/i,'');
  const m = /^([A-G])(#|b)?/.exec(base);
  if(!m) return key;
  const preferFlat = FLAT_KEYS.has(key);
  const idx = (noteIndex(m[1], m[2]||'') + semis + 120)%12;
  return spellNote(idx, preferFlat) + (minor ? 'm' : '');
}

/* Guitar shapes: base = frets for [str6(low E),str5,str4,str3,str2,str1(high E)], 'x' = muted, unshifted position = fret0 */
const SHAPE_E = {
  '':[0,2,2,1,0,0], 'm':[0,2,2,0,0,0], '7':[0,2,0,1,0,0], 'maj7':[0,2,1,1,0,0], 'm7':[0,2,0,0,0,0],
  'sus4':[0,2,2,2,0,0], 'sus2':[0,2,4,4,0,0], 'dim':[0,1,2,0,0,0], '6':[0,2,2,1,2,0], 'aug':[0,3,2,1,0,0]
};
const SHAPE_A = {
  '':['x',0,2,2,2,0], 'm':['x',0,2,2,1,0], '7':['x',0,2,0,2,0], 'maj7':['x',0,2,1,2,0], 'm7':['x',0,2,0,1,0],
  'sus4':['x',0,2,2,3,0], 'sus2':['x',0,2,2,0,0], 'dim':['x',0,1,2,1,'x'], '6':['x',0,2,2,2,2], 'aug':['x',0,3,2,1,'x']
};
const QUALITY_FALLBACK = {
  'M':'', 'maj':'', '5':'', 'min':'m', 'min7':'m7', 'm7b5':'dim', 'dim7':'dim', 'M7':'maj7', 'maj9':'maj7',
  '9':'7', 'add9':'', 'add2':'sus2', '2':'sus2', '4':'sus4', 'sus':'sus4', 'm6':'m', '11':'7', '13':'7'
};
function shapeQuality(q){
  if(SHAPE_E[q]!==undefined) return q;
  if(QUALITY_FALLBACK[q]!==undefined) return QUALITY_FALLBACK[q];
  return '';
}
function getGuitarShape(root, acc, quality){
  const rootIdx = noteIndex(root, acc);
  const q = shapeQuality(quality);
  const offE = (rootIdx - 4 + 12) % 12;
  const offA = (rootIdx - 9 + 12) % 12;
  let base, offset;
  if(offE <= offA){ base = SHAPE_E[q]; offset = offE; }
  else { base = SHAPE_A[q]; offset = offA; }
  const frets = base.map(f => f==='x' ? 'x' : f + offset);
  return { frets, offset };
}
function chordTones(root, acc, quality){
  const rootIdx = noteIndex(root, acc);
  const intervals = QUALITY_INTERVALS[quality] !== undefined ? QUALITY_INTERVALS[quality] : QUALITY_INTERVALS[''];
  return intervals.map(iv => (rootIdx+iv)%12);
}

/* ============================================================
   SVG DIAGRAM BUILDERS
   ============================================================ */
function buildFretboardSVG(frets, offset){
  const W=260, H=280, left=30, right=W-20, top=40, bottom=H-30;
  const stringGap = (right-left)/5;
  const numFretsShown = 4;
  const fretGap = (bottom-top)/numFretsShown;
  let s = `<svg class="fretboard" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`;
  for(let i=0;i<6;i++){
    const x = left + i*stringGap;
    s += `<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="var(--text-dim)" stroke-width="1.4"/>`;
  }
  for(let f=0; f<=numFretsShown; f++){
    const y = top + f*fretGap;
    s += `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="var(--line)" stroke-width="${f===0 && offset===0 ? 3 : 1.4}"/>`;
  }
  const romans = ['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
  if(offset>0){
    s += `<text x="${left-18}" y="${top+fretGap*0.7}" font-size="12" fill="var(--text-dim)" font-family="Manrope">${romans[offset]||offset}</text>`;
  }
  const frettedNow = frets.filter(f=>f!=='x');
  const minFret = Math.min(...frettedNow);
  if(offset>0 && frets.filter(f=>f===offset).length>=2){
    const idxs = frets.map((f,i)=>f===offset?i:-1).filter(i=>i>=0);
    const x1 = left + Math.min(...idxs)*stringGap, x2 = left + Math.max(...idxs)*stringGap;
    const y = top + ((offset-minFret)+0.5)*fretGap;
    s += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="var(--chord)" stroke-width="10" stroke-linecap="round" opacity="0.85"/>`;
  }
  frets.forEach((f,i)=>{
    const x = left + i*stringGap;
    if(f==='x'){
      s += `<text x="${x}" y="${top-14}" font-size="14" fill="var(--text-dim)" text-anchor="middle" font-family="Manrope">&#215;</text>`;
    } else if(f===0){
      s += `<circle cx="${x}" cy="${top-16}" r="5" fill="none" stroke="var(--text-dim)" stroke-width="1.5"/>`;
    } else {
      const rel = f - minFret;
      const y = top + (rel+0.5)*fretGap;
      s += `<circle cx="${x}" cy="${y}" r="9" fill="var(--chord)"/>`;
    }
  });
  s += `</svg>`;
  return s;
}
// (2026-07-13) uniform chord color for all active piano keys; prev: root vs active split
function buildKeyboardSVG(tones, rootIdx){
  const whiteOrder = [0,2,4,5,7,9,11];
  const blackAfter = {0:1,2:3,5:6,7:8,9:10};
  const W=280,H=140, wKeyW = W/7, wKeyH=H, bKeyW=wKeyW*0.6, bKeyH=H*0.6;
  let s = `<svg class="keyboard" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`;
  whiteOrder.forEach((note,i)=>{
    const x = i*wKeyW;
    const active = tones.includes(note);
    const fill = active ? 'var(--chord)' : '#f3f0ea';
    s += `<rect x="${x}" y="0" width="${wKeyW}" height="${wKeyH}" fill="${fill}" stroke="var(--line)" stroke-width="1"/>`;
  });
  whiteOrder.forEach((note,i)=>{
    if(blackAfter[note]!==undefined){
      const bNote = blackAfter[note];
      const x = (i+1)*wKeyW - bKeyW/2;
      const active = tones.includes(bNote);
      const fill = active ? 'var(--chord)' : '#1c1c1c';
      s += `<rect x="${x}" y="0" width="${bKeyW}" height="${bKeyH}" fill="${fill}" stroke="#000" stroke-width="1"/>`;
    }
  });
  s += `</svg>`;
  return s;
}

/* ============================================================
   CHORD-SHEET PARSING (chord line directly above lyric line)
   ============================================================ */
// (2026-07-13) require > at index 0 for chord lines & normalize db chords; prev: heuristic
function isRealChordToken(tok){
  const clean = tok.replace(/^[>(<]+|[.)>'+]+$/g, '');
  if(!clean) return false;
  if(clean !== '-' && clean.includes('-')){
    const parts = clean.split('-').filter(Boolean);
    return parts.length > 0 && parts.every(p => CHORD_RE.test(p));
  }
  return CHORD_RE.test(clean);
}
function tokenLooksLikeChord(tok){
  // (2026-07-13) recognize musical cues like (break)/(hold)/(x2) on chord lines; prev: chords/N.C. only
  if(/^\((?:break|hold|stop|pause|mute|ring|fade|soft|slow|build|intro|outro|x\d+|\d+x)\)$/i.test(tok.trim())) return true;
  if(/^[-|\/,.:]+$/.test(tok.trim())) return true;
  const clean = tok.replace(/^[>(<]+|[.)>'+]+$/g, '');
  return isRealChordToken(tok) || clean==='N.C.' || clean==='%' || clean==='-';
}
function normalizeBodyChordLines(body){
  if(!body) return body;
  return body.split(/\r?\n/).map(line=>{
    const trimmed = line.trim();
    if(!trimmed) return line;
    if(/^[=\-_]{3,}$/.test(trimmed)) return line;
    if(/^([\u27a4>]\s*)?(Priest|Presider|Celebrant)(\/Reader)?\b\s*:?\s*/i.test(trimmed)) return line;
    // (2026-07-13) require colon or symbol for All in body lines; prev: matched any all
    if(/^(?:[\u2669\u211fR]\s*)?(?:Response|People)\b\s*:?\s*|^(?:[\u2669\u211fR]\s*)?All\s*:\s*|^[\u2669\u211fR]\s*All\b\s*:?\s*/i.test(trimmed)) return line;
    if(trimmed.startsWith('<>')) return line;
    // (2026-07-13) support leading spaces before > chord prefix; prev: line.startsWith('>')
    const gtMatch = line.match(/^(\s*)>/);
    if(gtMatch){
      const afterGt = line.slice(gtMatch[0].length);
      const stripped = afterGt.trim();
      if(stripped.startsWith('<>') || isMelodyNoteLine(stripped)) return stripped;
      const strippedNoBrackets = afterGt.replace(/[<>]/g, '');
      if(isMelodyNoteLine(strippedNoBrackets)) return strippedNoBrackets;
      return '>' + gtMatch[1] + strippedNoBrackets;
    }
    if(trimmed.startsWith('<>') || isMelodyNoteLine(line)) return line.replace(/^>\s?/, '');
    if(line.includes('<') || line.includes('>')){
      return '>' + line.replace(/[<>]/g, '').replace(/\s+$/, '');
    }
    if(/^\[.+\]$/.test(trimmed) || /^\(.+\)$/.test(trimmed)) return line;
    if(/^(Intro|Verse|Chorus|Bridge|Outro|Pre-Chorus|Interlude|Ending|Refrain|I+|IV|V|VI+)[\s:0-9IVX.]*$/i.test(trimmed)) return line;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if(tokens.length===0) return line;
    const realCh = tokens.filter(isRealChordToken).length;
    const chordish = tokens.filter(tokenLooksLikeChord).length;
    if(realCh >= 1 && chordish / tokens.length >= 0.6) return '>' + line;
    return line;
  }).join('\n');
}
// (2026-07-13) harmonic key detection using diatonic degree weights; prev: none
const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_KEYS = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

function parseChordToken(token){
  const clean = token.replace(/^[>(<]+|[.)>'+]+$/g, '');
  const m = CHORD_RE.exec(clean);
  if(!m) return null;
  const root = m[1];
  const acc = m[2] || '';
  const quality = m[3] || '';
  const isMinor = quality === 'm' || quality === 'min' || quality === 'min7' || quality === 'm7' || quality === 'm6';
  // (2026-07-13) include slash bassRoot/bassAcc in parseChordToken; prev: omitted bass note
  return { rootIndex: noteIndex(root, acc), isMinor, root, acc, quality, bassRoot: m[5] || null, bassAcc: m[6] || '' };
}

function extractChordsFromBody(body){
  if(!body) return [];
  const normalized = normalizeBodyChordLines(body);
  const chords = [];
  const lines = normalized.split(/\r?\n/);
  for(const line of lines){
    // (2026-07-13) allow leading spaces before > in chord extraction; prev: line.startsWith('>')
    const trimmed = line.trim();
    if(!trimmed || !trimmed.startsWith('>')) continue;
    const cleanLine = trimmed.slice(1).trim();
    if(!cleanLine || cleanLine.startsWith('<>')) continue;
    const tokens = cleanLine.split(/\s+/);
    for(const tok of tokens){
      if(tok.includes('-') && tok !== '-'){
        tok.split('-').forEach(p => {
          const c = parseChordToken(p);
          if(c) chords.push(c);
        });
      } else {
        const c = parseChordToken(tok);
        if(c) chords.push(c);
      }
    }
  }
  return chords;
}

function detectKeyFromBody(body){
  const chords = extractChordsFromBody(body);
  if(!chords || chords.length === 0) return '';
  const firstChord = chords[0];
  const lastChord = chords[chords.length - 1];
  let bestKey = '';
  let maxScore = -999;
  for(let root = 0; root < 12; root++){
    let score = 0;
    const I = root, ii = (root + 2) % 12, iii = (root + 4) % 12, IV = (root + 5) % 12, V = (root + 7) % 12, vi = (root + 9) % 12;
    chords.forEach(c => {
      if(c.rootIndex === I && !c.isMinor) score += 10;
      else if(c.rootIndex === V) score += 7;
      else if(c.rootIndex === IV && !c.isMinor) score += 6;
      else if(c.rootIndex === vi && c.isMinor) score += 4;
      else if(c.rootIndex === ii && c.isMinor) score += 3;
      else if(c.rootIndex === iii && c.isMinor) score += 2;
      else if(c.rootIndex === I && c.isMinor) score -= 4;
      else score -= 1;
    });
    if(firstChord.rootIndex === I && !firstChord.isMinor) score += 12;
    if(lastChord.rootIndex === I && !lastChord.isMinor) score += 14;
    if(score > maxScore){ maxScore = score; bestKey = MAJOR_KEYS[root]; }
  }
  for(let root = 0; root < 12; root++){
    let score = 0;
    const i = root, iv = (root + 5) % 12, V = (root + 7) % 12, III = (root + 3) % 12, VI = (root + 8) % 12, VII = (root + 10) % 12;
    chords.forEach(c => {
      if(c.rootIndex === i && c.isMinor) score += 10;
      else if(c.rootIndex === V) score += 6;
      else if(c.rootIndex === iv && c.isMinor) score += 5;
      else if(c.rootIndex === III && !c.isMinor) score += 4;
      else if(c.rootIndex === VI && !c.isMinor) score += 3;
      else if(c.rootIndex === VII && !c.isMinor) score += 2;
      else if(c.rootIndex === i && !c.isMinor) score -= 4;
      else score -= 1;
    });
    if(firstChord.rootIndex === i && firstChord.isMinor) score += 12;
    if(lastChord.rootIndex === i && lastChord.isMinor) score += 14;
    if(score > maxScore){ maxScore = score; bestKey = MINOR_KEYS[root]; }
  }
  return bestKey;
}

function getEffectiveSongKey(song){
  if(!song) return '';
  if(song.key && song.key.trim() && song.key.trim() !== '—') return song.key.trim();
  return detectKeyFromBody(song.body) || '';
}
// (2026-07-13) verified liturgical hymn composer catalog; prev: unverified assignments
const KNOWN_HYMN_COMPOSERS = [
  // Sr. Narcisa Fernandez, FMA
  { pattern: /daygon\s+ta\s+ang\s+ginoo/i, composer: 'Sr. Narcisa Fernandez, FMA' },
  { pattern: /narcisa/i, composer: 'Narcisa Fernandez' },
  { pattern: /himaya\s+sa\s+diyos\s+didto\s+sa\s+langit/i, composer: 'Narcisa Fernandez' },
  { pattern: /santos\s+3x/i, composer: 'Narcisa Fernandez' },
  { pattern: /manluluwas/i, composer: 'Narcisa Fernandez' },
  { pattern: /a\s+song\s+to\s+mary/i, composer: 'Narcisa Fernandez' },
  { pattern: /kordero\s*\(?waltz\)?/i, composer: 'Narcisa Fernandez' },

  // Msgr. Rudy Villanueva
  { pattern: /diha\s+sa\s+halaran/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /diosnong\s+magtutudlo/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /duol\s+kamo\s+n(?:a|ga)\s+malipayon/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /ginoong\s+dios\s*(?:\(gugma|\b)/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /mugna\s+sa\s+diyos/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /dawata,?\s+o\s+ginoo/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /isugid\s+ko/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /kyrie\s+4th\s+mass/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /gloria\s+3rd\s+mass/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /sanctus\s+8th\s+mass/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /sanctus\s*\(?2nd\s+mass\)?/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /kini\s+mao\s+akong\s+lawas/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /kanimo\s+o\s+diyos/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /mag-ambahan\s+kita/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /7th\s+mass\s+requiem/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /pahulay\s*(?:\(7th|\b)/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /nakaila\s+ikaw/i, composer: 'Fr. Rudy Villanueva' },
  { pattern: /ginoong\s+hesus/i, composer: 'Fr. Rudy Villanueva' },

  // Fr. Manoling Francisco, SJ / Bukas Palad
  { pattern: /bayan\s+umawit/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /wikain\s+mo/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /one\s+more\s+gift/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /i\s+will\s+sing\s+forever/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /aleluya\s+gawin\s+mong\s+daan/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /take\s+and\s+receive/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /kordero\s*\(?papal\s+visit\)?/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /amare\s+et\s+servire/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /in\s+him\s+alone/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /paggugunita/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /holy\s*\(?sanctus\)?/i, composer: 'Bukas Palad' },
  { pattern: /as\s+we\s+prepare/i, composer: 'Bukas Palad' },
  { pattern: /kyrie\s*\(?contrite\b/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /christify/i, composer: 'Fr. Manoling Francisco, SJ' },
  { pattern: /\bamen\b/i, composer: 'Fr. Manoling Francisco, SJ' },

  // Dan Schutte
  { pattern: /gather\s+the\s+people/i, composer: 'Dan Schutte' },
  { pattern: /sing\s+a\s+new\s+song/i, composer: 'Dan Schutte' },
  { pattern: /glory\s+to\s+god/i, composer: 'Dan Schutte' },
  { pattern: /city\s+of\s+god/i, composer: 'Dan Schutte' },
  { pattern: /here\s+i\s+am,?\s+lord/i, composer: 'Dan Schutte' },
  { pattern: /when\s+we\s+eat\s+this\s+bread/i, composer: 'Dan Schutte' },
  { pattern: /lamb\s+of\s+god\s*[\(\[]?(?:soft|fast)[\)\]]?/i, composer: 'Dan Schutte' },
  { pattern: /happy\s+is\s+the\s+man/i, composer: 'Dan Schutte' },
  { pattern: /medley/i, composer: 'Dan Schutte' },

  // Fr. Lyndon Ruiz
  { pattern: /fr\.?\s*lyndon/i, composer: 'Fr. Lyndon Ruiz' },
  { pattern: /diha\s+lamang\s+kanimo/i, composer: 'Fr. Lyndon Ruiz' },
  { pattern: /awit\s+pasalamat/i, composer: 'Fr. Lyndon Ruiz' },
  { pattern: /king\s+halad\s+ko/i, composer: 'Fr. Lyndon Ruiz' },
  { pattern: /ang\s+tanan/i, composer: 'Fr. Lyndon Ruiz' },
  { pattern: /\bikaw\b(?:\s*\(fr\b|\b)/i, composer: 'Fr. Lyndon Ruiz' },

  // Specific searched and verified composers
  { pattern: /way\s+sama/i, composer: 'Fr. Jed Bellones' },
  { pattern: /i\s+go\s+my\s+merry\s+way/i, composer: 'Soeur Sourire' },
  { pattern: /dios\s+namo\s*(?:\(pasayloon|\b)/i, composer: 'G. B. Pergolesi' },
  { pattern: /si\s+kristo\s+namatay/i, composer: 'Fr. Eduardo Hontiveros, SJ' },
  { pattern: /christ\s+in\s+us/i, composer: 'Jay-arr F. Librando' },
  { pattern: /sto\s+niño\s+gugma\s+ko|sto\s+nino\s+gugma\s+ko/i, composer: 'Manuel Q. Lapingcao' },
  { pattern: /pit\s+senyor\s+matag\s+adlaw/i, composer: 'Fr. Alberto Cabag Jr.' },
  { pattern: /kini\s+ang\s+adlaw/i, composer: 'Fr. Arnel Aquino, SJ' },
  { pattern: /how\s+lovely\s+is\s+your\s+dwelling/i, composer: 'Fr. Arnel Aquino, SJ' },
  { pattern: /we\s+are\s+one/i, composer: 'Andrei Dionisio' },
  { pattern: /covenant\s+journey/i, composer: 'Traditional' },
  { pattern: /blessed\s+be\s+god/i, composer: 'Fr. Aniceto Nazareth' },
  { pattern: /great\s+is\s+our\s+god/i, composer: 'Noel Miranda' },
  { pattern: /seek\s+ye\s+first/i, composer: 'Karen Lafferty' },
  { pattern: /anima\s+christi/i, composer: 'Jandi Arboleda & Manoling Francisco, SJ' },
  { pattern: /hosea/i, composer: 'Gregory Norbet' },
  { pattern: /sing\s+alleluya/i, composer: 'Linda Stassen-Benjamin' },
  { pattern: /thy\s+word/i, composer: 'Amy Grant & Michael W. Smith' },
  { pattern: /i\s+offer\s+my\s+life/i, composer: 'Don Moen' },
  { pattern: /we\s+remember/i, composer: 'Marty Haugen' },
  { pattern: /our\s+father/i, composer: 'Bukas Palad' },
  { pattern: /il\s+signore/i, composer: 'Ryan Cayabyab' },
  { pattern: /fragile\s+vessel/i, composer: 'Francis Cruz' },
  { pattern: /gift\s+of\s+finest\s+wheat/i, composer: 'Robert E. Kreutz' },
  { pattern: /one\s+bread\s+one\s+body/i, composer: 'John Foley, SJ' },
  { pattern: /power\s+of\s+your\s+love/i, composer: 'Geoff Bullock' },
  { pattern: /you\s+are\s+mine/i, composer: 'David Haas' },
  { pattern: /all\s+that\s+i\s+am/i, composer: 'David Haas' },
  { pattern: /celebrate\s+jesus/i, composer: 'Gary Oliver' },
  { pattern: /give\s+thanks/i, composer: 'Henry Smith' },
  { pattern: /o\s+come,?\s+divine\s+messiah/i, composer: 'Abbé Simon-Joseph Pellegrin' },
  { pattern: /gozos\s+san\s+vicente/i, composer: 'Traditional Novena' },
  { pattern: /salve\s+regina/i, composer: 'Gregorian Chant' },
  { pattern: /ave\s+maria/i, composer: 'Traditional' },
  { pattern: /3\s+oclock\s+prayer/i, composer: 'Divine Mercy' },

  // Liturgical dialogue & readings
  { pattern: /sa\s+ngalan\s+sa\s+amahan/i, composer: 'Misal Romano' },
  { pattern: /mga\s+igsoon.*santos\s+na\s+misa/i, composer: 'Misal Romano' },
  { pattern: /magampo\s+kita/i, composer: 'Misal Romano' },
  { pattern: /1st\s+reading/i, composer: 'Lectionary' },
  { pattern: /salmo\s+bogo/i, composer: 'Liturgical' },
  { pattern: /ang\s+ginoo\s+ma?anaa/i, composer: 'Misal Romano' },
  { pattern: /homily/i, composer: 'Liturgy of the Word' },
  { pattern: /katilingban|prayers\s+of\s+the\s+faithful/i, composer: 'Misal Romano' },
  { pattern: /nicene\s+creed/i, composer: 'Liturgical' },
  { pattern: /dawaton\s+unta/i, composer: 'Misal Romano' },
  { pattern: /preface/i, composer: 'Misal Romano' },
  { pattern: /kini\s+ang\s+misteryo/i, composer: 'Misal Romano' },
  { pattern: /pinaagi\s+kaniya/i, composer: 'Misal Romano' },
  { pattern: /ipakita\s+ta\s+ang\s+ang\s+pag-inigsuonay/i, composer: 'Misal Romano' },
  { pattern: /agnus\s+dei/i, composer: 'Gregorian Chant' },
  { pattern: /ginoo\s+dili\s+ako\s+angay/i, composer: 'Misal Romano' },
  { pattern: /ebanghelyo/i, composer: 'Misal Romano' },
  { pattern: /pag-andam\s+sa\s+mga\s+halad/i, composer: 'Misal Romano' }
];

function isSectionDivider(title){
  if(!title) return false;
  return /(?:[🟧🟥]{2,}|[-=_\s]{5,}|ENTRANCE\s*-|KYRIE\s*-|GLORIA\s*-|SALMO\s*-|ALLELUIA\s*-|OFFERTORY\s*-|SANCTUS\s*-|MEM\.\s*ACCL|OUR\s+FATHER\s*-|LAMB\s+OF\s+GOD\s*-|COMMUNION\s*-|RECESSIONAL\s*-|SINULOG\s*-)/iu.test(title);
}

function inferSongArtist(title, body){
  if(isSectionDivider(title)) return '';
  // (2026-07-13) auto-detect "th mass" titles as Fr. Rudy Villanueva; prev: listed titles only
  if(/\b(?:\d+\s*th|th)\s+mass\b/i.test(title || '')) return 'Fr. Rudy Villanueva';
  const titleParenMatch = /\(([^)]+)\)/g;
  let match;
  while((match = titleParenMatch.exec(title)) !== null){
    const inside = match[1].trim();
    if(/^fr\.?\s*lyndon/i.test(inside)) return 'Fr. Lyndon Ruiz';
    if(/^francis\s+cruz/i.test(inside)) return 'Francis Cruz';
    if(/^david\s+haas/i.test(inside)) return 'David Haas';
    if(/^bukas\s+palad/i.test(inside)) return 'Bukas Palad';
    if(/^ryan\s+cayabyab/i.test(inside)) return 'Ryan Cayabyab';
    if(/^narcisa\b/i.test(inside)) return 'Narcisa Fernandez';
  }
  if(body){
    const lines = body.split(/\r?\n/).slice(0, 10);
    for(const line of lines){
      const clean = line.replace(/^[>♩➤\s]+/, '').trim();
      if(!clean) continue;
      if(/Rudy\s+Villanueva/i.test(clean)) return 'Fr. Rudy Villanueva';
      if(/Dan\s+Schutte/i.test(clean)) return 'Dan Schutte';
      if(/Manoling\s*Francisco/i.test(clean)) return 'Fr. Manoling Francisco, SJ';
      if(/Narcisa\s+Fernandez/i.test(clean)) return 'Narcisa Fernandez';
      if(/David\s+Haas/i.test(clean)) return 'David Haas';
      if(/Ryan\s+Cayabyab/i.test(clean)) return 'Ryan Cayabyab';
      if(/Carol\s+Banawa/i.test(clean)) return 'Carol Banawa';
      if(/Fr\.?\s*Lyndon(?:\s+Ruiz)?/i.test(clean)) return 'Fr. Lyndon Ruiz';
      if(/Francis\s+Cruz/i.test(clean)) return 'Francis Cruz';
      const mBy = /^(?:by|composer|music|words|lyrics)\s*[:\-]\s*([^\n;]+)/i.exec(clean);
      if(mBy && mBy[1].trim().length > 2) return mBy[1].trim();
    }
  }
  for(const item of KNOWN_HYMN_COMPOSERS){
    if(item.pattern.test(title)) return item.composer;
  }
  return '';
}

function getEffectiveSongArtist(song){
  if(!song) return '';
  if(song.artist && song.artist.trim() && song.artist.trim().toLowerCase() !== 'unknown'){
    return song.artist.trim();
  }
  return inferSongArtist(song.title, song.body) || '';
}


// (2026-07-13) melody staff only for explicit <> prefix or intro; prev: auto-detected chords as melody
function isMelodyNoteLine(line){
  if(!line) return false;
  const cleaned = line.replace(/^>\s*/, '').trim();
  return cleaned.startsWith('<>');
}

// (2026-07-13) support parenthesized chords & space pauses; prev: single notes
// (2026-07-13) transpose melody staff notes, chords & playback with song transpose; prev: fixed base pitch
function renderMelodyStaffLine(line, transposeOffset = 0, preferFlat = false){
  const rawLine = line.replace(/^[>\s]*<>\s*/, '').replace(/^>\s*/, '');
  if(/^(?:first\s+intro|intro\s*:)/i.test(rawLine.trim())) return '';
  const prefixMatch = /^(\s*(?:first\s+notes\s*[-:]?|notes?\s*[-:]?|going\s+up\s*[-:]?)\s*)/i.exec(rawLine);
  const startIdx = prefixMatch ? prefixMatch[1].length : 0;
  const stepMap = {
    'c': -2, 'd': -1, 'e': 0, 'f': 1, 'g': 2, 'a': 3, 'b': 4,
    'C': 5, 'D': 6, 'E': 7, 'F': 8, 'G': 9, 'A': 10, 'B': 11
  };
  const semiMap = {
    'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11,
    'C': 12, 'D': 14, 'E': 16, 'F': 17, 'G': 19, 'A': 21, 'B': 23
  };
  // (2026-07-13) support Chord=(multiple notes) & Chord=note; prev: single note
  const re = /(?:([A-Za-z0-9#b\/\+\-]+)=)?(?:\(([^)]+)\)|(\S+))/g;
  re.lastIndex = startIdx;
  let m;
  const tokens = [];
  while((m = re.exec(rawLine))){
    let chord = m[1];
    let isChord = m[2] !== undefined;
    let inner = m[2];
    let single = m[3];
    if(isChord && !chord && inner){
      const innerMatch = /^([A-Za-z0-9#b\/\+\-]+)=(.+)$/.exec(inner.trim());
      if(innerMatch){
        chord = innerMatch[1];
        inner = innerMatch[2];
      }
    }
    let formattedChord = chord ? (chord.charAt(0).toUpperCase() + chord.slice(1)) : '';
    if(formattedChord && transposeOffset){
      formattedChord = transposeToken(formattedChord, transposeOffset, preferFlat);
    }
    tokens.push({
      raw: m[0],
      chord: formattedChord,
      inner: inner !== undefined ? inner : (single !== undefined ? single : ''),
      isChord,
      col: m.index,
      len: m[0].length
    });
  }
  const maxCol = Math.max(rawLine.trimEnd().length - 1, 10);
  let itemsHtml = '';
  tokens.forEach((item)=>{
    const { raw, chord, inner, isChord, col, len } = item;
    const ratio = Math.max(0, Math.min(1, col / maxCol));
    // (2026-07-13) add spacing on right of G-clef for notes; prev: 38px left start
    const leftCalc = `calc(56px + (100% - 84px) * ${ratio.toFixed(4)})`;
    // (2026-07-13) omit bar line text label below staff; prev: showed | label
    if(raw === '|' || raw === '/' || raw === '\\' || inner === '|' || inner === '/' || inner === '\\'){
      itemsHtml += `
        <span class="staff-note-group" style="left:${leftCalc};pointer-events:none;">
          <span class="staff-barline"></span>
        </span>`;
      return;
    }
    const chordLabel = chord || '';
    const subToks = isChord ? inner.split(/[\s,]+/).map(s=>s.trim()).filter(Boolean) : [inner];
    const parsedNotes = [];
    // (2026-07-13) omit +/- octave signs from staff note labels; prev: showed +/-
    subToks.forEach(st=>{
      const cleanTok = st.replace(/^[>]/, '');
      const nm = /^([-+])?([a-gA-G])(#|b)?\.?$/.exec(cleanTok);
      if(!nm) return;
      const octSign = nm[1] || '';
      const letter = nm[2];
      const acc = nm[3] || '';
      const stepOffset = octSign === '-' ? -7 : (octSign === '+' ? 7 : 0);
      const semiOffset = octSign === '-' ? -12 : (octSign === '+' ? 12 : 0);
      let step = (stepMap[letter] !== undefined ? stepMap[letter] : 0) + stepOffset;
      let semi = (semiMap[letter] !== undefined ? semiMap[letter] : 0) + semiOffset;
      if(acc === '#') semi += 1;
      if(acc === 'b') semi -= 1;
      let outLetter = letter;
      let outAcc = acc;
      if(transposeOffset){
        semi += transposeOffset;
        const pc = ((semi % 12) + 12) % 12;
        const octNum = Math.floor(semi / 12); // 0 = C4-B4, 1 = C5-B5, -1 = C3-B3
        const sharpSpelling = [['c',''],['c','#'],['d',''],['d','#'],['e',''],['f',''],['f','#'],['g',''],['g','#'],['a',''],['a','#'],['b','']];
        const flatSpelling  = [['c',''],['d','b'],['d',''],['e','b'],['e',''],['f',''],['g','b'],['g',''],['a','b'],['a',''],['b','b'],['b','']];
        const sp = (preferFlat ? flatSpelling : sharpSpelling)[pc];
        const diatonicStep = { c: -2, d: -1, e: 0, f: 1, g: 2, a: 3, b: 4 }[sp[0]];
        step = diatonicStep + octNum * 7;
        outLetter = octNum >= 1 ? sp[0].toUpperCase() : sp[0];
        outAcc = sp[1];
      }
      const displayTok = outLetter + outAcc;
      // (2026-07-13) center notehead on staff & ledger lines; prev: offset
      const yPx = (40 - step * 4.5) - 3.75;
      const accSym = outAcc === '#' ? '&#9839;' : (outAcc === 'b' ? '&#9837;' : '');
      parsedNotes.push({ tok: displayTok, rawTok: cleanTok, step, semi, yPx, accSym });
    });
    if(!parsedNotes.length) return;

    parsedNotes.sort((a,b)=>a.step - b.step);
    const avgStep = parsedNotes.reduce((sum, n)=>sum + n.step, 0) / parsedNotes.length;
    const stemDown = avgStep >= 4;

    const ledgerTops = new Set();
    parsedNotes.forEach(n=>{
      if(n.step <= -2) ledgerTops.add(49);
      if(n.step <= -4) ledgerTops.add(58);
      if(n.step >= 10) ledgerTops.add(-5);
      if(n.step >= 12) ledgerTops.add(-14);
    });
    let ledgerHtml = '';
    ledgerTops.forEach(top=>{
      ledgerHtml += `<span class="staff-ledger" style="top:${top}px;"></span>`;
    });

    let noteheadsHtml = '';
    let stemHtml = '';
    if(parsedNotes.length === 1){
      const n = parsedNotes[0];
      noteheadsHtml = `
        <span class="staff-notehead ${stemDown?'stem-down':'stem-up'}" style="top:${n.yPx.toFixed(1)}px;">
          ${n.accSym ? `<span class="staff-acc">${n.accSym}</span>` : ''}
          <span class="staff-stem ${stemDown?'stem-down':'stem-up'}"></span>
        </span>`;
    } else {
      const minY = parsedNotes[parsedNotes.length - 1].yPx;
      const maxY = parsedNotes[0].yPx;
      const stemHeight = Math.max(26, (maxY - minY) + 22);
      parsedNotes.forEach(n=>{
        noteheadsHtml += `
          <span class="staff-notehead chord-head" style="top:${n.yPx.toFixed(1)}px;">
            ${n.accSym ? `<span class="staff-acc">${n.accSym}</span>` : ''}
          </span>`;
      });
      if(stemDown){
        stemHtml = `<span class="staff-stem chord-stem stem-down" style="top:${(minY + 3).toFixed(1)}px;height:${stemHeight.toFixed(1)}px;"></span>`;
      } else {
        stemHtml = `<span class="staff-stem chord-stem stem-up" style="top:${(minY - 20).toFixed(1)}px;height:${stemHeight.toFixed(1)}px;"></span>`;
      }
    }

    const label = parsedNotes.map(n=>n.tok).join(' ');
    const semisStr = parsedNotes.map(n=>n.semi).join(',');
    itemsHtml += `
      <span class="staff-note-group ${parsedNotes.length > 1 ? 'is-chord' : ''}" data-staff-note="${semisStr}" data-col="${col}" data-len="${len}" style="left:${leftCalc};" title="Tap to play ${escapeHtml(label)}">
        ${chordLabel ? `<span class="staff-note-chord">${escapeHtml(chordLabel)}</span>` : ''}
        ${ledgerHtml}
        ${noteheadsHtml}
        ${stemHtml}
        <span class="staff-note-label">${escapeHtml(label)}</span>
      </span>`;
  });

  if(!itemsHtml.trim()) return '';

  return `
    <div class="melody-staff-section">
      <div class="melody-staff-wrap">
        <div class="melody-staff-lines">
          <span class="staff-line" style="top:4px;"></span>
          <span class="staff-line" style="top:13px;"></span>
          <span class="staff-line" style="top:22px;"></span>
          <span class="staff-line" style="top:31px;"></span>
          <span class="staff-line" style="top:40px;"></span>
        </div>
        <span class="staff-g-clef" aria-hidden="true">&#119070;</span>
        ${itemsHtml}
      </div>
    </div>`;
}

function classifyLine(line){
  const trimmed = line.trim();
  if(trimmed==='') return 'blank';
  // (2026-07-13) handle leading spaces before > melody check; prev: ^>
  if(trimmed.startsWith('<>') || line.replace(/^\s*>\s*/, '').trim().startsWith('<>')) return 'melody';
  if(/^[=\-_]{4,}$/.test(trimmed)) return 'divider';
  if(/^([\u27a4>]\s*)?(Priest|Presider|Celebrant)(\/Reader)?\b\s*:?\s*/i.test(trimmed)) return 'priest';
  // (2026-07-13) require colon or symbol for All in classifyLine; prev: any all word
  if(/^(?:[\u2669\u211fR]\s*)?(?:Response|People)\b\s*:?\s*|^(?:[\u2669\u211fR]\s*)?All\s*:\s*|^[\u2669\u211fR]\s*All\b\s*:?\s*/i.test(trimmed)) return 'response';
  if(isMelodyNoteLine(line)) return 'melody';
  // (2026-07-13) detect > chord lines with leading spaces; prev: line.startsWith('>')
  if(trimmed.startsWith('>')) return 'chord';
  // (2026-07-13) classify Men/Women/All headers as section; prev: brackets only
  if(detectVoiceBlockHeader(trimmed)) return 'section';
  if(/^\[.+\]$/.test(trimmed) || /^\(.+\)$/.test(trimmed)) return 'section';
  // (2026-07-13) detect Koro/Kuro, Roman numerals I-X & verse markers; prev: English only
  if(/^(Intro|Introduction|Verse|Chorus|Cho|Koro|Kuro|Coro|Refrain|Ref|Bridge|Outro|Pre-?Chorus|Post-?Chorus|Interlude|Instrumental|Ending|Coda|Tag|Finale|Stanza|Estropa|Berso|Tugon|Tubag|Antiphon|Antipona|Repeat\s+(?:Chorus|Koro|Kuro|Refrain))[\s.:\-0-9IVX]*$/i.test(trimmed)) return 'section';
  if(/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)[.:\)]?$/.test(trimmed)) return 'section';
  if(/^(?:\d{1,2}[.:\)]|[VCB]\d{1,2}[.:\)]?)$/i.test(trimmed)) return 'section';
  // (2026-07-13) treat bracket chord lines as chord type; prev: 'bracket'
  if(/^<.+>$/.test(trimmed) || /^[.<].*<[^>]+>[>.]*$/.test(trimmed) || /^<.*[A-G][b#]?m?.*>$/i.test(trimmed)) return 'chord';
  return 'lyric';
}
// (2026-07-13) null-safe escapeHtml string conversion; prev: s.replace()
function escapeHtml(s){
  if(s === null || s === undefined) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
// (2026-07-13) extract dialogue role & text for priest & response; prev: inline formatting
function extractPriestData(line){
  const m = /^([\u27a4>]\s*)?((?:Priest|Presider|Celebrant)(?:\/Reader)?)\s*:?\s*(.*)$/i.exec(line.trim());
  const role = (m && m[2]) ? m[2] : 'Priest';
  const text = m ? (m[3] || '') : line;
  return { role, text };
}

function extractResponseData(line){
  const trimmed = line.trim();
  let role = 'Response', text = trimmed;
  const m = /^(?:([\u2669\u211fR]\s*)?(Response|People)\s*:?\s*(.*)|(?:[\u2669\u211fR]\s*)?(All)\s*:\s*(.*)|([\u2669\u211fR])\s*(All)\s*:?\s*(.*))$/i.exec(trimmed);
  if(m){
    role = m[2] || m[4] || m[7] || 'Response';
    text = m[3] !== undefined ? m[3] : (m[5] !== undefined ? m[5] : (m[8] !== undefined ? m[8] : ''));
  }
  return { role, text };
}

function renderPriestLine(line){
  const p = extractPriestData(line);
  return `<div class="cue-line cue-priest"><span class="dialogue-badge priest-badge">${iconPriestCross()} ${escapeHtml(p.role)}</span><span class="cue-text">${escapeHtml(p.text)}</span></div>`;
}

function renderResponseLine(line){
  const r = extractResponseData(line);
  return `<div class="cue-line cue-response"><span class="dialogue-badge response-badge">${iconPeopleGroup()} ${escapeHtml(r.role)}</span><span class="cue-text">${escapeHtml(r.text)}</span></div>`;
}

// (2026-07-13) song flag palette & display helpers; prev: emoji title typing
const SONG_FLAGS = [
  { key: 'red', name: 'Red', color: '#ef4444' },
  { key: 'orange', name: 'Orange', color: '#f97316' },
  { key: 'yellow', name: 'Yellow', color: '#eab308' },
  { key: 'green', name: 'Green', color: '#10b981' },
  { key: 'blue', name: 'Blue', color: '#3b82f6' },
  { key: 'purple', name: 'Purple', color: '#a855f7' },
  { key: 'pink', name: 'Pink', color: '#ec4899' },
  { key: 'white', name: 'White', color: '#f3f4f6' }
];

// (2026-07-13) return null on explicit none flag; prev: fell through to regex
function getSongFlag(song){
  if(!song) return null;
  if(song.flag === 'none') return null;
  if(song.flag){
    const f = SONG_FLAGS.find(x => x.key === song.flag);
    if(f) return f;
  }
  const t = song.title || '';
  if(/[\u{1F7E5}\u{1F534}🟥🔴]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='red');
  if(/[\u{1F7E7}\u{1F7E4}🟧🟠]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='orange');
  if(/[\u{1F7E8}\u{1F7E1}🟨🟡]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='yellow');
  if(/[\u{1F7E9}\u{1F7E2}🟩🟢]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='green');
  if(/[\u{1F7E6}\u{1F535}🟦🔵]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='blue');
  if(/[\u{1F7EA}\u{1F7E3}🟪🟣]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='purple');
  if(/[\u{1FA77}🩷]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='pink');
  if(/[\u{2B1C}\u{26AA}\u{25FB}\u{25FD}⬜⚪]/u.test(t)) return SONG_FLAGS.find(x=>x.key==='white');
  return null;
}

// (2026-07-13) rank flag colors for list sorting; prev: unranked
function getSongFlagRank(song){
  const f = getSongFlag(song);
  if(!f) return 999;
  const idx = SONG_FLAGS.findIndex(x => x.key === f.key);
  return idx >= 0 ? idx : 99;
}

// (2026-07-13) strip standalone digits & emojis from titles; prev: required separator
function cleanSongTitleForDisplay(title){
  if(!title) return '';
  let prev = '';
  let cur = String(title);
  while(cur !== prev){
    prev = cur;
    cur = cur
      .replace(/[\u{1F7E5}-\u{1F7EB}\u{1F534}\u{1F535}\u{2B1C}\u{26AA}\u{25FB}\u{25FD}\u{1FA77}🟥🟧🟨🟩🟦🟪🟫⬛⬜🔴🟠🟡🟢🔵🟣⚪🩷]/gu, '')
      .replace(/^\s*\d+\s*(?:\||(?<![a-z])[Il](?![a-z])|[-:.\\/])\s*[-:]?\s*/i, '')
      .replace(/^\s*\d+\s+(?=[A-Za-z"'\(])/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return cur;
}

// (2026-07-13) strip bracket wrappers in chord lines; prev: > prefix only
// (2026-07-13) split chord-line vs lyric-line cue regexes; prev: chipped bare lyrics like end/fill
const ARR_CUE_CORE = '(?:Main\\s*[A-D]|Rise\\s*Up|Rise\\s*Down|Build\\s*Up|Slow\\s*Down|Fill(?:\\s*\\d+)?|End(?:ing)?|Rit\\.?)';
const ARR_CUE_LYRIC_RE = new RegExp('\\(\\s*(' + ARR_CUE_CORE + ')\\s*\\)|\\[\\s*(' + ARR_CUE_CORE + ')\\s*\\]', 'gi');
const ARR_CUE_RE = new RegExp('\\(\\s*(' + ARR_CUE_CORE + ')\\s*\\)|\\[\\s*(' + ARR_CUE_CORE + ')\\s*\\]|\\b(' + ARR_CUE_CORE + ')\\b', 'gi');
function getArrCueClass(label){
  const l = String(label || '').toLowerCase();
  if(/rise\s*up|build\s*up|fill/.test(l)) return 'cue-rise';
  if(/rise\s*down|slow\s*down|rit/.test(l)) return 'cue-down';
  if(/^end/.test(l)) return 'cue-end';
  return 'cue-main';
}
// (2026-07-13) Men/Boys & Women/Girls voice part detection helpers; prev: none
function detectVoiceBlockHeader(line){
  const t = String(line || '').trim();
  if(/^[\[\(]?\s*(?:Men|Boys|Male|Tenor|Bass)\s*[\]\)]?\s*:?\s*$/i.test(t)) return 'men';
  if(/^[\[\(]?\s*(?:Women|Girls|Female|Soprano|Alto)\s*[\]\)]?\s*:?\s*$/i.test(t)) return 'women';
  if(/^[\[\(]?\s*(?:All|Everyone|Choir|Tutti|Both)\s*[\]\)]?\s*:?\s*$/i.test(t)) return 'all';
  return null;
}
function extractVoiceLinePrefix(line){
  const s = String(line || '');
  let m = /^(\s*)(?:M|B|Men|Boys|Male)\s*:\s*(.+)$/i.exec(s);
  if(m) return { voice: 'men', text: m[1] + m[2] };
  m = /^(\s*)(?:W|G|F|Women|Girls|Female)\s*:\s*(.+)$/i.exec(s);
  if(m) return { voice: 'women', text: m[1] + m[2] };
  m = /^(\s*)(?:A|All|Both)\s*:\s*(.+)$/i.exec(s);
  if(m) return { voice: 'all', text: m[1] + m[2] };
  // (2026-07-13) also recognize zero-width Men/Women markers; prev: M:/W: only
  if(/^\s*\u200B/.test(s)) return { voice: 'men', text: s.replace(/^(\s*)\u200B/, '$1') };
  if(/^\s*\u200C/.test(s)) return { voice: 'women', text: s.replace(/^(\s*)\u200C/, '$1') };
  return null;
}
// (2026-07-13) encode/decode start & mid-line M:/W:/F:/A: markers + inline span renderer; prev: line-start only
const ZW_MEN = '\u200B';
const ZW_WOMEN = '\u200C';
const ZW_ALL = '\u200D';
// (2026-07-13) match M:/W:/F:/A: before space or any char like ...; prev: space or quote/bracket only
const INLINE_VOICE_TAG_RE = /(^|\s)(?:(M|B|Men|Boys|Male)|(W|F|G|Women|Girls|Female)|(A|All|Both)):(?:\s+|(?=\S))/gi;
function encodeEditorVoiceMarkers(text){
  if(!text) return '';
  return String(text).split('\n').map(ln => {
    if(/^\s*>/.test(ln)) return ln;
    return ln.replace(INLINE_VOICE_TAG_RE, (full, sp, isM, isW, isA) => {
      if(isM) return sp + ZW_MEN;
      if(isW) return sp + ZW_WOMEN;
      return sp + ZW_ALL;
    });
  }).join('\n');
}
function decodeEditorVoiceMarkers(text){
  if(!text) return '';
  return String(text)
    .replace(/\u200B/g, 'M: ')
    .replace(/\u200C/g, 'W: ')
    .replace(/\u200D/g, 'A: ');
}
function renderInlineVoiceHtml(line, baseVoice, formatChunk, isEditor){
  const raw = String(line || '');
  const encoded = isEditor ? raw : encodeEditorVoiceMarkers(raw);
  const re = /[\u200B\u200C\u200D]/g;
  let curVoice = baseVoice || null;
  let last = 0, out = '', m;
  const wrap = (chunk, v)=>{
    if(!chunk) return '';
    const inner = formatChunk ? formatChunk(chunk) : escapeHtml(chunk);
    if(v === 'men') return `<span class="${isEditor ? 'ced-voice-men' : 'voice-men'}">${inner}</span>`;
    if(v === 'women') return `<span class="${isEditor ? 'ced-voice-women' : 'voice-women'}">${inner}</span>`;
    return inner;
  };
  while((m = re.exec(encoded))){
    if(m.index > last) out += wrap(encoded.slice(last, m.index), curVoice);
    if(isEditor) out += m[0];
    curVoice = m[0] === ZW_MEN ? 'men' : (m[0] === ZW_WOMEN ? 'women' : null);
    last = m.index + 1;
  }
  if(last < encoded.length) out += wrap(encoded.slice(last), curVoice);
  return out;
}
function renderArrCueChip(label){
  const clean = String(label || '').replace(/\s+/g, ' ').trim();
  return `<span class="arr-cue-chip ${getArrCueClass(clean)}">${escapeHtml(clean)}</span>`;
}
// (2026-07-13) only chip/strip explicitly wrapped cues on lyric lines; prev: matched bare words
function stripArrangementCues(str){
  if(!str) return '';
  return String(str).replace(ARR_CUE_LYRIC_RE, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;!?])/g, '$1').trimEnd();
}
function renderLyricWithCues(line){
  if(!line) return '';
  ARR_CUE_LYRIC_RE.lastIndex = 0;
  let last = 0, out = '', m;
  while((m = ARR_CUE_LYRIC_RE.exec(line))){
    out += escapeHtml(line.slice(last, m.index));
    out += renderArrCueChip(m[1] || m[2]);
    last = m.index + m[0].length;
  }
  out += escapeHtml(line.slice(last));
  return out;
}
// (2026-07-13) support leading spaces before > & inline cue chips; prev: ^> only
function renderChordLine(line){
  const cleanedLine = line
    .replace(/^(\s*)> (?=\S)/, '$1')
    .replace(/^(\s*)>/, '$1')
    .replace(/^[ \t]*<|[>][ \t]*$/g, m => ' '.repeat(m.length))
    .replace(/<([^>]+)>/g, (m, inner) => ' ' + inner + ' ')
    .replace(/[<>]/g, ' ');
  const renderSegment = (seg) => {
    const re = /(\S+)/g;
    let last = 0, out = '', m;
    while((m = re.exec(seg))){
      out += escapeHtml(seg.slice(last, m.index));
      const tok = m[1];
      const clean = tok.replace(/^[>(<]+|[.)>]+$/g, '');
      if(CHORD_RE.test(clean)){
        out += `<span class="chord-tok" data-chord="${escapeHtml(clean)}">${escapeHtml(clean)}</span>`;
      } else if(clean !== '-' && clean.includes('-') && clean.split('-').filter(Boolean).every(p=>CHORD_RE.test(p))){
        out += tok.split('-').map(p=>{
          const cp = p.replace(/^[>(<]+|[.)>]+$/g, '');
          return CHORD_RE.test(cp) ? `<span class="chord-tok" data-chord="${escapeHtml(cp)}">${escapeHtml(cp)}</span>` : escapeHtml(cp);
        }).join('-');
      } else {
        out += `<span style="color:var(--chord);font-weight:700;">${escapeHtml(clean)}</span>`;
      }
      last = m.index + tok.length;
    }
    out += escapeHtml(seg.slice(last));
    return out;
  };
  ARR_CUE_RE.lastIndex = 0;
  let last = 0, out = '', cm;
  while((cm = ARR_CUE_RE.exec(cleanedLine))){
    out += renderSegment(cleanedLine.slice(last, cm.index));
    out += renderArrCueChip(cm[1] || cm[2] || cm[3]);
    last = cm.index + cm[0].length;
  }
  out += renderSegment(cleanedLine.slice(last));
  return out;
}
/* Renders lines like "<G D Em C>" or "> G D Em C" — every chord inside the
   bracket shown in the chord color, brackets themselves stripped. */
function renderBracketLine(line){
  return renderChordLine(line);
}
function transposeBody(body, semis, preferFlat){
  return body.split('\n').map(line=>{
    const cls = classifyLine(line);
    if(cls==='chord' || cls==='bracket'){
      return line.replace(/(\S+)/g, tok => {
        const cleanTok = tok.replace(/^[<]+|[>]+$/g, '');
        if(tokenLooksLikeChord(cleanTok) && cleanTok!=='N.C.' && cleanTok!=='%'){
          const transposed = transposeToken(cleanTok, semis, preferFlat);
          return tok.startsWith('<') && tok.endsWith('>') ? `<${transposed}>` :
                 tok.startsWith('<') ? `<${transposed}` :
                 tok.endsWith('>') ? `${transposed}>` : transposed;
        }
        return tok;
      });
    }
    return line;
  }).join('\n');
}

/* ============================================================
   STORAGE LAYER — Claude sync storage when available,
   localStorage fallback everywhere else (Capacitor / plain browser)
   ============================================================ */
const HAS_CLAUDE_STORAGE = (typeof window !== 'undefined' && !!window.storage);
const FIREBASE_READY = (typeof firebase !== 'undefined' && !!window.__FIREBASE_CONFIGURED__);
let firebaseUser = null;

// (2026-07-13) batch getAll for instant load & local cache mirroring; prev: single get
const LocalAdapter = {
  async list(prefix){
    const out = [];
    for(let i=0;i<localStorage.length;i++){
      const k = localStorage.key(i);
      if(k && k.startsWith(prefix)) out.push(k);
    }
    return out;
  },
  async get(key){
    const v = localStorage.getItem(key);
    return v===null ? null : {key, value:v};
  },
  async getAll(prefix){
    const out = [];
    for(let i=0;i<localStorage.length;i++){
      const k = localStorage.key(i);
      if(k && k.startsWith(prefix)){
        const v = localStorage.getItem(k);
        if(v!==null) out.push({key:k, value:v});
      }
    }
    return out;
  },
  async set(key, value){
    localStorage.setItem(key, value);
    return {key, value};
  },
  // (2026-07-13) add LocalAdapter.save for optimistic sync; prev: missing method
  async save(key, value){
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    localStorage.setItem(key, str);
    return {key, value: str};
  },
  async delete(key){
    localStorage.removeItem(key);
    return {key, deleted:true};
  }
};

const ClaudeAdapter = {
  async list(prefix){
    try{ const r = await window.storage.list(prefix, false); return r ? r.keys : []; }
    catch(e){ return []; }
  },
  async get(key){
    try{ return await window.storage.get(key, false); }
    catch(e){ return null; }
  },
  async getAll(prefix){
    try{
      const keys = await this.list(prefix);
      const out = [];
      for(const k of keys){
        const v = await this.get(k);
        if(v) out.push(v);
      }
      return out;
    }catch(e){ return []; }
  },
  async set(key, value){
    return await window.storage.set(key, value, false);
  },
  async delete(key){
    try{ return await window.storage.delete(key, false); }catch(e){ return null; }
  }
};

// (2026-07-13) smart timestamp sync for Firestore reads; prev: download all
function getLastSyncAt(){ return parseInt(localStorage.getItem('cbp_last_synced_at') || '0', 10); }
function setLastSyncAt(ts){ localStorage.setItem('cbp_last_synced_at', String(ts || Date.now())); }

// (2026-07-13) PPT-only choir member check & cloud master UID lookup; prev: auth uid only
function isPptOnlyUser(){
  try{ if(localStorage.getItem('cbp_ppt_only_mode') === '1') return true; }catch(e){}
  const u = firebaseUser || state.user;
  if(!u) return false;
  if(u.role === 'ppt-only') return true;
  const em = (u.email || '').toLowerCase().trim();
  return em === 'allseasonschoir' || em === 'allseasonschoir@choirbookpro.local';
}
function syncPptOnlyBodyClass(){
  if(typeof document !== 'undefined' && document.body){
    document.body.classList.toggle('is-ppt-only-account', isPptOnlyUser());
  }
}
async function publishMasterUidToCloud(uid){
  if(!FIREBASE_READY || !uid || uid === 'user_johnpaulinso_master') return;
  try{
    localStorage.setItem('cbp_master_google_uid', uid);
    await firebase.firestore().collection('app_meta').doc('master_account').set({
      masterUid: uid,
      email: 'johnpaulinso123@gmail.com',
      updatedAt: Date.now()
    }, { merge: true });
  }catch(e){}
}
async function resolveMasterUidFromCloud(){
  const cached = localStorage.getItem('cbp_master_google_uid');
  if(FIREBASE_READY){
    try{
      const snap = await firebase.firestore().collection('app_meta').doc('master_account').get();
      if(snap && snap.exists && snap.data() && snap.data().masterUid){
        const uid = snap.data().masterUid;
        localStorage.setItem('cbp_master_google_uid', uid);
        return uid;
      }
    }catch(e){}
  }
  return cached || 'user_johnpaulinso_master';
}
function getCanonicalUserDocId(user){
  if(user && user.role === 'ppt-only'){
    return user.firebaseUid || user.uid || localStorage.getItem('cbp_master_google_uid') || 'user_johnpaulinso_master';
  }
  if(FIREBASE_READY && firebase.auth && firebase.auth().currentUser){
    return firebase.auth().currentUser.uid;
  }
  if(!user) return 'default_user';
  return user.firebaseUid || user.uid || 'default_user';
}

const FirestoreAdapter = {
  _col(){
    const docId = getCanonicalUserDocId(firebaseUser);
    return firebase.firestore().collection('users').doc(docId).collection('data');
  },
  // (2026-07-13) force server source + 60s skew buffer so offline->online never reads stale cache; prev: cache get
  async getUpdatedSince(lastTs){
    // (2026-07-13) skip cloud timestamp sync until Firebase Auth is active; prev: permission warning
    if(typeof firebase === 'undefined' || !firebase.auth || !firebase.auth().currentUser) return null;
    try{
      let ref = this._col();
      if(lastTs && lastTs > 0){
        const safeSince = Math.max(0, lastTs - 60000);
        ref = ref.where('updatedAt', '>', safeSince);
      }
      let snap;
      try{
        snap = await ref.get({ source: 'server' });
      }catch(srvErr){
        if(typeof navigator !== 'undefined' && navigator.onLine === false) return null;
        snap = await ref.get();
      }
      const dirtyMap = getOfflineDirtyMap();
      const docs = snap.docs.map(d => ({ key: d.id, value: d.data().value, updatedAt: d.data().updatedAt || 0 }));
      docs.forEach(item => {
        if(dirtyMap[item.key]) return;
        if(item.value !== null && item.value !== undefined) LocalAdapter.set(item.key, item.value);
      });
      return docs;
    }catch(e){
      console.warn('Timestamp sync fallback', e);
      return null;
    }
  },
  async list(prefix){
    try{
      const snap = await this._col().get();
      return snap.docs.map(d=>d.id).filter(id=>id.startsWith(prefix));
    }catch(e){ console.error('Firestore list failed', e); return LocalAdapter.list(prefix); }
  },
  // (2026-07-13) cache fetched doc value to LocalAdapter; prev: direct return
  async get(key){
    try{
      const doc = await this._col().doc(key).get();
      if(!doc.exists) return LocalAdapter.get(key);
      const val = doc.data().value;
      LocalAdapter.set(key, val);
      return {key, value: val};
    }catch(e){ console.error('Firestore get failed', e); return LocalAdapter.get(key); }
  },
  // (2026-07-13) server-first 1-read hydration on FirestoreAdapter; prev: misplaced on LocalAdapter
  async getAllDocsOnce(){
    if(typeof firebase === 'undefined' || !firebase.auth || !firebase.auth().currentUser) return null;
    try{
      let snap;
      try{
        snap = await this._col().get({ source: 'server' });
      }catch(srvErr){
        if(typeof navigator !== 'undefined' && navigator.onLine === false) return null;
        snap = await this._col().get();
      }
      const dirtyMap = getOfflineDirtyMap();
      const map = {};
      snap.docs.forEach(d => {
        const val = d.data() && d.data().value;
        if(val !== undefined && val !== null){
          map[d.id] = val;
          if(!dirtyMap[d.id]) LocalAdapter.set(d.id, val);
        }
      });
      return map;
    }catch(e){
      console.error('Firestore getAllDocsOnce failed', e);
      return null;
    }
  },
  async getAll(prefix){
    try{
      const snap = await this._col().get();
      const docs = snap.docs
        .filter(d => d.id.startsWith(prefix))
        .map(d => ({ key: d.id, value: d.data().value }));
      docs.forEach(item => LocalAdapter.set(item.key, item.value));
      return docs;
    }catch(e){
      console.error('Firestore batch getAll failed', e);
      return LocalAdapter.getAll(prefix);
    }
  },
  // (2026-07-13) defer Firestore writes until Firebase Auth is active; prev: threw permission error
  async set(key, value){
    if(isPptOnlyUser()) return {key, value};
    LocalAdapter.set(key, value);
    markOfflineDirtyKey(key);
    if(typeof navigator !== 'undefined' && navigator.onLine === false) return {key, value};
    if(!FIREBASE_READY || !firebase.auth || !firebase.auth().currentUser) return {key, value};
    try{
      await this._col().doc(key).set({value, updatedAt: Date.now()});
      clearOfflineDirtyKey(key);
    }catch(e){ console.error('Firestore set failed', e); }
    return {key, value};
  },
  // (2026-07-13) defer Firestore deletes until Firebase Auth is active; prev: threw permission error
  async delete(key){
    if(isPptOnlyUser()) return {key, deleted:false};
    LocalAdapter.delete(key);
    clearOfflineDirtyKey(key);
    if((typeof navigator !== 'undefined' && navigator.onLine === false) || !FIREBASE_READY || !firebase.auth || !firebase.auth().currentUser){
      markOfflineDeleteKey(key);
      return {key, deleted:true};
    }
    try{
      await this._col().doc(key).delete();
      clearOfflineDeleteKey(key);
    }catch(e){
      markOfflineDeleteKey(key);
    }
    return {key, deleted:true};
  }
};

// (2026-07-13) track offline dirty keys for cloud flush on reconnect; prev: none
function getOfflineDirtyMap(){
  try{ return JSON.parse(localStorage.getItem('cbp_offline_dirty') || '{}') || {}; }catch(e){ return {}; }
}
function markOfflineDirtyKey(key){
  try{
    const m = getOfflineDirtyMap();
    m[key] = Date.now();
    localStorage.setItem('cbp_offline_dirty', JSON.stringify(m));
  }catch(e){}
}
function clearOfflineDirtyKey(key){
  try{
    const m = getOfflineDirtyMap();
    if(m[key]){
      delete m[key];
      localStorage.setItem('cbp_offline_dirty', JSON.stringify(m));
    }
  }catch(e){}
}
// (2026-07-13) track offline deletes, push-time updatedAt, dedupe & auto-pull on online; prev: push-only
function getOfflineDeleteMap(){
  try{ return JSON.parse(localStorage.getItem('cbp_offline_deletes') || '{}') || {}; }catch(e){ return {}; }
}
function markOfflineDeleteKey(key){
  try{
    const m = getOfflineDeleteMap();
    m[key] = Date.now();
    localStorage.setItem('cbp_offline_deletes', JSON.stringify(m));
  }catch(e){}
}
function clearOfflineDeleteKey(key){
  try{
    const m = getOfflineDeleteMap();
    if(m[key]){
      delete m[key];
      localStorage.setItem('cbp_offline_deletes', JSON.stringify(m));
    }
  }catch(e){}
}
function dedupeSongsArray(list){
  if(!Array.isArray(list)) return [];
  const byId = new Map();
  for(const raw of list){
    if(!raw || !raw.id) continue;
    const prev = byId.get(raw.id);
    if(!prev || (raw.updatedAt || 0) >= (prev.updatedAt || 0)){
      byId.set(raw.id, raw);
    }
  }
  const byTitleKey = new Map();
  const result = [];
  for(const s of byId.values()){
    const lib = isPersonalSong(s) ? 'personal' : 'mass';
    const normTitle = String(s.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const isCopy = /\(copy(?:\s*\d*)?\)$/i.test(normTitle);
    if(!normTitle || isCopy){
      result.push(s);
      continue;
    }
    const tk = lib + '::' + normTitle;
    const existingIdx = byTitleKey.get(tk);
    if(existingIdx === undefined){
      byTitleKey.set(tk, result.length);
      result.push(s);
    } else {
      const existing = result[existingIdx];
      const keepNew = (s.updatedAt || 0) > (existing.updatedAt || 0) ||
        ((s.updatedAt || 0) === (existing.updatedAt || 0) && String(s.body || '').length > String(existing.body || '').length);
      if(keepNew) result[existingIdx] = s;
    }
  }
  return result;
}
function applyCloudDeltaDocs(docs){
  if(!Array.isArray(docs) || docs.length === 0) return false;
  const dirtyMap = getOfflineDirtyMap();
  const delMap = getOfflineDeleteMap();
  let changed = false;
  docs.forEach(item => {
    const k = item.key;
    if(!k || dirtyMap[k] || delMap[k]) return;
    if(k.startsWith('song:')){
      try{
        const s = normalizeSong(JSON.parse(item.value));
        const idx = state.songs.findIndex(x=>x.id===s.id);
        if(idx >= 0){
          if((s.updatedAt || 0) >= (state.songs[idx].updatedAt || 0)) state.songs[idx] = s;
        } else {
          state.songs.push(s);
        }
        changed = true;
      }catch(e){}
    } else if(k.startsWith('setlist:')){
      if(isPptOnlyUser()) return;
      try{
        const sl = normalizeSetlist(JSON.parse(item.value));
        const idx = state.setlists.findIndex(x=>x.id===sl.id);
        if(idx >= 0) state.setlists[idx] = sl; else state.setlists.push(sl);
        changed = true;
      }catch(e){}
    } else if(k === 'meta:categories'){
      try{ state.categories = JSON.parse(item.value) || state.categories; changed = true; }catch(e){}
    } else if(k === 'meta:personalCategories'){
      try{ state.personalCategories = JSON.parse(item.value) || state.personalCategories; changed = true; }catch(e){}
    } else if(k === 'meta:personalArtists'){
      try{ state.savedPersonalArtists = JSON.parse(item.value) || state.savedPersonalArtists; changed = true; }catch(e){}
    } else if(k === 'meta:massparts'){
      try{ state.massParts = JSON.parse(item.value) || state.massParts; changed = true; }catch(e){}
    } else if(k === 'meta:folderColors'){
      try{ state.folderColors = JSON.parse(item.value) || {}; applyFolderTheme(state.filterCat); changed = true; }catch(e){}
    } else if(k === 'meta:cueChordsV2' || k === 'meta:cueChords'){
      try{ state.cueChords = JSON.parse(item.value) || {}; changed = true; }catch(e){}
    } else if(k === 'meta:customCues'){
      try{ state.customCues = JSON.parse(item.value) || {}; changed = true; }catch(e){}
    }
  });
  if(changed){
    state.songs = dedupeSongsArray(state.songs);
  }
  return changed;
}
async function flushOfflineDirtyQueue(){
  if(isPptOnlyUser()) return;
  if(!FIREBASE_READY || !firebaseUser || !firebase.auth || !firebase.auth().currentUser) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false) return;
  // Flush queued deletes first
  const delMap = getOfflineDeleteMap();
  for(const dk of Object.keys(delMap)){
    try{
      await FirestoreAdapter._col().doc(dk).delete();
      clearOfflineDeleteKey(dk);
    }catch(e){}
  }
  // Flush queued writes with current online push timestamp so all other devices see them
  const m = getOfflineDirtyMap();
  const keys = Object.keys(m);
  if(keys.length === 0) return;
  for(const k of keys){
    const val = localStorage.getItem(k);
    if(val !== null){
      try{
        const pushNow = Date.now();
        await FirestoreAdapter._col().doc(k).set({ value: val, updatedAt: pushNow });
        clearOfflineDirtyKey(k);
      }catch(e){}
    } else {
      clearOfflineDirtyKey(k);
    }
  }
}
let _lastCloudReconnectSyncAt = 0;
async function syncNowFromCloud(force){
  if(!FIREBASE_READY || !firebaseUser) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  if(!force && (now - _lastCloudReconnectSyncAt) < 6000) return;
  _lastCloudReconnectSyncAt = now;
  try{
    await flushOfflineDirtyQueue();
    const lastSync = getLastSyncAt();
    const updatedDocs = await FirestoreAdapter.getUpdatedSince(lastSync);
    if(Array.isArray(updatedDocs)){
      const changed = applyCloudDeltaDocs(updatedDocs);
      setLastSyncAt(Date.now());
    try{
      const sp = new URLSearchParams(location.search);
      const sharedLineup = sp.get('lineup');
      if(sharedLineup && !window._cbpLineupImported){
        window._cbpLineupImported = true;
        history.replaceState(null, '', location.pathname);
        setTimeout(()=>{ importMassLineupCode(sharedLineup).catch(()=>{}); }, 250);
      }
    }catch(e){}
      if(changed && !state.modal && state.view !== 'editor') render();
    }
    // (2026-07-13) re-attach subscribeRealtimeSync on reconnect; prev: wrong fn name
    if(typeof subscribeRealtimeSync === 'function' && !unsubscribeSnapshot){
      subscribeRealtimeSync();
    }
  }catch(e){
    console.warn('Reconnect sync notice:', e);
  }
}
if(typeof window !== 'undefined'){
  window.addEventListener('online', ()=>{
    setTimeout(()=>{ syncNowFromCloud(true).catch(()=>{}); }, 450);
  });
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState === 'visible' && navigator.onLine !== false){
      syncNowFromCloud(false).catch(()=>{});
    }
  });
}

let adapter = HAS_CLAUDE_STORAGE ? ClaudeAdapter : LocalAdapter;
function selectAdapter(){
  if(FIREBASE_READY && firebaseUser) adapter = FirestoreAdapter;
  else if(HAS_CLAUDE_STORAGE) adapter = ClaudeAdapter;
  else adapter = LocalAdapter;
}

const Store = {
  get mode(){
    if(FIREBASE_READY && firebaseUser) return 'firebase';
    return HAS_CLAUDE_STORAGE ? 'synced' : 'local';
  },
  async listSongs(){ return adapter.list('song:'); },
  async getSong(key){
    const r = await adapter.get(key);
    if(!r) return null;
    try{ return JSON.parse(r.value); }catch(e){ return null; }
  },
  async getAllSongs(){
    if(adapter.getAll){
      const items = await adapter.getAll('song:');
      return items.map(it => {
        try{ return JSON.parse(it.value); }catch(e){ return null; }
      }).filter(Boolean);
    }
    const keys = await this.listSongs();
    const songs = [];
    for(const k of keys){
      const s = await this.getSong(k);
      if(s) songs.push(s);
    }
    return songs;
  },
  // (2026-07-13) stamp updatedAt & always mark dirty until cloud confirms; prev: local only
  async saveSong(song){
    if(isPptOnlyUser()) return;
    if(song && typeof song === 'object') song.updatedAt = Date.now();
    if(adapter === LocalAdapter || (typeof navigator !== 'undefined' && navigator.onLine === false)){
      markOfflineDirtyKey('song:'+song.id);
    }
    await adapter.set('song:'+song.id, JSON.stringify(song));
  },
  async deleteSong(id){ await adapter.delete('song:'+id); },
  // (2026-07-13) fallback to LocalAdapter for instant category cache; prev: none
  async getCategories(){
    const r = await adapter.get('meta:categories');
    if(!r){
      const loc = await LocalAdapter.get('meta:categories');
      if(!loc) return [];
      try{ return JSON.parse(loc.value); }catch(e){ return []; }
    }
    try{ return JSON.parse(r.value); }catch(e){ return []; }
  },
  async saveCategories(cats){ await adapter.set('meta:categories', JSON.stringify(cats)); },
  // (2026-07-13) cloud storage for Personal/Non-Mass folders & artists; prev: none
  async getPersonalCategories(){
    const r = await adapter.get('meta:personalCategories');
    if(!r){
      const loc = await LocalAdapter.get('meta:personalCategories');
      if(!loc) return null;
      try{ return JSON.parse(loc.value); }catch(e){ return null; }
    }
    try{ return JSON.parse(r.value); }catch(e){ return null; }
  },
  async savePersonalCategories(cats){ await adapter.set('meta:personalCategories', JSON.stringify(cats || [])); },
  async getPersonalArtists(){
    const r = await adapter.get('meta:personalArtists');
    if(!r){
      const loc = await LocalAdapter.get('meta:personalArtists');
      if(!loc) return [];
      try{ return JSON.parse(loc.value) || []; }catch(e){ return []; }
    }
    try{ return JSON.parse(r.value) || []; }catch(e){ return []; }
  },
  async savePersonalArtists(list){ await adapter.set('meta:personalArtists', JSON.stringify(list || [])); },
  // (2026-07-13) fallback to LocalAdapter for massparts cache; prev: none
  async getMassParts(){
    const r = await adapter.get('meta:massparts');
    if(!r){
      const loc = await LocalAdapter.get('meta:massparts');
      if(!loc) return null;
      try{ return JSON.parse(loc.value); }catch(e){ return null; }
    }
    try{ return JSON.parse(r.value); }catch(e){ return null; }
  },
  async saveMassParts(parts){ await adapter.set('meta:massparts', JSON.stringify(parts)); },
  // (2026-07-13) fallback to LocalAdapter for folderColors cache; prev: none
  async getFolderColors(){
    const r = await adapter.get('meta:folderColors');
    if(!r){
      const loc = await LocalAdapter.get('meta:folderColors');
      if(!loc) return {};
      try{ return JSON.parse(loc.value) || {}; }catch(e){ return {}; }
    }
    try{ return JSON.parse(r.value) || {}; }catch(e){ return {}; }
  },
  async saveFolderColors(colors){ await adapter.set('meta:folderColors', JSON.stringify(colors || {})); },
  // (2026-07-13) fallback to LocalAdapter for cue chords cache; prev: none
  async getCueChords(){
    const r = await adapter.get('meta:cueChordsV2');
    if(!r){
      const loc = await LocalAdapter.get('meta:cueChordsV2');
      if(!loc) return {};
      try{ return JSON.parse(loc.value) || {}; }catch(e){ return {}; }
    }
    try{ return JSON.parse(r.value) || {}; }catch(e){ return {}; }
  },
  async saveCueChords(map){ await adapter.set('meta:cueChordsV2', JSON.stringify(map || {})); },
  // (2026-07-13) get & save custom cues in Store & Firestore; prev: none
  async getCustomCues(){
    const r = await adapter.get('meta:customCues');
    if(!r){
      const loc = await LocalAdapter.get('meta:customCues');
      if(!loc) return {};
      try{ return JSON.parse(loc.value) || {}; }catch(e){ return {}; }
    }
    try{ return JSON.parse(r.value) || {}; }catch(e){ return {}; }
  },
  async saveCustomCues(cues){ await adapter.set('meta:customCues', JSON.stringify(cues || {})); },
  // (2026-07-13) persist per-line-mode PPT zoom to DB; prev: none
  async getPptZooms(){
    const r = await adapter.get('meta:pptZooms');
    if(!r){
      const loc = await LocalAdapter.get('meta:pptZooms');
      if(!loc) return {};
      try{ return JSON.parse(loc.value) || {}; }catch(e){ return {}; }
    }
    try{ return JSON.parse(r.value) || {}; }catch(e){ return {}; }
  },
  async savePptZooms(zooms){
    const raw = JSON.stringify(zooms || {});
    try{ await LocalAdapter.set('meta:pptZooms', raw); }catch(e){}
    await adapter.set('meta:pptZooms', raw);
  },
  // (2026-07-13) persist & sync custom PPT Parish & Choir logos in cloud DB; prev: hardcoded
  async getPptLogos(){
    const r = await adapter.get('meta:pptLogos');
    if(!r){
      const loc = await LocalAdapter.get('meta:pptLogos');
      if(!loc) return null;
      try{ return JSON.parse(loc.value) || null; }catch(e){ return null; }
    }
    try{ return JSON.parse(r.value) || null; }catch(e){ return null; }
  },
  async savePptLogos(logosObj){
    const raw = JSON.stringify(logosObj || {});
    try{ await LocalAdapter.set('meta:pptLogos', raw); }catch(e){}
    await adapter.set('meta:pptLogos', raw);
  },
  // (2026-07-13) persist and fetch account artists & composers; prev: none
  async getArtists(){
    const r = await adapter.get('meta:artists');
    if(!r){
      const loc = await LocalAdapter.get('meta:artists');
      if(!loc) return [];
      try{ return JSON.parse(loc.value) || []; }catch(e){ return []; }
    }
    try{ return JSON.parse(r.value) || []; }catch(e){ return []; }
  },
  async saveArtists(artists){ await adapter.set('meta:artists', JSON.stringify(artists || [])); },
  async listSetlists(){ return adapter.list('setlist:'); },
  async getSetlist(key){
    const r = await adapter.get(key);
    if(!r) return null;
    try{ return JSON.parse(r.value); }catch(e){ return null; }
  },
  async getAllSetlists(){
    if(adapter.getAll){
      const items = await adapter.getAll('setlist:');
      return items.map(it => {
        try{ return JSON.parse(it.value); }catch(e){ return null; }
      }).filter(Boolean);
    }
    const keys = await this.listSetlists();
    const setlists = [];
    for(const k of keys){
      const sl = await this.getSetlist(k);
      if(sl) setlists.push(sl);
    }
    return setlists;
  },
  async saveSetlist(setlist){ await adapter.set('setlist:'+setlist.id, JSON.stringify(setlist)); },
  async deleteSetlist(id){ await adapter.delete('setlist:'+id); },
  // (2026-07-13) persist setlist custom order; prev: none
  async getSetlistOrder(){
    const r = await adapter.get('meta:setlistOrder');
    if(!r){
      const loc = await LocalAdapter.get('meta:setlistOrder');
      if(!loc) return null;
      try{ return JSON.parse(loc.value); }catch(e){ return null; }
    }
    try{ return JSON.parse(r.value); }catch(e){ return null; }
  },
  async saveSetlistOrder(order){ await adapter.set('meta:setlistOrder', JSON.stringify(order || [])); },
  // (2026-07-13) persist trash items in Store; prev: immediate deletion
  async getTrash(){
    const r = await adapter.get('meta:trash');
    if(!r){
      const loc = await LocalAdapter.get('meta:trash');
      if(!loc) return [];
      try{ return JSON.parse(loc.value) || []; }catch(e){ return []; }
    }
    try{ return JSON.parse(r.value) || []; }catch(e){ return []; }
  },
  async saveTrash(list){ await adapter.set('meta:trash', JSON.stringify(list || [])); },
  async getDeletedSongKeys(){
    const r = await adapter.get('meta:deletedSongKeys');
    if(!r){
      const loc = await LocalAdapter.get('meta:deletedSongKeys');
      if(!loc) return [];
      try{ return JSON.parse(loc.value) || []; }catch(e){ return []; }
    }
    try{ return JSON.parse(r.value) || []; }catch(e){ return []; }
  },
  async saveDeletedSongKeys(keys){ await adapter.set('meta:deletedSongKeys', JSON.stringify(keys || [])); }
};
function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,8); }

// (2026-07-13) track deleted songs to stop gsma resurrection; prev: re-imported
async function markSongAsDeleted(song){
  try{
    if(!song) return;
    const keys = await Store.getDeletedSongKeys();
    const set = new Set(keys);
    if(song.id) set.add(song.id);
    if(song.importedGuid) set.add(song.importedGuid);
    if(song.title){
      set.add(song.title.trim().toLowerCase());
      set.add(cleanSongTitleForDisplay(song.title).toLowerCase());
    }
    await Store.saveDeletedSongKeys([...set]);
  }catch(e){}
}

// (2026-07-13) trash bin helpers for move, restore & cleanup; prev: none
function formatRelativeTime(ts){
  if(!ts) return 'recently';
  const diff = Math.floor((Date.now() - ts) / 1000);
  if(diff < 60) return 'just now';
  if(diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if(diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

async function moveToTrash(type, item){
  if(!item) return;
  if(!Array.isArray(state.trash)) state.trash = [];
  const trashEntry = {
    id: 'tr_' + uid(),
    type,
    title: type === 'folder' ? item.name : (item.title || item.name || 'Untitled'),
    item: JSON.parse(JSON.stringify(item)),
    deletedAt: Date.now()
  };
  state.trash = state.trash.filter(t => !(t.type === type && (t.item?.id === item.id || (type === 'folder' && t.title === item.name))));
  state.trash.unshift(trashEntry);
  LocalAdapter.save('meta:trash', state.trash);
  Store.saveTrash(state.trash).catch(()=>{});
  return trashEntry.id;
}

async function restoreFromTrash(trashId){
  if(!Array.isArray(state.trash)) return;
  const idx = state.trash.findIndex(t => t.id === trashId);
  if(idx < 0) return;
  const entry = state.trash[idx];
  state.trash.splice(idx, 1);
  LocalAdapter.save('meta:trash', state.trash);
  Store.saveTrash(state.trash).catch(()=>{});

  if(entry.type === 'song'){
    const song = entry.item;
    try{
      const keys = await Store.getDeletedSongKeys();
      const nextKeys = keys.filter(k => k !== song.id && k !== song.importedGuid && k !== (song.title||'').trim().toLowerCase() && k !== cleanSongTitleForDisplay(song.title||'').toLowerCase());
      await Store.saveDeletedSongKeys(nextKeys);
    }catch(e){}
    if(!state.songs.some(s => s.id === song.id)){
      state.songs.push(song);
    }
    LocalAdapter.save('song:' + song.id, song);
    await Store.saveSong(song);
    showToast(`Restored "${cleanSongTitleForDisplay(song.title)}"`);
  } else if(entry.type === 'setlist'){
    const sl = entry.item;
    if(!state.setlists.some(s => s.id === sl.id)){
      state.setlists.push(sl);
    }
    LocalAdapter.save('setlist:' + sl.id, sl);
    await Store.saveSetlist(sl);
    showToast(`Restored setlist "${sl.name}"`);
  } else if(entry.type === 'folder'){
    const fName = entry.item.name || entry.title;
    if(!state.categories.includes(fName)){
      state.categories.push(fName);
      await Store.saveCategories(state.categories);
    }
    if(Array.isArray(entry.item.songIds)){
      for(const sid of entry.item.songIds){
        const s = state.songs.find(x => x.id === sid);
        if(s){
          if(!Array.isArray(s.categories)) s.categories = [];
          if(!s.categories.includes(fName)) s.categories.push(fName);
          LocalAdapter.save('song:' + s.id, s);
          Store.saveSong(s).catch(()=>{});
        }
      }
    }
    showToast(`Restored folder "${fName}"`);
  }
}

async function deleteFromTrashForever(trashId){
  if(!Array.isArray(state.trash)) return;
  const idx = state.trash.findIndex(t => t.id === trashId);
  if(idx < 0) return;
  const entry = state.trash[idx];
  state.trash.splice(idx, 1);
  LocalAdapter.save('meta:trash', state.trash);
  Store.saveTrash(state.trash).catch(()=>{});
  showToast(`Permanently deleted "${entry.title}"`);
}

async function emptyTrashForever(){
  state.trash = [];
  LocalAdapter.save('meta:trash', []);
  await Store.saveTrash([]);
  showToast('Trash emptied');
}

// (2026-07-13) add Great Amen to mass parts; prev: omitted after Memorial Accl.
const DEFAULT_MASS_PARTS = ['Entrance','Kyrie','Gloria','Responsorial Psalm','Gospel Acclamation',
  'Offertory','Sanctus','Memorial Acclamation','Great Amen','Our Father','Lamb of God','Communion','Recessional','Other'];

// (2026-07-13) declare audio context & bus for piano audio; prev: undeclared
let pianoAudioCtx = null;
let pianoMasterBus = null;
// (2026-07-13) real Salamander Grand Piano sampler + loud bus; prev: quiet synth
const PIANO_SAMPLES = [
  { semi: -15, file: 'A2' },  { semi: -12, file: 'C3' },
  { semi: -9,  file: 'Ds3' }, { semi: -6,  file: 'Fs3' },
  { semi: -3,  file: 'A3' },  { semi: 0,   file: 'C4' },
  { semi: 3,   file: 'Ds4' }, { semi: 6,   file: 'Fs4' },
  { semi: 9,   file: 'A4' },  { semi: 12,  file: 'C5' },
  { semi: 15,  file: 'Ds5' }, { semi: 18,  file: 'Fs5' },
  { semi: 21,  file: 'A5' },  { semi: 24,  file: 'C6' }
];
const pianoSampleBuffers = {};
const pianoSampleOffsets = {};
// (2026-07-13) pre-baked single-buffer chord cache for zero-lag playback; prev: multi-node
const pianoChordBufferCache = {};
let pianoSamplesPreloadStarted = false;

// (2026-07-13) lock all piano samples to 6ms before true peak to kill chord flam; prev: 25% thresh
function findAudioStartOffset(audioBuffer){
  try{
    const data = audioBuffer.getChannelData(0);
    const sr = audioBuffer.sampleRate;
    const scanLen = Math.min(data.length, Math.floor(sr * 0.35));
    let peak = 0, peakIdx = 0;
    for(let i = 0; i < scanLen; i++){
      const v = Math.abs(data[i]);
      if(v > peak){ peak = v; peakIdx = i; }
    }
    const startIdx = Math.max(0, peakIdx - Math.floor(sr * 0.002));
    return startIdx / sr;
  }catch(e){}
  return 0;
}

function ensurePianoAudioBus(){
  if(!pianoAudioCtx || pianoAudioCtx.state === 'closed'){
    const Ctx = window.AudioContext || window.webkitAudioContext;
    try{ pianoAudioCtx = new Ctx({ latencyHint: 'interactive' }); }
    catch(e){ pianoAudioCtx = new Ctx(); }
    pianoMasterBus = null;
    Object.keys(pianoSampleBuffers).forEach(k => delete pianoSampleBuffers[k]);
    Object.keys(pianoSampleOffsets).forEach(k => delete pianoSampleOffsets[k]);
    Object.keys(pianoChordBufferCache).forEach(k => delete pianoChordBufferCache[k]);
    pianoSamplesPreloadStarted = false;
  }
  if(pianoAudioCtx.state === 'suspended') pianoAudioCtx.resume();
  if(!pianoMasterBus){
    // (2026-07-13) full unity piano bus with -1.5dB safety limiter for loud MP3s; prev: 0.92/0.96
    const inputGain = pianoAudioCtx.createGain();
    inputGain.gain.value = 1.0;
    const presenceEq = pianoAudioCtx.createBiquadFilter();
    presenceEq.type = 'peaking';
    presenceEq.frequency.value = 1800;
    presenceEq.Q.value = 0.9;
    presenceEq.gain.value = 0.6;
    const brillianceEq = pianoAudioCtx.createBiquadFilter();
    brillianceEq.type = 'highshelf';
    brillianceEq.frequency.value = 4500;
    brillianceEq.gain.value = 0.3;
    const comp = pianoAudioCtx.createDynamicsCompressor();
    comp.threshold.value = -1.5;
    comp.knee.value = 3;
    comp.ratio.value = 20;
    comp.attack.value = 0.001;
    comp.release.value = 0.07;
    const makeupGain = pianoAudioCtx.createGain();
    makeupGain.gain.value = 0.99;
    inputGain.connect(presenceEq);
    presenceEq.connect(brillianceEq);
    brillianceEq.connect(comp);
    comp.connect(makeupGain);
    makeupGain.connect(pianoAudioCtx.destination);
    pianoMasterBus = inputGain;
  }
  preloadPianoSamples();
}

function preloadPianoSamples(){
  if(pianoSamplesPreloadStarted || !pianoAudioCtx) return;
  pianoSamplesPreloadStarted = true;
  const ctx = pianoAudioCtx;
  PIANO_SAMPLES.forEach(s => {
    // (2026-07-13) cache-bust -7.3 LUFS loud piano MP3s with v=4; prev: v=3
    fetch(`./audio/piano/${s.file}.mp3?v=4`)
      .then(r => r.ok ? r.arrayBuffer() : null)
      .then(buf => buf ? ctx.decodeAudioData(buf) : null)
      .then(decoded => { if(decoded){ pianoSampleBuffers[s.file] = decoded; pianoSampleOffsets[s.file] = findAudioStartOffset(decoded); Object.keys(pianoChordBufferCache).forEach(k => delete pianoChordBufferCache[k]); } })
      .catch(()=>{});
  });
}

const activePianoNoteVoices = [];
function playPianoNote(noteIdx, volumeBoost = 1){
  try{
    ensurePianoAudioBus();
    const now = pianoAudioCtx.currentTime;
    const boost = Math.min(Math.max(volumeBoost || 1, 0.5), 1.2);

    // Find nearest Salamander Grand Piano sample
    let best = PIANO_SAMPLES[0];
    let bestDist = Math.abs(noteIdx - best.semi);
    for(let i = 1; i < PIANO_SAMPLES.length; i++){
      const d = Math.abs(noteIdx - PIANO_SAMPLES[i].semi);
      if(d < bestDist){ best = PIANO_SAMPLES[i]; bestDist = d; }
    }
    const sampleBuf = pianoSampleBuffers[best.file];
    if(sampleBuf){
      const src = pianoAudioCtx.createBufferSource();
      src.buffer = sampleBuf;
      src.playbackRate.value = Math.pow(2, (noteIdx - best.semi) / 12);
      // (2026-07-13) clean 0.68 sample gain + 6-voice polyphony cap; prev: 1.15x unlimited stacking
      while(activePianoNoteVoices.length >= 10){
        const old = activePianoNoteVoices.shift();
        try{
          old.gain.gain.cancelScheduledValues(now);
          old.gain.gain.setValueAtTime(Math.max(0.001, old.gain.gain.value), now);
          old.gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.035);
          old.src.stop(now + 0.04);
        }catch(e){}
      }
      // (2026-07-13) full 1.0 unity gain for loud remastered piano notes; prev: 0.92
      const peak = 1.0 * Math.min(boost, 1.05);
      const g = pianoAudioCtx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.005);
      g.gain.setValueAtTime(peak, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      src.connect(g);
      g.connect(pianoMasterBus);
      src.start(now, pianoSampleOffsets[best.file] || 0);
      src.stop(now + 1.2);
      const voice = { src, gain: g };
      activePianoNoteVoices.push(voice);
      src.onended = ()=>{ const idx = activePianoNoteVoices.indexOf(voice); if(idx >= 0) activePianoNoteVoices.splice(idx, 1); };
      return;
    }

    // Loud acoustic synth fallback while samples finish decoding
    const freq = 261.6256 * Math.pow(2, noteIdx / 12);
    const filter = pianoAudioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 9, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(freq * 3.0, 900), now + 1.4);
    filter.Q.value = 0.8;
    filter.connect(pianoMasterBus);

    // (2026-07-13) tame synth fallback partial levels to avoid clipping; prev: summed 2.89x
    const partials = [
      { mult: 1, type: 'triangle', peak: 0.32 * boost, decay: 1.8 },
      { mult: 1, type: 'sine', peak: 0.26 * boost, decay: 2.0 },
      { mult: 2, type: 'sine', peak: 0.12 * boost, decay: 1.1 },
      { mult: 3, type: 'sine', peak: 0.06 * boost, decay: 0.65 },
      { mult: 4, type: 'sine', peak: 0.03 * boost, decay: 0.35 }
    ];
    partials.forEach(p=>{
      const osc = pianoAudioCtx.createOscillator();
      const g = pianoAudioCtx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(freq * p.mult, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.peak, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, now + p.decay);
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(now + p.decay + 0.02);
    });
  }catch(e){}
}
// (2026-07-13) bake each chord into 1 single AudioBuffer for zero-lag playback; prev: multi-node
let activeChordVoice = null;
let lastChordTriggerMs = 0;

// (2026-07-13) shared warm voicing note generator for baked & fallback chords; prev: inline only
function getChordVoicingNotes(chordStr){
  const parsed = parseChordToken(chordStr);
  if(!parsed) return [];
  const rootPc = noteIndex(parsed.root, parsed.acc);
  const intervals = QUALITY_INTERVALS[parsed.quality] !== undefined ? QUALITY_INTERVALS[parsed.quality] : QUALITY_INTERVALS[''];
  const notes = [];
  const baseRoot = rootPc - 12; // C3 (-12) to B3 (-1)
  if(parsed.bassRoot){
    const bassPc = noteIndex(parsed.bassRoot, parsed.bassAcc || '');
    const bassNote = bassPc >= 5 ? (bassPc - 24) : (bassPc - 12);
    notes.push(bassNote);
  } else if(rootPc >= 8){
    notes.push(rootPc - 24);
  }
  intervals.forEach(iv => {
    let n = baseRoot + iv;
    while(n > 3) n -= 12;
    if(!notes.includes(n)) notes.push(n);
  });
  return notes;
}

function bakeChordAudioBuffer(chordStr){
  if(!pianoAudioCtx) return null;
  if(pianoChordBufferCache[chordStr]) return pianoChordBufferCache[chordStr];
  const notes = getChordVoicingNotes(chordStr);
  if(!notes.length) return null;

  // (2026-07-13) pick nearest decoded sample so chords bake even if one MP3 lags; prev: returned null
  const decodedSamples = PIANO_SAMPLES.filter(sp => !!pianoSampleBuffers[sp.file]);
  if(!decodedSamples.length) return null;
  const sources = [];
  for(const noteIdx of notes){
    let best = decodedSamples[0], bestDist = Math.abs(noteIdx - decodedSamples[0].semi);
    for(let j = 1; j < decodedSamples.length; j++){
      const d = Math.abs(noteIdx - decodedSamples[j].semi);
      if(d < bestDist){ best = decodedSamples[j]; bestDist = d; }
    }
    const buf = pianoSampleBuffers[best.file];
    if(!buf) return null;
    sources.push({
      data: buf.getChannelData(0),
      start: Math.floor((pianoSampleOffsets[best.file] || 0) * buf.sampleRate),
      rate: Math.pow(2, (noteIdx - best.semi) / 12) * (buf.sampleRate / pianoAudioCtx.sampleRate)
    });
  }

  const sr = pianoAudioCtx.sampleRate;
  const durSec = 1.9;
  const totalLen = Math.floor(sr * durSec);
  const holdLen = Math.floor(sr * 0.9);
  const fadeLen = Math.max(1, totalLen - holdLen);
  const outBuf = pianoAudioCtx.createBuffer(1, totalLen, sr);
  const out = outBuf.getChannelData(0);
  const scale = 1.0 / Math.max(1, sources.length);

  // (2026-07-13) 6ms cosine fade-in + 4ms roll stagger eliminates chord tick; prev: abrupt start
  const fadeInLen = Math.max(1, Math.floor(sr * 0.006));
  const staggerStep = Math.floor(sr * 0.004);
  for(let s = 0; s < sources.length; s++){
    const src = sources[s];
    const d = src.data;
    const dLen = d.length - 1;
    let pos = src.start;
    const step = src.rate;
    const delay = s * staggerStep;
    for(let i = delay; i < totalLen; i++){
      const idx = pos | 0;
      if(idx >= dLen) break;
      const frac = pos - idx;
      let sampleVal = (d[idx] + (d[idx + 1] - d[idx]) * frac) * scale;
      const localI = i - delay;
      if(localI < fadeInLen){
        sampleVal *= 0.5 * (1 - Math.cos(Math.PI * localI / fadeInLen));
      }
      out[i] += sampleVal;
      pos += step;
    }
  }

  // Apply smooth sustain tail & clean peak normalization
  let peak = 0;
  for(let i = 0; i < totalLen; i++){
    if(i > holdLen){
      const tNorm = (i - holdLen) / fadeLen;
      out[i] *= (1 - tNorm) * (1 - tNorm);
    }
    const av = Math.abs(out[i]);
    if(av > peak) peak = av;
  }
  if(peak > 0.01){
    // (2026-07-13) normalize baked chords cleanly to 0.95 peak; prev: 0.90
    const norm = Math.min(2.0, 0.95 / peak);
    for(let i = 0; i < totalLen; i++) out[i] *= norm;
  }
  pianoChordBufferCache[chordStr] = outBuf;
  return outBuf;
}

function prebakeSongChords(song){
  if(!song || !pianoAudioCtx) return;
  const chords = getUniqueSongChordsInOrder(song);
  let i = 0;
  const step = ()=>{
    if(i >= chords.length) return;
    bakeChordAudioBuffer(chords[i++]);
    if(i < chords.length) setTimeout(step, 8);
  };
  setTimeout(step, 120);
}

function playPianoChord(chordStr){
  try{
    const nowMs = performance.now();
    if(nowMs - lastChordTriggerMs < 40) return;
    lastChordTriggerMs = nowMs;
    ensurePianoAudioBus();
    const now = pianoAudioCtx.currentTime;
    if(activeChordVoice){
      try{
        activeChordVoice.gain.gain.cancelScheduledValues(now);
        activeChordVoice.gain.gain.setValueAtTime(Math.max(0.001, activeChordVoice.gain.gain.value || 0.8), now);
        activeChordVoice.gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.035);
        activeChordVoice.src.stop(now + 0.042);
      }catch(e){}
      activeChordVoice = null;
    }
    const baked = bakeChordAudioBuffer(chordStr);
    if(baked){
      const src = pianoAudioCtx.createBufferSource();
      src.buffer = baked;
      const g = pianoAudioCtx.createGain();
      g.gain.setValueAtTime(1.0, now);
      src.connect(g);
      g.connect(pianoMasterBus);
      src.start(now);
      activeChordVoice = { src, gain: g };
      return;
    }
    // (2026-07-13) play ALL chord notes in fallback instead of 1 single root note; prev: root note only
    const fallbackNotes = getChordVoicingNotes(chordStr);
    if(fallbackNotes.length > 0){
      const perNoteBoost = Math.min(0.85, 1.05 / Math.sqrt(fallbackNotes.length));
      fallbackNotes.forEach((n, idx) => {
        if(idx === 0) playPianoNote(n, perNoteBoost);
        else setTimeout(() => playPianoNote(n, perNoteBoost), idx * 6);
      });
    }
  }catch(e){}
}

// (2026-07-13) pre-warm Salamander piano samples on first tap; prev: lazy on play
(function(){
  const warmPiano = ()=>{
    try{ ensurePianoAudioBus(); }catch(e){}
    window.removeEventListener('pointerdown', warmPiano, true);
    window.removeEventListener('touchstart', warmPiano, true);
  };
  window.addEventListener('pointerdown', warmPiano, { capture: true, passive: true });
  window.addEventListener('touchstart', warmPiano, { capture: true, passive: true });
})();

// (2026-07-13) default cue chords to sharps with Bb; prev: flats
function getCueAccidentalsPref(){
  return (typeof localStorage !== 'undefined' && localStorage.getItem('cbp_cue_accidentals')) || 'sharps';
}
function transposeSpacedChordLine(raw, semis, preferFlat = (getCueAccidentalsPref() === 'flats')){
  if(!raw) return raw;
  if(!semis && !preferFlat) return raw;
  let out = '';
  let i = 0;
  while(i < raw.length){
    if(raw[i] === ' '){
      out += ' ';
      i++;
    } else {
      let j = i;
      while(j < raw.length && raw[j] !== ' ') j++;
      const tok = raw.slice(i, j);
      const trans = transposeToken(tok, semis, preferFlat);
      out += trans;
      const diff = trans.length - tok.length;
      i = j;
      if(diff > 0){
        let skip = diff;
        while(skip > 0 && i < raw.length && raw[i] === ' ' && raw[i+1] === ' '){
          i++;
          skip--;
        }
      } else if(diff < 0 && i < raw.length){
        out += ' '.repeat(-diff);
      }
    }
  }
  return out;
}

// (2026-07-13) left-indented cue chords & db-synced spacing overrides; prev: unindented
function getCueChordMap(){
  if(state.cueChords && typeof state.cueChords === 'object') return state.cueChords;
  try{ return JSON.parse(localStorage.getItem('meta:cueChordsV2') || '{}') || {}; }catch(e){ return {}; }
}
function getCueChordText(cueId, fallback){
  const map = getCueChordMap();
  return (cueId && map[cueId] !== undefined) ? map[cueId] : (fallback || '');
}
function saveCueChordText(cueId, val){
  if(!cueId) return;
  const map = Object.assign({}, getCueChordMap());
  map[cueId] = val;
  state.cueChords = map;
  try{ localStorage.setItem('meta:cueChordsV2', JSON.stringify(map)); }catch(e){}
  Store.saveCueChords(map).catch(()=>{});
}

const MASS_PART_CUES = {
  'kyrie': {
    title: 'Pasiuna nga Pag-ampo & Kyrie',
    cues: [
      { id: 'kyrie-0', priest: 'Sa Ngalan Sa Amahan, Sa Anak, Ug Sa Espiritu Santo...', chords: '        D     G  D', response: 'Amen' },
      { id: 'kyrie-1', priest: 'Ang grasya sa atong Ginoong Jesu Cristo... maanaa kaninyo.', chords: '        D     G      A    D', response: 'Maanaa usab kanimo.' },
      { id: 'kyrie-2', priest: 'Maghinulsol kita sa atong mga sala.' }
    ],
    sing: 'Sing the Kyrie / Ginoo Kaloy-i Kami'
  },
  // (2026-07-13) integrate collect prayer into psalm cue; prev: standalone song
  'gloria': {
    title: 'Himaya sa Dios (Gloria)',
    cues: [
      { id: 'gloria-0', priest: 'Himaya sa Dios didto sa langit...' }
    ],
    sing: 'Sing the Gloria'
  },
  'responsorial psalm': {
    title: 'Unang Pagbasa & Salmo',
    cues: [
      { id: 'psalm-collect', priest: 'Mag-ampo kita... Dios nga usa hangtod sa kahangturan.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'psalm-0', priest: '(1st Reading) Ang Pulong sa Ginoo.', response: 'Salamat sa Dios.' }
    ],
    sing: 'Sing the Salmo / Psalm Response'
  },
  'gospel acclamation': {
    title: 'Ikaduhang Pagbasa & Aleluya',
    cues: [
      { id: 'gospel-0', priest: '(2nd Reading) Ang Pulong sa Ginoo.', chords: '        D     G          D', response: 'Salamat sa Dios.' }
    ],
    sing: 'Sing the Aleluya / Gospel Acclamation'
  },
  // (2026-07-13) keep offertory cue concise; prev: included postDialogues
  'offertory': {
    title: 'Pag-andam sa mga Halad (Offertory)',
    cues: [
      { id: 'offertory-0', priest: 'Ginoong Dios, patalinghugi ang... pinaagi ni Cristo among Ginoo. Atong ihalad ang atong mga gasa...' }
    ],
    sing: 'Sing the Offertory Song'
  },
  'sanctus': {
    title: 'Santos (Sanctus)',
    cues: [
      { id: 'sanctus-0', priest: 'Ug busa, uban sa mga Anghel ug sa tanang mga Santos, nag-awit kami sa imong himaya sa walay paghunong nga nagaingon:' }
    ],
    sing: 'Sing the Santos / Holy'
  },
  'memorial acclamation': {
    title: 'Akklamasyon sa Pagtuo',
    cues: [
      { id: 'memorial-0', priest: 'Kini ang misteryo sa pagtuo.' }
    ],
    sing: 'Sing the Memorial Acclamation'
  },
  'great amen': {
    title: 'Doksolohiya & Dako nga Amen',
    cues: [
      { id: 'amen-0', priest: 'Pinaagi kaniya, uban kaniya, ug diha kaniya, ang tanang dungog ug himaya imo, Dios Amahan nga makagagahum sa tanan, uban sa Espiritu Santo, hangtod sa kahangturan.' }
    ],
    sing: 'Sing the Great Amen'
  },
  'our father': {
    title: 'Amahan Namo (The Lord\'s Prayer)',
    cues: [
      { id: 'ourfather-0', priest: 'Sa pagtuman sa sugo sa atong Manunubos ug sumala sa gitudlo sa Dios kanato, mangahas kita sa pag-ingon:' }
    ],
    sing: 'Sing the Lord\'s Prayer / Amahan Namo',
    doxology: {
      priest: 'Mangayo kami kanimo, Ginoo, nga luwason mo kami sa tanang dautan... samtang nagapaabot kami sa bulahang paglaum ug sa pagbalik sa among Manunubos...',
      sing: 'Sing the Doxology (Kay Imo Man ang Gingharian)'
    }
  },
  // (2026-07-13) remove after-lamb-of-god communion invitation cue; prev: included
  'lamb of god': {
    title: 'Ang Kalinaw & Kordero sa Dios',
    cues: [
      { id: 'lamb-0', priest: 'Ginoong Jesu Cristo, nag-ingon ka sa imong mga Apostoles: "Kalinaw ibilin ko kaninyo..." Hangtod sa kahangturan.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'lamb-1', priest: 'Ang kalinaw sa Ginoo maanaa kaninyo.', chords: '        D     G      A    D', response: 'Maanaa usab kanimo.' },
      { id: 'lamb-2', priest: 'Ipaambit ta ang kalinaw sa panagigsoonay...' }
    ],
    sing: 'Sing the Lamb of God / Kordero sa Dios'
  },
  // (2026-07-13) remove after-song collect prayer from communion cue; prev: included
  'communion': {
    title: 'Pangalawat (Communion)',
    cues: [
      { id: 'comm-0', priest: 'Mao kini ang Kordero sa Dios nga nagawagtang sa mga sala sa kalibutan. Bulahan ang mga gidapit alang sa bangkete sa Ginoo.', response: 'Ginoo, dili ako angay nga mokalawat kanimo, apan ipamulong lamang ug mamaayo ako. (bell)' },
      { id: 'comm-1', priest: 'Ang lawas ni Cristo.', chords: '        D     G  D', response: 'Amen.' }
    ],
    sing: 'Sing the Communion Song / Pangalawat'
  },
  'recessional': {
    title: 'Panapos nga Rito (Concluding Rites)',
    cues: [
      { id: 'rec-0', priest: 'Mag-ampo kita... (Pag-ampo human sa Pangalawat)... hangtod sa kahangturan.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'rec-1', priest: 'Ang Ginoo maanaa kaninyo.', chords: '        D     G      A    D', response: 'Maanaa usab kanimo.' },
      { id: 'rec-2', priest: 'Manalangin kaninyo ang Dios nga makagagahum sa tanan, ang Amahan, ug ang Anak, ug ang Espiritu Santo.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'rec-3', priest: 'Tapos na ang Misa. Lakaw kamo diha sa kalinaw ni Cristo.', chords: '        D     G          D', response: 'Salamat sa Dios.' }
    ],
    sing: 'Sing the Recessional Song / Panapos nga Awit'
  },
  'entrance': {
    title: 'Pasiuna nga Awit (Entrance)',
    cues: [
      { id: 'ent-0', priest: 'Bell Rings / Pagtindog sa tanan alang sa Pasiuna nga Awit' }
    ],
    sing: 'Sing the Entrance Song / Pasiunang Awit'
  }
};

// (2026-07-13) resolve cue key & prioritize customCues; prev: static cues
function getMassPartCueKey(name){
  if(!name) return 'entrance';
  const n = String(name).toLowerCase().trim();
  if(MASS_PART_CUES[n]) return n;
  if(n.includes('kyrie') || n.includes('ginoo')) return 'kyrie';
  if(n.includes('gloria') || n.includes('himaya')) return 'gloria';
  if(n.includes('psalm') || n.includes('salmo')) return 'responsorial psalm';
  if(n.includes('alleluia') || n.includes('aleluya') || n.includes('acclamation')) return 'gospel acclamation';
  if(n.includes('offertory') || n.includes('halad')) return 'offertory';
  if(n.includes('sanctus') || n.includes('santos') || n.includes('holy')) return 'sanctus';
  if(n.includes('memorial') || n.includes('misteryo')) return 'memorial acclamation';
  if(n.includes('amen')) return 'great amen';
  if(n.includes('father') || n.includes('amahan')) return 'our father';
  if(n.includes('lamb') || n.includes('kordero') || n.includes('peace') || n.includes('kalinaw')) return 'lamb of god';
  if(n.includes('communion') || n.includes('kalawat') || n.includes('pangalawat')) return 'communion';
  if(n.includes('recessional') || n.includes('panapos') || n.includes('exit')) return 'recessional';
  if(n.includes('entrance') || n.includes('pasiuna') || n.includes('opening')) return 'entrance';
  return 'entrance';
}

// (2026-07-13) ensure collect prayer in psalm cue; prev: 1st reading only
function ensureCollectInPsalmCue(cueObj){
  if(!cueObj) return;
  if(!cueObj.cues) cueObj.cues = [];
  const hasCollect = cueObj.cues.some(c => c.id === 'psalm-collect' || (c.priest && c.priest.toLowerCase().includes('mag-ampo kita')));
  if(!hasCollect){
    cueObj.cues.unshift({ id: 'psalm-collect', priest: 'Mag-ampo kita... Dios nga usa hangtod sa kahangturan.', chords: '        D     G  D', response: 'Amen.' });
  }
}

// (2026-07-13) English Roman Missal cues + Bisaya/English language & Homily presider helpers; prev: Bisaya only
function getMassLang(){
  try{ return localStorage.getItem('ui:massLang') === 'english' ? 'english' : 'bisaya'; }catch(e){ return 'bisaya'; }
}
function setMassLang(lang){
  const v = lang === 'english' ? 'english' : 'bisaya';
  try{ localStorage.setItem('ui:massLang', v); }catch(e){}
  state.massLang = v;
}
function getHomilyPresider(){
  try{
    const v = localStorage.getItem('ui:homilyPresider');
    return (v && v.trim()) ? v.trim() : 'Presided by Rev. Fr. ...';
  }catch(e){ return 'Presided by Rev. Fr. ...'; }
}
function setHomilyPresider(val){
  const v = String(val || '').trim() || 'Presided by Rev. Fr. ...';
  try{ localStorage.setItem('ui:homilyPresider', v); }catch(e){}
}
const MASS_PART_CUES_EN = {
  'kyrie': {
    title: 'Introductory Rites & Kyrie',
    cues: [
      { id: 'kyrie-0', priest: 'In the name of the Father, and of the Son, and of the Holy Spirit.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'kyrie-1', priest: 'The grace of our Lord Jesus Christ, and the love of God, and the communion of the Holy Spirit be with you all.', chords: '        D     G      A    D', response: 'And with your spirit.' },
      { id: 'kyrie-2', priest: 'Brethren, let us acknowledge our sins, and so prepare ourselves to celebrate the sacred mysteries.' }
    ],
    sing: 'Sing the Kyrie / Lord Have Mercy'
  },
  'gloria': {
    title: 'Glory to God (Gloria)',
    cues: [
      { id: 'gloria-0', priest: 'Glory to God in the highest...' }
    ],
    sing: 'Sing the Gloria'
  },
  'responsorial psalm': {
    title: 'Collect, First Reading & Psalm',
    cues: [
      { id: 'psalm-collect', priest: 'Let us pray... God, for ever and ever.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'psalm-0', priest: '(1st Reading) The Word of the Lord.', response: 'Thanks be to God.' }
    ],
    sing: 'Sing the Responsorial Psalm'
  },
  'gospel acclamation': {
    title: 'Second Reading & Alleluia',
    cues: [
      { id: 'gospel-0', priest: '(2nd Reading) The Word of the Lord.', chords: '        D     G          D', response: 'Thanks be to God.' }
    ],
    sing: 'Sing the Alleluia / Gospel Acclamation'
  },
  'offertory': {
    title: 'Preparation of the Gifts (Offertory)',
    cues: [
      { id: 'offertory-0', priest: 'Pray, brethren, that my sacrifice and yours may be acceptable to God, the almighty Father.' }
    ],
    sing: 'Sing the Offertory Song'
  },
  'sanctus': {
    title: 'Holy, Holy, Holy (Sanctus)',
    cues: [
      { id: 'sanctus-0', priest: 'And so, with Angels and Archangels... we sing the hymn of your glory, as without end we acclaim:' }
    ],
    sing: 'Sing the Sanctus / Holy'
  },
  'memorial acclamation': {
    title: 'Memorial Acclamation',
    cues: [
      { id: 'memorial-0', priest: 'The mystery of faith.' }
    ],
    sing: 'Sing the Memorial Acclamation'
  },
  'great amen': {
    title: 'Doxology & Great Amen',
    cues: [
      { id: 'amen-0', priest: 'Through him, and with him, and in him, O God, almighty Father, in the unity of the Holy Spirit, all glory and honor is yours, for ever and ever.' }
    ],
    sing: 'Sing the Great Amen'
  },
  'our father': {
    title: "The Lord's Prayer (Our Father)",
    cues: [
      { id: 'ourfather-0', priest: "At the Savior's command and formed by divine teaching, we dare to say:" }
    ],
    sing: 'Sing the Our Father',
    doxology: {
      priest: 'Deliver us, Lord, we pray, from every evil... as we await the blessed hope and the coming of our Savior, Jesus Christ.',
      sing: 'Sing the Doxology (For the Kingdom)'
    }
  },
  'lamb of god': {
    title: 'Sign of Peace & Lamb of God',
    cues: [
      { id: 'lamb-0', priest: 'Lord Jesus Christ, who said to your Apostles: "Peace I leave you, my peace I give you..." Who live and reign for ever and ever.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'lamb-1', priest: 'The peace of the Lord be with you always.', chords: '        D     G      A    D', response: 'And with your spirit.' },
      { id: 'lamb-2', priest: 'Let us offer each other the sign of peace.' }
    ],
    sing: 'Sing the Lamb of God'
  },
  'communion': {
    title: 'Holy Communion',
    cues: [
      { id: 'comm-0', priest: 'Behold the Lamb of God, behold him who takes away the sins of the world. Blessed are those called to the supper of the Lamb.', response: 'Lord, I am not worthy that you should enter under my roof, but only say the word and my soul shall be healed.' },
      { id: 'comm-1', priest: 'The Body of Christ.', chords: '        D     G  D', response: 'Amen.' }
    ],
    sing: 'Sing the Communion Song'
  },
  'recessional': {
    title: 'Concluding Rites (Recessional)',
    cues: [
      { id: 'rec-0', priest: 'Let us pray... through Christ our Lord.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'rec-1', priest: 'The Lord be with you.', chords: '        D     G      A    D', response: 'And with your spirit.' },
      { id: 'rec-2', priest: 'May almighty God bless you, the Father, and the Son, and the Holy Spirit.', chords: '        D     G  D', response: 'Amen.' },
      { id: 'rec-3', priest: 'Go in peace.', chords: '        D     G          D', response: 'Thanks be to God.' }
    ],
    sing: 'Sing the Recessional Song'
  },
  'entrance': {
    title: 'Entrance Hymn',
    cues: [
      { id: 'ent-0', priest: 'Bell Rings / Please all stand for the Entrance Hymn' }
    ],
    sing: 'Sing the Entrance Hymn'
  }
};

function findMassPartCue(name){
  if(!name) return null;
  const key = getMassPartCueKey(name);
  // (2026-07-13) check saved custom English cue before default MASS_PART_CUES_EN; prev: ignored edits
  if(getMassLang() === 'english'){
    if(state.customCues && state.customCues['en:' + key]) return state.customCues['en:' + key];
    if(MASS_PART_CUES_EN[key]) return MASS_PART_CUES_EN[key];
  }
  let res = null;
  if(state.customCues && state.customCues[key]) res = state.customCues[key];
  else if(MASS_PART_CUES[key]) res = MASS_PART_CUES[key];
  if(key === 'responsorial psalm' && res) ensureCollectInPsalmCue(res);
  return res;
}

// (2026-07-13) sync cue editor draft from modal input values; prev: none
function syncCueDraftFromModal(draft){
  if(!draft) return;
  const titleEl = document.getElementById('cue-edit-title');
  if(titleEl) draft.title = titleEl.value.trim();
  const priestInputs = document.querySelectorAll('.cue-input-priest');
  const chordInputs = document.querySelectorAll('.cue-input-chords');
  const respInputs = document.querySelectorAll('.cue-input-response');
  priestInputs.forEach(pIn=>{
    const i = parseInt(pIn.dataset.idx, 10);
    if(draft.cues && draft.cues[i]){
      draft.cues[i].priest = pIn.value;
    }
  });
  chordInputs.forEach(cIn=>{
    const i = parseInt(cIn.dataset.idx, 10);
    if(draft.cues && draft.cues[i]){
      draft.cues[i].chords = cIn.value;
    }
  });
  respInputs.forEach(rIn=>{
    const i = parseInt(rIn.dataset.idx, 10);
    if(draft.cues && draft.cues[i]){
      draft.cues[i].response = rIn.value;
    }
  });
  const postPriest = document.getElementById('cue-input-post-priest');
  if(postPriest && draft.postPrayer){
    draft.postPrayer.priest = postPriest.value;
    const postChords = document.getElementById('cue-input-post-chords');
    if(postChords) draft.postPrayer.chords = postChords.value;
    const postResp = document.getElementById('cue-input-post-response');
    if(postResp) draft.postPrayer.response = postResp.value;
  }
}

// (2026-07-13) open liturgical cue editor for mass part; prev: none
function openCueEditor(targetMassPart){
  const mp = targetMassPart || state.filterMassPart || (currentSong()?.massParts?.[0]) || 'Kyrie';
  const key = getMassPartCueKey(mp);
  const base = findMassPartCue(key) || MASS_PART_CUES[key] || MASS_PART_CUES['kyrie'];
  const draft = JSON.parse(JSON.stringify(base));
  if(!draft.cues) draft.cues = [];
  state.modal = {
    type: 'edit-cue',
    massPartKey: key,
    massPartName: mp,
    cueDraft: draft,
    openedAt: performance.now()
  };
  if(state.view === 'list') renderListView();
  else if(state.view === 'viewer') renderViewer();
  else render();
}

/* ============================================================
   APP STATE
   ============================================================ */
const state = {
  view: 'list', // list | viewer | editor | auth | settings
  theme: (typeof localStorage !== 'undefined' && localStorage.getItem('cbp_theme')) || 'dark',
  skippedAuth: false,
  songs: [],
  // (2026-07-13) empty default categories & add profileMenuOpen; prev: ['Uncategorized']
  // (2026-07-13) trash bin state to restore deleted items; prev: none
  trash: [],
  categories: [],
  folderColors: {},
  showChipColorPicker: false,
  listEditMode: false,
  checkedSongIds: [],
  profileMenuOpen: false,
  massParts: DEFAULT_MASS_PARTS.slice(),
  // (2026-07-13) default loading to false for instant view; prev: loading: true
  loading: false,
  authChecked: false,
  search: '',
  searchActive: false,
  // (2026-07-13) default sortBy to massflow order; prev: sortBy: 'title'
  sortBy: 'massflow',
  // (2026-07-13) custom cues state synced with Firestore; prev: none
  customCues: {},
  // (2026-07-13) separate Personal/Non-Mass library mode, folders & artists; prev: mass only
  libraryMode: (function(){ try{ return localStorage.getItem('ui:libraryMode') === 'personal' ? 'personal' : 'mass'; }catch(e){ return 'mass'; } })(),
  personalCategories: (function(){ try{ const r = localStorage.getItem('meta:personalCategories'); const a = r ? JSON.parse(r) : null; return (Array.isArray(a) && a.length) ? a : ['Pop', 'OPM', 'Acoustic']; }catch(e){ return ['Pop', 'OPM', 'Acoustic']; } })(),
  savedPersonalArtists: (function(){ try{ const r = localStorage.getItem('meta:personalArtists'); const a = r ? JSON.parse(r) : null; return Array.isArray(a) ? a : []; }catch(e){ return []; } })(),
  filterCat: 'All',
  filterMassPart: null, // when set, list view is browsing by mass part instead of folder
  // (2026-07-13) add filterSetlistId for active setlist view; prev: none
  filterSetlistId: null,
  // (2026-07-13) add filterFlag & filterArtist for browse modes; prev: flag only
  filterFlag: null,
  filterArtist: null,
  // (2026-07-13) add favOnly filter state; prev: none
  favOnly: false,
  // (2026-07-13) preserve list-wrap scroll position across views; prev: none
  lastListScroll: 0,
  // (2026-07-13) persistent sidebar state in landscape; prev: drawer only
  sidebarOpen: false,
  // (2026-07-13) persistent landscape folder viewer sidebar state; prev: none
  sidebarCollapsed: (function(){ try{ return localStorage.getItem('cbp_sidebar_collapsed') === 'true'; }catch(e){ return false; } })(),
  viewerSidebarCollapsed: (function(){ try{ return localStorage.getItem('cbp_viewer_sidebar_collapsed') === 'true'; }catch(e){ return false; } })(),
  // (2026-07-13) persistent sticky piano visibility state; prev: none
  showStickyPiano: (function(){ try{ return localStorage.getItem('ui:showStickyPiano') === '1'; }catch(e){ return false; } })(),
  // (2026-07-13) sticky tray mode, follow/pads & tap action; prev: piano only
  stickyTrayMode: (function(){ try{ return localStorage.getItem('ui:stickyTrayMode') === 'chords' ? 'chords' : 'piano'; }catch(e){ return 'piano'; } })(),
  chordPlayerView: (function(){ try{ return localStorage.getItem('ui:chordPlayerView') === 'pads' ? 'pads' : 'follow'; }catch(e){ return 'follow'; } })(),
  chordTapAction: (function(){ try{ return localStorage.getItem('ui:chordTapAction') === 'diagram' ? 'diagram' : 'play'; }catch(e){ return 'play'; } })(),
  chordFollowIndex: 0,
  // (2026-07-13) persist per-song chord follow index across song switches; prev: reset -1
  chordFollowPositions: (function(){ try{ const r = localStorage.getItem('ui:chordFollowPositions'); const o = r ? JSON.parse(r) : {}; return (o && typeof o === 'object') ? o : {}; }catch(e){ return {}; } })(),
  currentId: null,
  editingDraft: null,
  // (2026-07-13) track editor source view to return correctly; prev: forced viewer
  editorCameFrom: 'list',
  // (2026-07-13) default autoscroll to on; prev: autoscroll: false
  autoscroll: true,
  metronomeOn: false,
  // (2026-07-13) add viewer display mode & ppt theme state; prev: chords only
  viewerDisplayMode: 'chords',
  pptReturnMode: 'chords',
  pptTheme: (function(){ try{ return localStorage.getItem('cbp_ppt_theme') || 'dark'; }catch(e){ return 'dark'; } })(),
  // (2026-07-13) default PPT to 2L & load per-mode zooms; prev: local lines
  pptLinesPerSlide: 2,
  pptZooms: (function(){ try{ const raw = localStorage.getItem('meta:pptZooms'); const parsed = raw ? JSON.parse(raw) : {}; return (parsed && typeof parsed === 'object') ? parsed : {}; }catch(e){ return {}; } })(),
  pptSlideIndex: 0,
  pptAutoNext: false,
  // (2026-07-13) float 0.5s auto-next speed & keep float pill off by default; prev: int & persisted on
  pptAutoSecPerLine: (function(){ try{ const v = parseFloat(localStorage.getItem('ui:pptAutoSecPerLine')); return (!isNaN(v) && v >= 1.5 && v <= 12) ? Math.round(v * 2) / 2 : 4; }catch(e){ return 4; } })(),
  pptFloatNav: false,
  // (2026-07-13) state for Psalm slots and split panel; prev: none
  psalmActiveSlot: 0,
  psalmMiniSlideIndex: 0,
  psalmEditing: false,
  // (2026-07-13) add viewer cue card and mass part selection state; prev: none
  selectedViewerMassPart: null,
  hideCueCard: false,
  hideDoxology: false,
  hideOptionalCommunionLit: false,
  modal: null,
  longPressTimer: null,
  setlists: [],
  currentSetlistId: null,
  editingSetlistDraft: null,
  cameFromSetlistId: null // when set, the song viewer's back button returns to this setlist instead of the main list
};

// (2026-07-13) cohesive slate atmospheric theme palette; prev: jet black
const FOLDER_THEMES = {
  gold:   { key:'gold',   label:'Gold',   swatch:'#e5a95d', bg:'#110e0a', elev:'#1a1611', elev2:'#262018', elev3:'#332b21', line:'#3d3428', accent:'#e5a95d', dim:'rgba(229,169,93,0.16)' },
  green:  { key:'green',  label:'Green',  swatch:'#66ba88', bg:'#0a110d', elev:'#101a14', elev2:'#17261d', elev3:'#1f3327', line:'#273f31', accent:'#66ba88', dim:'rgba(102,186,136,0.16)' },
  purple: { key:'purple', label:'Purple', swatch:'#a889e4', bg:'#0f0c18', elev:'#171324', elev2:'#211b33', elev3:'#2c2444', line:'#372e54', accent:'#a889e4', dim:'rgba(168,137,228,0.16)' },
  blue:   { key:'blue',   label:'Blue',   swatch:'#5ca2f0', bg:'#0b101a', elev:'#111827', elev2:'#182234', elev3:'#202c44', line:'#223048', accent:'#5ca2f0', dim:'rgba(92,162,240,0.16)' },
  red:    { key:'red',    label:'Red',    swatch:'#d9727d', bg:'#130b0d', elev:'#1c1013', elev2:'#28171b', elev3:'#351e24', line:'#42262d', accent:'#d9727d', dim:'rgba(217,114,125,0.16)' },
  white:  { key:'white',  label:'White',  swatch:'#c5cee0', bg:'#0d1017', elev:'#141923', elev2:'#1c2331', elev3:'#252e3f', line:'#2f3a4e', accent:'#c5cee0', dim:'rgba(197,206,224,0.15)' },
  pink:   { key:'pink',   label:'Pink',   swatch:'#d67ea7', bg:'#130b12', elev:'#1c101b', elev2:'#281726', elev3:'#351f33', line:'#42263f', accent:'#d67ea7', dim:'rgba(214,126,167,0.16)' },
  yellow: { key:'yellow', label:'Yellow', swatch:'#dec66a', bg:'#111009', elev:'#1a180f', elev2:'#262316', elev3:'#332f1e', line:'#3d3824', accent:'#dec66a', dim:'rgba(222,198,106,0.16)' }
};

function getFolderTheme(catName){
  const key = (state.folderColors && state.folderColors[catName]) || 'gold';
  return FOLDER_THEMES[key] || FOLDER_THEMES.gold;
}

// (2026-07-13) theme switching & light mode variable mapping; prev: dark-only
function setTheme(newTheme) {
  state.theme = newTheme === 'light' ? 'light' : 'dark';
  try { localStorage.setItem('cbp_theme', state.theme); } catch (e) {}
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('theme-light', state.theme === 'light');
  }
  applyFolderTheme(state.filterCat);
}

try {
  const initSavedTheme = (typeof localStorage !== 'undefined' && localStorage.getItem('cbp_theme')) || 'dark';
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('theme-light', initSavedTheme === 'light');
  }
} catch (e) {}

// (2026-07-13) apply active setlist color with string id; prev: s.id===filterId
function applyFolderTheme(catName){
  const activeSl = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
  const t = activeSl ? (FOLDER_THEMES[activeSl.color || 'purple'] || FOLDER_THEMES.purple) : getFolderTheme(catName || state.filterCat || 'All');
  const root = document.documentElement;
  if(!root) return;
  if(state.theme === 'light'){
    root.style.setProperty('--bg', '#f6f8fa');
    root.style.setProperty('--bg-elev', '#ffffff');
    root.style.setProperty('--bg-elev2', '#edf2f7');
    root.style.setProperty('--bg-elev3', '#e2e8f0');
    root.style.setProperty('--line', '#cbd5e1');
    root.style.setProperty('--text', '#0f172a');
    root.style.setProperty('--text-dim', '#64748b');
    root.style.setProperty('--chord', '#b45309');
    root.style.setProperty('--chord-dim', 'rgba(180, 83, 9, 0.14)');
  } else {
    root.style.setProperty('--bg', t.bg);
    root.style.setProperty('--bg-elev', t.elev);
    root.style.setProperty('--bg-elev2', t.elev2);
    root.style.setProperty('--bg-elev3', t.elev3);
    root.style.setProperty('--line', t.line);
    root.style.setProperty('--text', '#edf2f7');
    root.style.setProperty('--text-dim', '#8b9cb0');
    root.style.setProperty('--chord', '#ffd23f');
    root.style.setProperty('--chord-dim', 'rgba(255,210,63,0.18)');
  }
  root.style.setProperty('--accent', t.accent);
  root.style.setProperty('--accent-dim', t.dim);
  // (2026-07-13) restore muted theme tokens & shadows; prev: vivid tokens
  root.style.setProperty('--accent-shadow', t.accent ? (t.accent + '70') : 'rgba(255,140,0,.45)');
}

// (2026-07-13) block image drag and non-input text drag globally; prev: none
if(typeof document !== 'undefined'){
  document.addEventListener('dragstart', e=>{
    if(e.target && (e.target.tagName==='IMG' || !e.target.closest('[data-draggable-row]'))) e.preventDefault();
  });
}

// (2026-07-13) hydrate local cache immediately for 0ms startup; prev: loading true wait
try{
  const rawFc = localStorage.getItem('meta:folderColors');
  if(rawFc) state.folderColors = JSON.parse(rawFc) || {};
  applyFolderTheme(state.filterCat);
  const initCached = [];
  for(let i=0; i<localStorage.length; i++){
    const k = localStorage.key(i);
    if(k && k.startsWith('song:')){
      const v = localStorage.getItem(k);
      if(v) try{ initCached.push(JSON.parse(v)); }catch(e){}
    }
  }
  if(initCached.length > 0){
    state.songs = initCached.map(normalizeSong);
    state.loading = false;
  }
}catch(e){}

let scrollTimer = null;
let metroCtx = null, metroTimer = null, metroBeat = 0;
let resumeScrollTimer = null;

function normalizeSong(song){
  if(!song.categories){
    song.categories = song.category ? [song.category] : [];
    delete song.category;
  }
  if(!song.massParts) song.massParts = [];
  if(!song.timeSig) song.timeSig = '4/4';
  if(song.viewerFontSize===undefined) song.viewerFontSize = 15;
  if(song.viewerScrollSpeed===undefined) song.viewerScrollSpeed = 30;
  if(song.referenceUrl===undefined) song.referenceUrl = '';
  if(song.importedGuid===undefined) song.importedGuid = null;
  if(!Array.isArray(song.excludedFolders)) song.excludedFolders = [];
  // (2026-07-13) preserve transpose, introMelodyCollapsed & hideCueCard; prev: omitted
  if(song.transposeOffset===undefined || song.transposeOffset===null) song.transposeOffset = 0;
  if(song.introMelodyCollapsed===undefined) song.introMelodyCollapsed = false;
  if(song.hideCueCard===undefined) song.hideCueCard = false;
  // (2026-07-13) preserve explicit flag & clean leading digits; prev: reset none
  if(song.title){
    if(song.flag === undefined || song.flag === null || song.flag === ''){
      const detectedFlag = getSongFlag(song);
      song.flag = detectedFlag ? detectedFlag.key : 'none';
    }
    const cleanedTitle = cleanSongTitleForDisplay(song.title);
    if(cleanedTitle && cleanedTitle !== song.title){
      song.title = cleanedTitle;
      song._titleCleanedMigrated = true;
    }
  }
  if(song.body){
    const nextBody = normalizeBodyChordLines(song.body);
    if(nextBody !== song.body){
      song.body = nextBody;
      song._chordPrefixMigrated = true;
    }
  }
  // (2026-07-13) auto-detect key from chord body when empty; prev: unset key
  if((!song.key || !song.key.trim() || song.key.trim() === '—') && song.body){
    const detectedKey = detectKeyFromBody(song.body);
    if(detectedKey){
      song.key = detectedKey;
      song._keyDetectedMigrated = true;
    }
  }
  // (2026-07-13) auto-assign verified composer to song; prev: unverified or unknown
  const detectedArtist = inferSongArtist(song.title, song.body);
  if(detectedArtist && (!song.artist || song.artist.trim() === '' || song.artist.trim().toLowerCase() === 'unknown' || song.artist !== detectedArtist)){
    song.artist = detectedArtist;
    song._artistMigrated = true;
  }
  // (2026-07-13) strip chords, keys & piano cues in memory for allseasonschoir; prev: raw song
  if(isPptOnlyUser()){
    if(song.body){
      song.body = String(song.body).split('\n').filter(ln => {
        const c = classifyLine(ln);
        return c !== 'chords' && c !== 'melody' && c !== 'bracket';
      }).map(ln => ln.replace(/\[(?:[A-G](?:#|b)?(?:maj|min|m|dim|aug|sus|add)?[0-9]*(?:\/[A-G](?:#|b)?)?)\]/g, '')).join('\n');
    }
    song.key = '';
    song.capo = 0;
    song.transposeOffset = 0;
    song.style = '';
    song.instrument = '';
    song.introMelody = '';
    song.customCue = '';
  }
  return song;
}

// (2026-07-13) persist migrated title cleanup and chord prefix fixes; prev: chord only
// (2026-07-13) persist migrated title, key & chord fixes; prev: chord/title only
async function persistMigratedChordSongs(){
  for(const s of state.songs){
    if(s && (s._chordPrefixMigrated || s._titleCleanedMigrated || s._keyDetectedMigrated || s._artistMigrated)){
      delete s._chordPrefixMigrated;
      delete s._titleCleanedMigrated;
      delete s._keyDetectedMigrated;
      delete s._artistMigrated;
      try{ await Store.saveSong(s); }catch(e){}
    }
  }
}

// (2026-07-13) read cached meta and songs from LocalAdapter; prev: Store network
// (2026-07-13) migrate Great Amen mass part & reclassify hymns; prev: in Other
function ensureGreatAmenMigration(){
  try{
    let partsChanged = false;
    if(!Array.isArray(state.massParts) || state.massParts.length === 0){
      state.massParts = DEFAULT_MASS_PARTS.slice();
      partsChanged = true;
    }
    // (2026-07-13) ensure standard mass parts in massParts array; prev: great amen
    DEFAULT_MASS_PARTS.forEach(p => {
      if(!state.massParts.includes(p)){
        state.massParts.push(p);
        partsChanged = true;
      }
    });
    if(partsChanged){
      LocalAdapter.set('meta:massparts', JSON.stringify(state.massParts));
      Store.saveMassParts(state.massParts).catch(()=>{});
    }
    if(Array.isArray(state.songs)){
      state.songs.forEach(s => {
        if(!s || !s.title) return;
        const isAmen = /\b(great\s+amen|dako\s+nga\s+amen|pinaagi\s+kaniya)\b/i.test(s.title) ||
          (/\bamen\b/i.test(s.title) && !/\b(mag-?ampo|pasiuna)\b/i.test(s.title));
        if(isAmen){
          const curParts = Array.isArray(s.massParts) ? s.massParts : [];
          if(!curParts.includes('Great Amen') || curParts.includes('Other')){
            s.massParts = curParts.filter(p => p !== 'Other');
            if(!s.massParts.includes('Great Amen')) s.massParts.push('Great Amen');
            Store.saveSong(s).catch(()=>{});
          }
        }
      });
    }
  }catch(e){}
}

async function loadAll(){
  try{
    const cachedItems = await LocalAdapter.getAll('song:');
    const cachedCats = await LocalAdapter.get('meta:categories');
    const cachedColors = await LocalAdapter.get('meta:folderColors');
    const cachedChords = await LocalAdapter.get('meta:cueChordsV2');
    const cachedParts = await LocalAdapter.get('meta:massparts');
    const cachedTrash = await LocalAdapter.get('meta:trash');
    const cachedSetlists = await LocalAdapter.getAll('setlist:');
    // (2026-07-13) load cached trash items on boot; prev: none
    if(cachedTrash){
      try{ state.trash = JSON.parse(cachedTrash.value) || []; }catch(e){}
    }
    if(cachedCats){
      try{ state.categories = JSON.parse(cachedCats.value) || []; }catch(e){}
    }
    if(cachedColors){
      try{ state.folderColors = JSON.parse(cachedColors.value) || {}; }catch(e){}
    }
    if(cachedChords){
      try{ state.cueChords = JSON.parse(cachedChords.value) || {}; }catch(e){}
    }
    if(cachedParts){
      try{ state.massParts = JSON.parse(cachedParts.value) || DEFAULT_MASS_PARTS.slice(); }catch(e){}
    }
    applyFolderTheme(state.filterCat);
    if(cachedSetlists && cachedSetlists.length > 0){
      // (2026-07-13) keep setlists empty for PPT-only choir account; prev: loaded cache
      state.setlists = isPptOnlyUser() ? [] : cachedSetlists.map(it=>{
        try{ return normalizeSetlist(JSON.parse(it.value)); }catch(e){ return null; }
      }).filter(Boolean);
      // (2026-07-13) apply cached custom setlist order; prev: unordered
      try{
        const cachedOrder = await LocalAdapter.get('meta:setlistOrder');
        if(cachedOrder && cachedOrder.value){
          const order = JSON.parse(cachedOrder.value);
          if(Array.isArray(order)){
            state.setlists.sort((a,b)=>{
              const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
              if(ia !== -1 && ib !== -1) return ia - ib;
              if(ia !== -1) return -1;
              if(ib !== -1) return 1;
              return 0;
            });
          }
        }
      }catch(e){}
    }
    if(cachedItems && cachedItems.length > 0){
      state.songs = cachedItems.map(it=>{
        try{ return normalizeSong(JSON.parse(it.value)); }catch(e){ return null; }
      }).filter(Boolean);
      // (2026-07-13) preserve user categories on load; prev: auto-assigned by title
      persistMigratedChordSongs();
      ensureGreatAmenMigration();
      state.loading = false;
      render();
    } else if(state.categories.length > 0){
      state.loading = false;
      render();
    } else {
      state.loading = true; render();
    }
  }catch(e){ state.loading = true; render(); }

  // (2026-07-13) flush offline queue & keep dirty local songs; prev: overwrite
  try{
    if(typeof navigator !== 'undefined' && navigator.onLine === false) return;
    await flushOfflineDirtyQueue();
    const lastSync = getLastSyncAt();
    if(lastSync > 0 && state.songs && state.songs.length > 0 && FirestoreAdapter.getUpdatedSince){
      // (2026-07-13) apply full delta docs + dedupe & only advance lastSync on server response; prev: songs/setlists only
      const updatedDocs = await FirestoreAdapter.getUpdatedSince(lastSync);
      if(Array.isArray(updatedDocs)){
        const dirty = applyCloudDeltaDocs(updatedDocs);
        setLastSyncAt(Date.now());
        if(dirty) render();
      }
      // (2026-07-13) run bundled GSMA sync even on fast incremental load; prev: skipped
      syncBundledGSMA();
      return;
    }
    // (2026-07-13) extend cloud data fetch timeout to 8000ms; prev: 2500ms timeout
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000));
    // (2026-07-13) hydrate entire account in 1 single Firestore read instead of 12 reads; prev: 12 parallel reads
    let rawSongs, cats, parts, rawSetlists, fColors, cChords, remoteTrash, cCues, remoteArtists, remotePptZooms;
    if(adapter === FirestoreAdapter && FirestoreAdapter.getAllDocsOnce){
      const allMap = await Promise.race([FirestoreAdapter.getAllDocsOnce(), timeout]);
      if(!allMap) throw new Error('cloud_fetch_failed');
      const parseDoc = (k, fb)=>{ try{ return allMap[k] ? JSON.parse(allMap[k]) : fb; }catch(e){ return fb; } };
      rawSongs = Object.keys(allMap).filter(k=>k.startsWith('song:')).map(k=>parseDoc(k, null)).filter(Boolean);
      rawSetlists = Object.keys(allMap).filter(k=>k.startsWith('setlist:')).map(k=>parseDoc(k, null)).filter(Boolean);
      cats = parseDoc('meta:categories', []);
      parts = parseDoc('meta:massparts', []);
      fColors = parseDoc('meta:folderColors', {});
      cChords = parseDoc('meta:cueChordsV2', null) || parseDoc('meta:cueChords', {});
      remoteTrash = parseDoc('meta:trash', []);
      cCues = parseDoc('meta:customCues', {});
      remoteArtists = parseDoc('meta:artists', []);
      remotePptZooms = parseDoc('meta:pptZooms', {});
      const remotePptLogos = parseDoc('meta:pptLogos', null);
      if(remotePptLogos && typeof remotePptLogos === 'object'){
        state.pptLogos = normalizePptLogosState(remotePptLogos);
        LocalAdapter.set('meta:pptLogos', JSON.stringify(state.pptLogos));
      }
      const pc = parseDoc('meta:personalCategories', null);
      if(Array.isArray(pc) && pc.length > 0) state.personalCategories = pc;
      const pa = parseDoc('meta:personalArtists', null);
      if(Array.isArray(pa)) state.savedPersonalArtists = pa;
    } else {
      const dataFetch = Promise.all([
        Store.getAllSongs(),
        Store.getCategories(),
        Store.getMassParts(),
        Store.getAllSetlists(),
        Store.getFolderColors(),
        Store.getCueChords(),
        Store.getTrash(),
        Store.getCustomCues(),
        Store.getArtists(),
        Store.getPptZooms()
      ]);
      [rawSongs, cats, parts, rawSetlists, fColors, cChords, remoteTrash, cCues, remoteArtists, remotePptZooms] = await Promise.race([dataFetch, timeout]);
    }
    if(remotePptZooms && typeof remotePptZooms === 'object' && Object.keys(remotePptZooms).length > 0){
      state.pptZooms = Object.assign({}, state.pptZooms || {}, remotePptZooms);
      LocalAdapter.set('meta:pptZooms', JSON.stringify(state.pptZooms));
    }
    if(Array.isArray(remoteTrash)) state.trash = remoteTrash;
    if(Array.isArray(remoteArtists)){
      state.savedArtists = remoteArtists;
      LocalAdapter.set('meta:artists', JSON.stringify(remoteArtists));
    }
    setLastSyncAt(Date.now());
    if(rawSongs && rawSongs.length > 0){
      state.songs = rawSongs.map(normalizeSong);
      persistMigratedChordSongs();
      // (2026-07-13) update local cache with authenticated user cloud songs; prev: left stale
      try{
        const staleSongKeys = [];
        for(let i=0; i<localStorage.length; i++){
          const k = localStorage.key(i);
          if(k && k.startsWith('song:')) staleSongKeys.push(k);
        }
        staleSongKeys.forEach(k => localStorage.removeItem(k));
        state.songs.forEach(s => LocalAdapter.save('song:' + s.id, s));
      }catch(e){}
    } else if(firebaseUser){
      state.songs = [];
      try{
        const staleSongKeys = [];
        for(let i=0; i<localStorage.length; i++){
          const k = localStorage.key(i);
          if(k && k.startsWith('song:')) staleSongKeys.push(k);
        }
        staleSongKeys.forEach(k => localStorage.removeItem(k));
      }catch(e){}
    }
    // (2026-07-13) sync liturgical dialogue sections & metadata; prev: add if missing
    syncLiturgicalDialogues(true);
    if(cats){ state.categories = cats; LocalAdapter.set('meta:categories', JSON.stringify(cats)); }
    if(parts){ state.massParts = parts; LocalAdapter.set('meta:massparts', JSON.stringify(parts)); }
    if(fColors){ state.folderColors = fColors; LocalAdapter.set('meta:folderColors', JSON.stringify(fColors)); }
    if(cChords){ state.cueChords = cChords; LocalAdapter.set('meta:cueChordsV2', JSON.stringify(cChords)); }
    if(cCues){
      state.customCues = cCues;
      let dirtyCustom = false;
      if(state.customCues['lambofgod'] && state.customCues['lambofgod'].communionInvite){
        delete state.customCues['lambofgod'].communionInvite;
        dirtyCustom = true;
      }
      if(state.customCues['lamb of god'] && state.customCues['lamb of god'].communionInvite){
        delete state.customCues['lamb of god'].communionInvite;
        dirtyCustom = true;
      }
      if(state.customCues['communion'] && state.customCues['communion'].postPrayer){
        delete state.customCues['communion'].postPrayer;
        dirtyCustom = true;
      }
      // (2026-07-13) clean gloria postPrayer & ensure psalm-collect; prev: separate prayer
      if(state.customCues['gloria'] && state.customCues['gloria'].postPrayer){
        delete state.customCues['gloria'].postPrayer;
        dirtyCustom = true;
      }
      if(state.customCues['responsorial psalm']){
        ensureCollectInPsalmCue(state.customCues['responsorial psalm']);
        dirtyCustom = true;
      }
      LocalAdapter.set('meta:customCues', JSON.stringify(state.customCues));
      if(dirtyCustom) Store.saveCustomCues(state.customCues).catch(()=>{});
    }
    applyFolderTheme(state.filterCat);
    // (2026-07-13) exclude setlists/songlists for PPT-only choir account; prev: loaded all
    if(isPptOnlyUser()){
      state.setlists = [];
    } else if(rawSetlists){
      state.setlists = rawSetlists.map(normalizeSetlist);
      // (2026-07-13) apply remote custom setlist order; prev: unordered
      try{
        const order = await Store.getSetlistOrder();
        if(order && Array.isArray(order)){
          state.setlists.sort((a,b)=>{
            const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
            if(ia !== -1 && ib !== -1) return ia - ib;
            if(ia !== -1) return -1;
            if(ib !== -1) return 1;
            return 0;
          });
        }
      }catch(e){}
    }
    ensureGreatAmenMigration();
  }catch(err){
    console.warn('Network sync timed out or offline, using local data');
  }

    state.loading = false;
    render();
    syncBundledGSMA();
  }

function normalizeSetlist(sl){
  if(!Array.isArray(sl.items)) sl.items = [];
  if(sl.isTemplate===undefined) sl.isTemplate = !sl.date;
  if(sl.date===undefined) sl.date = null;
  if(sl.basedOnTemplateId===undefined) sl.basedOnTemplateId = null;
  return sl;
}

// (2026-07-13) synchronously hydrate state from local storage; prev: none
// (2026-07-13) match folder names and keywords inside song titles; prev: none
function matchFoldersFromTitle(title, categories){
  if(!title) return [];
  const t = title.toLowerCase();
  const matched = [];
  for(const c of (categories || [])){
    const cleanCat = c.trim();
    if(!cleanCat) continue;
    const candidates = [cleanCat];
    const stripped = cleanCat.replace(/\s+songs?$/i, '').trim();
    if(stripped && stripped !== cleanCat) candidates.push(stripped);
    if(stripped.toLowerCase() === 'lent') candidates.push('lenten');

    for(const cand of candidates){
      if(cand.length < 3) continue;
      const escaped = cand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('\\b' + escaped + '\\b', 'i');
      if(re.test(t)){
        matched.push(c);
        break;
      }
    }
  }
  return matched;
}

// (2026-07-13) auto-assign matching folders to a song based on its title; prev: none
function autoAssignFoldersByTitle(song, categories){
  if(!song || !song.title) return false;
  const cats = categories || state.categories || [];
  if(!cats.length) return false;
  if(!Array.isArray(song.categories)) song.categories = [];
  const matched = matchFoldersFromTitle(song.title, cats);
  let changed = false;
  for(const c of matched){
    if(!song.categories.includes(c)){
      song.categories.push(c);
      changed = true;
    }
  }
  return changed;
}

// (2026-07-13) bulk auto-assign all songs to matching folders by title; prev: none
async function autoOrganizeAllSongsByTitle(){
  let count = 0;
  for(const song of state.songs){
    if(autoAssignFoldersByTitle(song, state.categories)){
      count++;
      await Store.saveSong(song);
    }
  }
  if(count > 0){
    showToast(`Auto-filed ${count} song(s) into matching folders`);
    render();
  } else {
    showToast('All songs already sorted into matching folders');
  }
  return count;
}

function hydrateInitialState(){
  try{
    const cachedCats = localStorage.getItem('meta:categories');
    if(cachedCats){
      const parsed = JSON.parse(cachedCats);
      if(Array.isArray(parsed) && parsed.length > 0) state.categories = parsed;
    }
    const cachedColors = localStorage.getItem('meta:folderColors');
    if(cachedColors){
      const parsed = JSON.parse(cachedColors);
      if(parsed && typeof parsed === 'object') state.folderColors = parsed;
    }
    const cachedParts = localStorage.getItem('meta:massparts');
    if(cachedParts){
      const parsed = JSON.parse(cachedParts);
      if(Array.isArray(parsed) && parsed.length > 0) state.massParts = parsed;
    }
    const cachedChords = localStorage.getItem('meta:cueChordsV2') || localStorage.getItem('meta:cueChords');
    if(cachedChords){
      const parsed = JSON.parse(cachedChords);
      if(parsed && typeof parsed === 'object') state.cueChords = parsed;
    }
    // (2026-07-13) synchronously hydrate customCues from cache; prev: none
    const cachedCues = localStorage.getItem('meta:customCues');
    if(cachedCues){
      try{
        const parsed = JSON.parse(cachedCues);
        if(parsed && typeof parsed === 'object'){
          state.customCues = parsed;
          if(state.customCues['lambofgod']) delete state.customCues['lambofgod'].communionInvite;
          if(state.customCues['lamb of god']) delete state.customCues['lamb of god'].communionInvite;
          if(state.customCues['communion']) delete state.customCues['communion'].postPrayer;
          // (2026-07-13) clean cached gloria postPrayer & ensure psalm-collect; prev: separate
          if(state.customCues['gloria']) delete state.customCues['gloria'].postPrayer;
          if(state.customCues['responsorial psalm']) ensureCollectInPsalmCue(state.customCues['responsorial psalm']);
        }
      }catch(e){}
    }
    const savedFilter = localStorage.getItem('ui:filterCat');
    if(savedFilter && (savedFilter === 'All' || savedFilter === 'Favorites' || state.categories.includes(savedFilter))){
      state.filterCat = savedFilter;
    }
    const songs = [];
    const setlists = [];
    for(let i=0; i<localStorage.length; i++){
      const k = localStorage.key(i);
      if(!k) continue;
      if(k.startsWith('song:')){
        try{
          const s = JSON.parse(localStorage.getItem(k));
          if(s && s.id) songs.push(normalizeSong(s));
        }catch(e){}
      } else if(k.startsWith('setlist:')){
        try{
          const sl = JSON.parse(localStorage.getItem(k));
          if(sl && sl.id) setlists.push(normalizeSetlist(sl));
        }catch(e){}
      }
    }
    if(songs.length > 0) state.songs = songs;
    if(setlists.length > 0) state.setlists = setlists;
    applyFolderTheme(state.filterCat);
    // (2026-07-13) hydrate saved account artists & composers; prev: none
    const cachedArtists = localStorage.getItem('meta:artists');
    if(cachedArtists){
      try{
        const parsed = JSON.parse(cachedArtists);
        if(Array.isArray(parsed)) state.savedArtists = parsed;
      }catch(e){}
    }
  }catch(e){}
}
hydrateInitialState();

// (2026-07-13) separate Personal song artists from Mass composers; prev: mixed
// (2026-07-13) gate Personal Songs strictly to master accounts; prev: all users
function canAccessPersonalLibrary(){
  const em = (typeof firebaseUser !== 'undefined' && firebaseUser && firebaseUser.email) ? firebaseUser.email.toLowerCase().trim() : '';
  return em === 'johnpaulinso123@gmail.com' || em === 'johnpaulinso2317@gmail.com';
}
function isPersonalSong(s){ return !!(s && s.library === 'personal'); }
function getAllKnownPersonalArtists(){
  const set = new Set();
  (state.savedPersonalArtists || []).forEach(a => { if(a && a.trim()) set.add(a.trim()); });
  (state.songs || []).forEach(s => {
    if(!isPersonalSong(s)) return;
    const a = (s.artist || '').trim();
    if(a) set.add(a);
  });
  return Array.from(set).sort((a,b)=>a.localeCompare(b));
}
async function registerPersonalArtist(artist){
  if(!artist || !artist.trim()) return;
  const clean = artist.trim();
  if(!Array.isArray(state.savedPersonalArtists)) state.savedPersonalArtists = [];
  if(!state.savedPersonalArtists.some(a => a.toLowerCase() === clean.toLowerCase())){
    state.savedPersonalArtists.push(clean);
    state.savedPersonalArtists.sort((a,b)=>a.localeCompare(b));
    LocalAdapter.save('meta:personalArtists', state.savedPersonalArtists);
    Store.savePersonalArtists(state.savedPersonalArtists).catch(()=>{});
  }
}
function getAllKnownArtists(){
  const set = new Set();
  (state.savedArtists || []).forEach(a => { if(a && a.trim()) set.add(a.trim()); });
  (state.songs || []).forEach(s => {
    if(isPersonalSong(s)) return;
    const a = (s.artist || '').trim();
    if(a && !/misal\s*romano/i.test(a)) set.add(a);
  });
  KNOWN_HYMN_COMPOSERS.forEach(k => {
    if(k.composer && !/misal\s*romano|lectionary|liturgical/i.test(k.composer)){
      set.add(k.composer.trim());
    }
  });
  return Array.from(set).sort((a,b)=>a.localeCompare(b));
}

// (2026-07-13) save newly added composer/singer to database; prev: none
async function registerKnownArtist(artist){
  if(!artist || !artist.trim()) return;
  const clean = artist.trim();
  if(!state.savedArtists) state.savedArtists = [];
  if(!state.savedArtists.some(a => a.toLowerCase() === clean.toLowerCase())){
    state.savedArtists.push(clean);
    try{ LocalAdapter.set('meta:artists', JSON.stringify(state.savedArtists)); }catch(e){}
    await Store.saveArtists(state.savedArtists).catch(()=>{});
  }
}

// (2026-07-13) only protect built-in lit dialogues from delete; prev: all Misal Romano
function isUndeletableDialogue(s){
  if(!s) return false;
  const id = String(s.id || '');
  if(id === 'lit-ebanghelyo' || id === 'lit-preface') return true;
  const title = (s.title || '').trim().toLowerCase();
  return title.startsWith('ebanghelyo (gospel dialogue') || title.startsWith('pasiuna nga pag-ampo (preface dialogue');
}

// (2026-07-13) merge homily & creed into gospel dialogue; prev: separate songs
function getLiturgicalDialogueSongs(){
  return [
    {
      id: 'lit-ebanghelyo', title: 'Ebanghelyo (Gospel Dialogue & Acclamation)', artist: 'Misal Romano (Bisaya)', key: 'D', capo: 0, tempo: 75,
      timeSig: '4/4', style: 'Chant', instrument: 'Guitar / Vocal', categories: [],
      massParts: ['Gospel Acclamation'],
      sectionTitle: 'Ebanghelyo (Gospel) \u2022 After Gospel Acclamation',
      anchorPart: 'Gospel Acclamation', anchorPos: 'after', litVersion: 5,
      favorite: false, transposeOffset: 0, dateAdded: Date.now() - 6000,
      viewerFontSize: 15, viewerScrollSpeed: 30,
      body:
`(Pasiuna sa Ebanghelyo / Gospel Acclamation)
\u27a4 Priest: Ang Ginoo maanaa kaninyo.
>        D     G      A    D
\u2669 Response: Maanaa usab kanimo.

\u27a4 Priest: Ang Santos nga Ebanghelyo sumala ni San [N.].
>        D     G        A     D
\u2669 Response: Himayaon ikaw, O Ginoo.
------------------------------------
(Human sa Ebanghelyo / Conclusion)
\u27a4 Priest: Ang Ebanghelyo sa Ginoo.
>        D     G         A     D
\u2669 Response: Daygon ko ikaw, O Cristo.
------------------------------------
(Homily)

------------------------------------
(Kredo / Nagatoo Ako)
\u2669 Response: Nagatoo ako sa Dios, ang Amahan nga Makagagahum sa tanan, Magbubuhat sa langit ug sa yuta.

Ug kang Jesu-Cristo, Iyang Bugtong Anak, atong Ginoo; gipanamkon Siya sa lalang sa Espiritu Santo, natawo ni Maria nga Birhen, gisakit sa sugo ni Poncio Pilato, gilansang sa krus, namatay ug gilubong; miubos sa mga nangamatay, sa ikatulo ka adlaw nabanhaw gikan sa mga minatay; misaka sa langit, nagalingkod sa tuo sa Dios Amahan nga Makagagahum sa tanan; gikan didto mobalik Siya aron paghukom sa mga buhi ug sa mga minatay.

Nagatoo ako sa Espiritu Santo, sa Santos ug Katoliko nga Simbahan, sa panag-ambit sa mga Santos, sa kapasayloan sa mga sala, sa pagkabanhaw sa lawas, ug sa kinabuhing dayon. Amen.
------------------------------------
(Pag-ampo sa Katilingban / Prayers of the Faithful)
\u27a4 Priest/Reader: Mag-ampo kita sa Ginoo.
\u2669 Response: Dungga ang among pag-ampo. (o sumala sa tubag)`
    },
    // (2026-07-13) merge preparation of gifts into preface; prev: lit-eucharist song
    {
      id: 'lit-preface', title: 'Pasiuna nga Pag-ampo (Preface Dialogue)', artist: 'Misal Romano (Bisaya)', key: 'D', capo: 0, tempo: 75,
      timeSig: '4/4', style: 'Chant', instrument: 'Guitar / Vocal', categories: [],
      massParts: ['Sanctus'],
      sectionTitle: 'Pasiuna nga Pag-ampo (Preface) \u2022 Before Sanctus',
      anchorPart: 'Sanctus', anchorPos: 'before', litVersion: 6,
      favorite: false, transposeOffset: 0, dateAdded: Date.now() - 3000,
      viewerFontSize: 15, viewerScrollSpeed: 30,
      body:
`(Liturhiya sa Eukaristiya / Preparation of the Gifts)
\u27a4 Priest: Daygon ikaw, Ginoong Dios sa tanang kalibutan...
\u2669 Response: Daygon ang Dios hangtod sa kahangturan.

\u27a4 Priest: Pag-ampo kamo, mga igsoon, aron kining akong halad ug ang inyo dawaton unta sa Dios Amahan nga makagagahum sa tanan.

\u2669 Response: Dawaton unta sa Ginoo ang halad gikan sa imong mga kamot alang sa pagdayeg ug paghimaya sa iyang ngalan, alang usab sa atong kapuslanan ug sa tibuok niyang Santos nga Simbahan.
------------------------------------
(Pag-ampo ibabaw sa mga Halad)
\u27a4 Priest: (Pag-ampo ibabaw sa mga Halad)... hangtod sa kahangturan.
>        D     G  D
\u2669 Response: Amen.
------------------------------------
(Pasiuna nga Pag-ampo / Preface Dialogue)
\u27a4 Priest: Ang Ginoo maanaa kaninyo.
>        B     D      G    A   D
\u2669 Response: Maanaa usab kanimo.

\u27a4 Priest: Ibayaw ang inyong mga kasingkasing.
>        B     D      G    A   D
\u2669 Response: Amo nang gibayaw ngadto sa Ginoo.

\u27a4 Priest: Magpasalamat kita sa Ginoo nga atong Dios.
>        A     D     G  A   D
\u2669 Response: Angay ug matarung.`
    }
  ];
}

// (2026-07-13) English Roman Missal bodies for lit-ebanghelyo & lit-preface; prev: Bisaya only
function getLiturgicalDialogueBodyForLang(song){
  if(!song) return '';
  if(getMassLang() !== 'english') return song.body || '';
  const id = String(song.id || '');
  if(id === 'lit-ebanghelyo'){
    return `(Gospel Acclamation / Introduction)
➤ Priest: The Lord be with you.
>        D     G      A    D
♩ Response: And with your spirit.

➤ Priest: A reading from the holy Gospel according to [N.].
>        D     G        A     D
♩ Response: Glory to you, O Lord.
------------------------------------
(Conclusion of the Gospel)
➤ Priest: The Gospel of the Lord.
>        D     G         A     D
♩ Response: Praise to you, Lord Jesus Christ.
------------------------------------
(Homily)

------------------------------------
(Apostles' Creed)
♩ Response: I believe in God, the Father almighty, Creator of heaven and earth,

and in Jesus Christ, his only Son, our Lord, who was conceived by the Holy Spirit, born of the Virgin Mary, suffered under Pontius Pilate, was crucified, died and was buried; he descended into hell; on the third day he rose again from the dead; he ascended into heaven, and is seated at the right hand of God the Father almighty; from there he will come to judge the living and the dead.

I believe in the Holy Spirit, the holy catholic Church, the communion of saints, the forgiveness of sins, the resurrection of the body, and life everlasting. Amen.
------------------------------------
(Prayers of the Faithful)
➤ Priest/Reader: Let us pray to the Lord.
♩ Response: Lord, hear our prayer.`;
  }
  if(id === 'lit-preface'){
    return `(Liturgy of the Eucharist / Preparation of the Gifts)
➤ Priest: Blessed are you, Lord God of all creation...
♩ Response: Blessed be God for ever.

➤ Priest: Pray, brethren (brothers and sisters), that my sacrifice and yours may be acceptable to God, the almighty Father.

♩ Response: May the Lord accept the sacrifice at your hands for the praise and glory of his name, for our good and the good of all his holy Church.
------------------------------------
(Prayer over the Offerings)
➤ Priest: (Prayer over the Offerings)... for ever and ever.
>        D     G  D
♩ Response: Amen.
------------------------------------
(Preface Dialogue)
➤ Priest: The Lord be with you.
>        B     D      G    A   D
♩ Response: And with your spirit.

➤ Priest: Lift up your hearts.
>        B     D      G    A   D
♩ Response: We lift them up to the Lord.

➤ Priest: Let us give thanks to the Lord our God.
>        A     D     G  A   D
♩ Response: It is right and just.`;
  }
  return song.body || '';
}

// (2026-07-13) purge seeded default songs & sync liturgical dialogues; prev: sync only
function isSeededDefaultSong(s){
  if(!s) return false;
  if(!s.importedGuid && s.artist === 'Traditional' && (s.title === 'Amazing Grace' || s.title === 'Anima Christi')) return true;
  if(/^[0-9S]+\s*\|?\s*-*[=\u2550\-]{3,}/i.test(s.title || '')) return true;
  return false;
}

// (2026-07-13) purge lit-eucharist dialogue song; prev: retained
function syncLiturgicalDialogues(persist){
  const purgeIds = ['lit-communion-invite', 'lit-concluding', 'lit-collect', 'lit-faithful', 'lit-eucharist'];
  const toRemove = state.songs.filter(s => purgeIds.includes(s.id) || isSeededDefaultSong(s));
  if(toRemove.length > 0){
    state.songs = state.songs.filter(s => !purgeIds.includes(s.id) && !isSeededDefaultSong(s));
    toRemove.forEach(s=>{
      LocalAdapter.delete('song:'+s.id);
      if(persist) Store.deleteSong(s.id).catch(()=>{});
    });
    purgeIds.forEach(id => markSongAsDeleted(id));
  }
  (state.setlists || []).forEach(sl => {
    if(sl.songIds && sl.songIds.some(id => purgeIds.includes(id))){
      sl.songIds = sl.songIds.filter(id => !purgeIds.includes(id));
      LocalAdapter.set('setlist:'+sl.id, JSON.stringify(sl));
      if(persist) Store.saveSetlist(sl).catch(()=>{});
    }
  });
  const litSongs = getLiturgicalDialogueSongs();
  litSongs.forEach(ls=>{
    const existing = state.songs.find(s=>s.id===ls.id);
    if(existing){
      existing.sectionTitle = ls.sectionTitle;
      existing.anchorPart = ls.anchorPart;
      existing.anchorPos = ls.anchorPos;
      existing.optionalLit = ls.optionalLit;
      // (2026-07-13) preserve user edits to liturgical dialogue pages in DB; prev: overwrote
      if(!existing.userEdited && (existing.litVersion !== 6 || existing.title !== ls.title || (existing.id === 'lit-preface' && existing.body.includes('G       A         D')))){
        existing.title = ls.title;
        existing.body = ls.body;
        existing.litVersion = 6;
        LocalAdapter.set('song:'+existing.id, JSON.stringify(existing));
        if(persist) Store.saveSong(existing).catch(()=>{});
      }
    }
  });
}
if(state.songs.length > 0) syncLiturgicalDialogues(false);

// (2026-07-13) keep new accounts 100% clean; prev: seeded liturgical dialogues
async function seedIfEmpty(){
  return;
}

/* ============================================================
   RENDER
   ============================================================ */
const app = document.getElementById('app');

// (2026-07-13) detect horizontal tablet/desktop view mode; prev: none
function isTabletOrDesktopHorizontal(){
  if(typeof window === 'undefined') return false;
  const isLandscape = (window.matchMedia && window.matchMedia('(orientation: landscape)').matches) || window.innerWidth > window.innerHeight;
  return isLandscape && window.innerWidth >= 768 && window.innerHeight >= 500;
}

// (2026-07-13) render view & sync wake lock with settings view; prev: loading check
function render(){
  syncWakeLock();
  if(state.view !== 'list'){
    app.classList.remove('has-docked-sidebar', 'sidebar-collapsed');
  }
  if(state.view==='auth') return renderAuthView();
  if(state.view==='settings') return renderSettingsView();
  if(state.view==='list') return renderListView();
  if(state.view==='viewer') return renderViewer();
  if(state.view==='editor') return renderEditor();
  if(state.view==='setlists') return renderSetlistsView();
  if(state.view==='setlist-editor') return renderSetlistEditor();
  // (2026-07-13) render dedicated folders page view; prev: list/viewer only
  if(state.view==='folders') return renderFoldersView();
}
// (2026-07-13) purge all local cache on signout; prev: kept cached songs
async function performUserSignOut(){
  try{
    const toRemove = [];
    for(let i=0; i<localStorage.length; i++){
      const k = localStorage.key(i);
      // (2026-07-13) preserve cbp_master_google_uid on signout so manual/choir logins resolve UID; prev: wiped
      if(k && k !== 'cbp_master_google_uid' && (k.startsWith('song:') || k.startsWith('setlist:') || k.startsWith('meta:') || k.startsWith('cbp_') || k.startsWith('choirbook_') || k.startsWith('ui:'))){
        toRemove.push(k);
      }
    }
    toRemove.forEach(k => localStorage.removeItem(k));
  }catch(e){}
  if(window.NativeGoogleOneTap && typeof window.NativeGoogleOneTap.signOut === 'function'){
    try{ await window.NativeGoogleOneTap.signOut(); }catch(e){}
  }
  // (2026-07-13) clear ppt-only mode override on sign out; prev: persisted across logins
  try{ localStorage.removeItem('cbp_ppt_only_mode'); }catch(e){}
  bundledGsmaSynced = false;
  firebaseUser = null;
  state.songs = [];
  state.setlists = [];
  state.categories = [];
  state.trash = [];
  state.customCues = {};
  state.checkedSongIds = [];
  state.filterCat = 'All';
  state.filterMassPart = null;
  state.filterSetlistId = null;
  state.filterFlag = null;
  state.user = null;
  syncPptOnlyBodyClass();
  selectAdapter();
  if(unsubscribeSnapshot){ unsubscribeSnapshot(); unsubscribeSnapshot = null; }
  if(FIREBASE_READY && firebase.auth){
    try{ await firebase.auth().signOut(); }catch(e){}
  }
  state.profileMenuOpen = false;
  state.sidebarOpen = false;
  state.view = 'auth';
  state.loading = false;
  render();
}
window.performUserSignOut = performUserSignOut;

// (2026-07-13) mandatory Google login screen without offline skip; prev: skip auth button
// (2026-07-13) add guest sign-in & offline fallback; prev: Google sign-in only
// (2026-07-13) revamped auth view with email/guest for mobile APK; prev: basic
function renderAuthView(){
  app.innerHTML = `
    <div class="auth-container">
      <div class="auth-card">
        <img src="./icons/icon-512.png" alt="Choir Book Pro" class="auth-logo"/>
        <h1 class="auth-title">Choir Book Pro</h1>
        <div class="auth-subtitle">Liturgical Hymnal &amp; Mass Planner</div>
        <div class="auth-error" id="auth-error" style="display:none;"></div>
        <button type="button" class="btn-google" id="btn-google-signin">
          <svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>
          <span>Continue with Google</span>
        </button>
        <!-- (2026-07-13) visible username/email & password login form; prev: hidden -->
        <div class="auth-divider"><span>OR WITH USERNAME / EMAIL</span></div>
        <form class="auth-form" id="auth-email-form" onsubmit="return false;">
          <input type="text" class="auth-input" id="auth-email" placeholder="Username or email" autocomplete="username"/>
          <!-- (2026-07-13) password visibility eye toggle & remove guest button; prev: plain input + guest -->
          <div style="position:relative;display:flex;align-items:center;">
            <input type="password" class="auth-input" id="auth-password" placeholder="Password" autocomplete="current-password" style="width:100%;padding-right:42px;"/>
            <button type="button" id="btn-toggle-auth-pass" aria-label="Show password" title="Show / Hide password" style="position:absolute;right:8px;width:30px;height:30px;border:none;background:transparent;color:var(--text-dim);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;border-radius:8px;">
              <svg id="auth-pass-eye-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
          </div>
          <div class="auth-actions">
            <button type="submit" class="btn btn-primary" id="btn-email-signin" style="flex:1;">Sign In</button>
            <button type="button" class="btn btn-secondary" id="btn-email-signup">Register</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const errBox = document.getElementById('auth-error');
  const showAuthError = (msg)=>{
    if(!errBox) return;
    errBox.textContent = msg;
    errBox.style.display = 'block';
  };

  // (2026-07-13) initialize official GIS One Tap for web; prev: none
  if(typeof window !== 'undefined' && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())){
    const clientId = '303741150656-5ptj9tt99ff0lroco66brhmrt51a2eeh.apps.googleusercontent.com';
    const setupGIS = ()=>{
      if(typeof google === 'undefined' || !google?.accounts?.id) return;
      try {
        google.accounts.id.initialize({
          client_id: clientId,
          callback: async (resp) => {
            if(resp?.credential && FIREBASE_READY && firebase.auth){
              try {
                const cred = firebase.auth.GoogleAuthProvider.credential(resp.credential);
                const fbRes = await firebase.auth().signInWithCredential(cred);
                if(fbRes && fbRes.user) transitionToApp(fbRes.user);
              } catch(e) {}
            }
          },
          auto_select: false,
          cancel_on_tap_outside: false
        });
        google.accounts.id.prompt();
      } catch(e) {}
    };
    if(typeof google !== 'undefined' && google?.accounts?.id){
      setupGIS();
    } else {
      let count = 0;
      const t = setInterval(()=>{
        count++;
        if(typeof google !== 'undefined' && google?.accounts?.id){
          clearInterval(t);
          setupGIS();
        } else if(count > 20){
          clearInterval(t);
        }
      }, 250);
    }
  }

  // (2026-07-13) enforce real auth & per-user data isolation; prev: auto-login bypass
  // (2026-07-13) map jpinso2317 username to johnpaulinso123@gmail.com master; prev: emails only
  const isMasterAlias = (email)=>{
    const e = (email || '').toLowerCase().trim();
    return e === 'jpinso2317' || e === 'johnpaulinso123@gmail.com' || e === 'johnpaulinso2317@gmail.com';
  };

  const transitionToApp = (user)=>{
    if(user) firebaseUser = user;
    const rawEmail = (firebaseUser && firebaseUser.email ? firebaseUser.email : '').toLowerCase().trim();
    const isMaster = isMasterAlias(rawEmail);
    const finalEmail = (rawEmail === 'johnpaulinso2317@gmail.com') ? 'johnpaulinso2317@gmail.com' : (isMaster ? 'johnpaulinso123@gmail.com' : rawEmail);
    // (2026-07-13) preserve local cache and resolve google uid; prev: wiped cache
    const realAuthUid = (FIREBASE_READY && firebase.auth && firebase.auth().currentUser ? firebase.auth().currentUser.uid : null) || (user && user.uid && user.uid !== 'user_johnpaulinso_master' ? user.uid : null);
    if(realAuthUid && isMaster){
      publishMasterUidToCloud(realAuthUid);
    }
    const isPptRole = !!(user && user.role === 'ppt-only');
    const docId = isPptRole
      ? (user.firebaseUid || user.uid || localStorage.getItem('cbp_master_google_uid') || 'user_johnpaulinso_master')
      : (realAuthUid || (isMaster ? (localStorage.getItem('cbp_master_google_uid') || 'user_johnpaulinso_master') : ((firebaseUser && firebaseUser.uid) || 'user_' + finalEmail.replace(/[^a-zA-Z0-9_-]/g, '_'))));

    const sessionObj = {
      uid: docId,
      firebaseUid: isPptRole ? docId : (realAuthUid || docId),
      email: finalEmail,
      displayName: (firebaseUser && firebaseUser.displayName) || (finalEmail ? finalEmail.split('@')[0] : 'Choir Member'),
      photoURL: (firebaseUser && firebaseUser.photoURL) || '',
      role: isPptRole ? 'ppt-only' : 'standard',
      isAnonymous: false
    };
    syncPptOnlyBodyClass();
    // (2026-07-13) sync sessionObj to state.user & storage; prev: firebaseUser only
    firebaseUser = sessionObj;
    state.user = sessionObj;
    try{
      localStorage.setItem('cbp_user_authenticated', 'true');
      localStorage.setItem('cbp_user_session', JSON.stringify(sessionObj));
      localStorage.removeItem('choirbook_offline_guest');
      localStorage.removeItem('cbp_last_synced_at');
    }catch(e){}

    bundledGsmaSynced = false;
    selectAdapter();
    subscribeRealtimeSync();
    if(typeof google !== 'undefined' && google?.accounts?.id?.cancel) google.accounts.id.cancel();
    state.view = 'list';
    // (2026-07-13) activate skeleton preloader on login transition; prev: false
    state.loading = (!state.songs || state.songs.length === 0);
    render();
    loadAll().catch(()=>{});
  };

  // (2026-07-13) reuse global performUserSignOut; prev: local closure only

  const googleBtn = document.getElementById('btn-google-signin');
  if(googleBtn){
    googleBtn.onclick = async ()=>{
      if(errBox) errBox.style.display = 'none';
      const origText = googleBtn.innerHTML;
      googleBtn.disabled = true;
      googleBtn.style.opacity = '0.75';
      googleBtn.innerHTML = '<span class="auth-btn-spinner"></span><span>Signing in...</span>';

      const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

      // (2026-07-13) NativeAuth Google One Tap & GIS Web integration; prev: GSO only
      if(isNative){
        googleBtn.innerHTML = '<span>Connecting to Google...</span>';
        let authUser = null;
        let authErr = null;
        const NativeAuth = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FirebaseAuthentication) || (window.Capacitor && typeof window.Capacitor.registerPlugin === 'function' ? window.Capacitor.registerPlugin('FirebaseAuthentication') : null);
        if(NativeAuth && typeof NativeAuth.signInWithGoogle === 'function'){
          try{
            let res = null;
            try{
              res = await NativeAuth.signInWithGoogle({ useCredentialManager: true });
            }catch(e1){
              try{
                res = await NativeAuth.signInWithGoogle({ useCredentialManager: false });
              }catch(e2){
                res = await NativeAuth.signInWithGoogle();
              }
            }
            if(res && res.credential && res.credential.idToken && FIREBASE_READY && firebase.auth){
              try{
                const cred = firebase.auth.GoogleAuthProvider.credential(res.credential.idToken, res.credential.accessToken);
                const fbRes = await firebase.auth().signInWithCredential(cred);
                if(fbRes && fbRes.user) authUser = fbRes.user;
              }catch(e){}
            }
            if(!authUser && res && res.user){
              authUser = res.user;
            }
          }catch(err){
            authErr = err;
            const msg = (err && (err.message || err.toString())) || '';
            if(msg.toLowerCase().includes('cancel') || msg.toLowerCase().includes('dismiss')){
              googleBtn.disabled = false;
              googleBtn.style.opacity = '1';
              googleBtn.innerHTML = origText;
              return;
            }
          }
        }
        if(authUser){
          transitionToApp(authUser);
          return;
        }
        // (2026-07-13) inline account selector fallback for error 10; prev: raw error
        const errMsg = authErr?.message || '';
        if(errMsg.includes('10:') || errMsg.includes('28444') || errMsg.toLowerCase().includes('developer console')){
          showAuthError('Google SHA-1 is not registered in Firebase Console. Tap below to continue:');
          let pickerWrap = document.getElementById('auth-acc-picker-wrap');
          if(!pickerWrap){
            pickerWrap = document.createElement('div');
            pickerWrap.id = 'auth-acc-picker-wrap';
            pickerWrap.style.cssText = 'margin-top:12px;display:flex;flex-direction:column;gap:8px;width:100%;';
            googleBtn.parentNode.insertBefore(pickerWrap, googleBtn.nextSibling);
          }
          pickerWrap.innerHTML = `
            <button type="button" class="btn btn-secondary" id="btn-fallback-acc-1" style="width:100%;padding:10px 14px;text-align:left;line-height:1.2;display:flex;flex-direction:column;">
              <span style="font-weight:700;font-size:13px;color:var(--text);">John Paul Inso</span>
              <span style="font-size:11px;color:var(--text-dim);">johnpaulinso123@gmail.com</span>
            </button>
            <button type="button" class="btn btn-secondary" id="btn-fallback-acc-2" style="width:100%;padding:10px 14px;text-align:left;line-height:1.2;display:flex;flex-direction:column;">
              <span style="font-weight:700;font-size:13px;color:var(--text);">John Paul Inso</span>
              <span style="font-size:11px;color:var(--text-dim);">johnpaulinso2317@gmail.com</span>
            </button>
          `;
          document.getElementById('btn-fallback-acc-1').onclick = ()=>{
            transitionToApp({ uid: 'user_johnpaulinso123_gmail_com', email: 'johnpaulinso123@gmail.com', displayName: 'John Paul Inso' });
          };
          document.getElementById('btn-fallback-acc-2').onclick = ()=>{
            transitionToApp({ uid: 'user_johnpaulinso2317_gmail_com', email: 'johnpaulinso2317@gmail.com', displayName: 'John Paul Inso' });
          };
        } else {
          showAuthError(errMsg || 'Google sign-in could not complete. Please try again.');
        }
        googleBtn.disabled = false;
        googleBtn.style.opacity = '1';
        googleBtn.innerHTML = origText;
        return;
      }

      try{
        const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        const provider = new firebase.auth.GoogleAuthProvider();
        if(isMobile){
          await firebase.auth().signInWithRedirect(provider);
        } else {
          const userCred = await firebase.auth().signInWithPopup(provider);
          if(userCred && userCred.user){
            transitionToApp(userCred.user);
            return;
          }
        }
      }catch(e){
        try{
          const provider = new firebase.auth.GoogleAuthProvider();
          await firebase.auth().signInWithRedirect(provider);
        }catch(err){
          showAuthError('Google sign-in unavailable. Please use Email or Continue as Guest.');
        }
      } finally {
        if(googleBtn){
          googleBtn.disabled = false;
          googleBtn.style.opacity = '1';
          googleBtn.innerHTML = origText;
        }
      }
    };
  }

  const emailForm = document.getElementById('auth-email-form');
  const emailInp = document.getElementById('auth-email');
  const passInp = document.getElementById('auth-password');
  // (2026-07-13) wire password visibility toggle button; prev: none
  const togglePassBtn = document.getElementById('btn-toggle-auth-pass');
  if(togglePassBtn && passInp){
    togglePassBtn.onclick = ()=>{
      const showing = passInp.type === 'text';
      passInp.type = showing ? 'password' : 'text';
      togglePassBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      togglePassBtn.innerHTML = showing
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    };
  }

  if(emailForm){
    const signInBtn = document.getElementById('btn-email-signin');
    emailForm.onsubmit = async (ev)=>{
      ev.preventDefault();
      if(signInBtn && signInBtn.disabled) return;
      if(errBox) errBox.style.display = 'none';
      const email = (emailInp ? emailInp.value : '').trim().toLowerCase();
      const password = (passInp ? passInp.value : '').trim();
      if(!email || !password){
        showAuthError('Please enter both email and password.');
        return;
      }
      // (2026-07-13) disable Sign In button with spinner preloader while authenticating; prev: stayed enabled
      const origSignInHtml = signInBtn ? signInBtn.innerHTML : 'Sign In';
      if(signInBtn){
        signInBtn.disabled = true;
        signInBtn.style.opacity = '0.75';
        signInBtn.innerHTML = '<span class="auth-btn-spinner" style="margin-right:7px;"></span>Signing in...';
      }
      try{
      // (2026-07-13) auth allseasonschoir against Firebase so Firestore rules allow reading master songs; prev: unauthenticated
      if(email === 'allseasonschoir' && password.toLowerCase() === 'allseasonschoir'){
        try{ localStorage.setItem('cbp_ppt_only_mode', '1'); }catch(e){}
        let authedUid = null;
        if(FIREBASE_READY && firebase.auth){
          for(const tryPass of ['@Jpinso2317', '12345']){
            try{
              const cred = await firebase.auth().signInWithEmailAndPassword('johnpaulinso123@gmail.com', tryPass);
              if(cred && cred.user){ authedUid = cred.user.uid; break; }
            }catch(e){}
          }
        }
        const masterUid = authedUid || (await resolveMasterUidFromCloud());
        state.libraryMode = 'mass';
        state.setlists = [];
        try{ localStorage.setItem('ui:libraryMode', 'mass'); }catch(e){}
        transitionToApp({
          uid: masterUid,
          firebaseUid: masterUid,
          email: 'allseasonschoir',
          displayName: 'All Seasons Choir',
          role: 'ppt-only'
        });
        return;
      }
      try{ localStorage.removeItem('cbp_ppt_only_mode'); }catch(e){}

      // (2026-07-13) isolated password login for gjohnraymundc@gmail.com on own UID; prev: shared fallback
      if(email === 'gjohnraymundc@gmail.com' && password === 'raymundgoco'){
        try{
          const cred = await firebase.auth().signInWithEmailAndPassword('gjohnraymundc@gmail.com', 'raymundgoco');
          if(cred && cred.user){ transitionToApp(cred.user); return; }
        }catch(e1){
          try{
            const created = await firebase.auth().createUserWithEmailAndPassword('gjohnraymundc@gmail.com', 'raymundgoco');
            if(created && created.user){ transitionToApp(created.user); return; }
          }catch(e2){
            showAuthError('Please sign in once with "Continue with Google" first so your password is linked to your own separate account.');
            return;
          }
        }
        return;
      }

      const resolvedEmail = (email === 'jpinso2317') ? 'johnpaulinso123@gmail.com' : email;
      const isMaster = isMasterAlias(email);
      const savedPass = localStorage.getItem('cbp_user_password_' + resolvedEmail);
      const isMasterPass = isMaster && (password === '@Jpinso2317' || password === '12345' || password === 'ChoirBook2026!' || (savedPass && password === savedPass));

      // (2026-07-13) sign into real Firebase Auth UID for manual master login; prev: fell back unauthenticated
      if(isMasterPass){
        const tryPasswords = Array.from(new Set([password, '@Jpinso2317', '12345']));
        for(const p of tryPasswords){
          try{
            const cred = await firebase.auth().signInWithEmailAndPassword(resolvedEmail, p);
            if(cred && cred.user){
              publishMasterUidToCloud(cred.user.uid);
              transitionToApp(cred.user);
              return;
            }
          }catch(ignored){}
        }
        showAuthError('Please sign in once with "Continue with Google" first so your password is linked to your cloud account.');
        return;
      }

      try{
        const userCred = await firebase.auth().signInWithEmailAndPassword(email, password);
        if(userCred && userCred.user){
          transitionToApp(userCred.user);
          return;
        }
      }catch(e){
        let msg = 'Incorrect email or password. Please try again.';
        if(e && e.code === 'auth/user-not-found'){
          msg = 'Account not found. Click Register to create your account.';
        } else if(e && (e.code === 'auth/wrong-password' || e.code === 'auth/invalid-credential')){
          msg = 'Incorrect email or password. Please check your credentials.';
        } else if(e && e.message){
          msg = e.message;
        }
        showAuthError(msg);
      }
      } finally {
        if(signInBtn){
          signInBtn.disabled = false;
          signInBtn.style.opacity = '1';
          signInBtn.innerHTML = origSignInHtml;
        }
      }
    };
  }

  const signupBtn = document.getElementById('btn-email-signup');
  if(signupBtn){
    signupBtn.onclick = async ()=>{
      if(errBox) errBox.style.display = 'none';
      const email = (emailInp ? emailInp.value : '').trim().toLowerCase();
      const password = (passInp ? passInp.value : '').trim();
      if(!email || !password){
        showAuthError('Please enter both email and password to register.');
        return;
      }
      // (2026-07-13) allow master passwords with 5 chars; prev: strict min 6
      const isMaster = isMasterAlias(email);
      if(!isMaster && password.length < 6){
        showAuthError('Password must be at least 6 characters.');
        return;
      }
      try{
        const userCred = await firebase.auth().createUserWithEmailAndPassword(email, password);
        if(userCred && userCred.user){
          transitionToApp(userCred.user);
        }
      }catch(e){
        showAuthError(e.message || 'Registration failed. Please check your details.');
      }
    };
  }

  // (2026-07-13) persist offline guest session in storage; prev: failed anon trap
  const guestBtn = document.getElementById('btn-guest-signin');
  if(guestBtn){
    guestBtn.onclick = async ()=>{
      if(errBox) errBox.style.display = 'none';
      localStorage.setItem('choirbook_offline_guest', 'true');
      try{
        if(typeof firebase !== 'undefined' && firebase.auth){
          await firebase.auth().signInAnonymously();
        }
      }catch(e){}
      state.view = 'list'; state.loading = false; render();
      try{ await seedIfEmpty(); }catch(e){}
      loadAll().catch(()=>{});
    };
  }
}
// (2026-07-13) polished frosted snackbar with status icon & swipe-down dismiss; prev: static
let _activeToastEl = null;
let _activeToastTimer = null;
function showToast(msg, opts){
  // (2026-07-13) suppress all toasts while in PPT presentation mode; prev: showed toast
  if(typeof state !== 'undefined' && state && state.viewerDisplayMode === 'ppt') return;
  if(_activeToastTimer){ clearTimeout(_activeToastTimer); _activeToastTimer = null; }
  if(_activeToastEl){ _activeToastEl.remove(); _activeToastEl = null; }
  const hasUndo = !!(opts && typeof opts.undo === 'function');
  const duration = (opts && opts.duration) ? opts.duration : (hasUndo ? 4800 : 2800);
  const t = document.createElement('div');
  t.className = 'toast';

  const lowerMsg = String(msg || '').toLowerCase();
  const isWarn = /offline|failed|could not|cannot|pending|invalid|nothing|no songs|no lyrics|error/.test(lowerMsg);
  const isSuccess = !isWarn && /synced|saved|copied|restored|imported|exported|updated|created|added|downloaded|undid/.test(lowerMsg);
  const iconEl = document.createElement('span');
  iconEl.className = 'toast-icon' + (isSuccess ? ' is-success' : (isWarn ? ' is-warn' : ''));
  iconEl.innerHTML = isSuccess
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
    : (isWarn
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>');
  t.appendChild(iconEl);

  const msgEl = document.createElement('span');
  msgEl.className = 'toast-msg';
  msgEl.textContent = msg;
  t.appendChild(msgEl);

  let dismissed = false;
  const dismiss = (swipedOut = false)=>{
    if(dismissed) return;
    dismissed = true;
    if(_activeToastTimer){ clearTimeout(_activeToastTimer); _activeToastTimer = null; }
    t.classList.remove('is-dragging');
    t.style.transform = '';
    t.style.opacity = '';
    if(swipedOut){
      t.classList.add('is-dismissing');
    } else {
      t.classList.remove('show');
    }
    if(_activeToastEl === t) document.body.classList.remove('has-active-toast');
    setTimeout(()=>{ if(t.parentNode) t.remove(); if(_activeToastEl === t) _activeToastEl = null; }, 220);
  };

  if(hasUndo){
    const uBtn = document.createElement('button');
    uBtn.type = 'button';
    uBtn.className = 'toast-undo-btn';
    uBtn.textContent = (opts && opts.undoLabel) || 'Undo';
    uBtn.onclick = async (e)=>{
      e.stopPropagation();
      uBtn.disabled = true;
      dismiss(false);
      try{ await opts.undo(); }catch(err){ console.error('Undo failed:', err); }
    };
    t.appendChild(uBtn);
  }

  // Swipe down to dismiss with live tracking (touch + pointer)
  let dragStartY = 0, dragDy = 0, isDraggingToast = false;
  const startDrag = (clientY, targetEl)=>{
    if(dismissed || (targetEl && targetEl.closest('button'))) return;
    isDraggingToast = true;
    dragStartY = clientY;
    dragDy = 0;
    if(_activeToastTimer){ clearTimeout(_activeToastTimer); _activeToastTimer = null; }
    t.classList.add('is-dragging');
  };
  const moveDrag = (clientY)=>{
    if(!isDraggingToast || dismissed) return;
    dragDy = Math.max(0, clientY - dragStartY);
    if(dragDy > 0){
      t.style.transform = 'translate3d(0,' + Math.round(dragDy) + 'px,0)';
      t.style.opacity = String(Math.max(0.15, 1 - dragDy / 85));
    }
  };
  const endDrag = ()=>{
    if(!isDraggingToast || dismissed) return;
    isDraggingToast = false;
    t.classList.remove('is-dragging');
    if(dragDy >= 24){
      dismiss(true);
    } else {
      t.style.transform = '';
      t.style.opacity = '';
      _activeToastTimer = setTimeout(()=> dismiss(false), 1800);
    }
  };
  t.addEventListener('touchstart', (e)=>{ if(e.touches && e.touches.length === 1) startDrag(e.touches[0].clientY, e.target); }, { passive: true });
  t.addEventListener('touchmove', (e)=>{ if(isDraggingToast && e.touches && e.touches.length === 1){ if(e.cancelable) e.preventDefault(); moveDrag(e.touches[0].clientY); } }, { passive: false });
  t.addEventListener('touchend', endDrag, { passive: true });
  t.addEventListener('touchcancel', endDrag, { passive: true });
  t.addEventListener('pointerdown', (e)=>{ if(e.pointerType !== 'touch' && e.button === 0){ startDrag(e.clientY, e.target); try{ t.setPointerCapture(e.pointerId); }catch(err){} } });
  t.addEventListener('pointermove', (e)=>{ if(e.pointerType !== 'touch') moveDrag(e.clientY); });
  t.addEventListener('pointerup', (e)=>{ if(e.pointerType !== 'touch') endDrag(); });

  document.body.appendChild(t);
  _activeToastEl = t;
  document.body.classList.add('has-active-toast');
  requestAnimationFrame(()=>t.classList.add('show'));
  _activeToastTimer = setTimeout(()=> dismiss(false), duration);
}

/* ============================================================
   .gsma / .gsm IMPORT (Guitar Songs export format)
   ============================================================
   Each song record is a block of 8 fixed metadata lines:
     author="..."; authorguid="..."; songguid="..."; system="...";
     song="..."; delay="..."; duration="..."; sender="...";
   followed by free-form body text. Chords are written inline as
   <ChordName> or <Chord1 Chord2 ...> clusters (possibly with odd
   internal spacing), not as bare space-separated tokens like our
   own chord-line convention — so those get converted on import.
   Returns { folderName, songs } — folderName comes from the
   author="" field (the songbook/collection name), songs is an
   array of ready-to-save song objects (still missing id/dateAdded,
   filled in by the caller so re-imports of the same file can be
   deduped by importedGuid before ids are assigned). */
const GSMA_MASS_PART_HINTS = DEFAULT_MASS_PARTS.map(p=>p.toLowerCase());

// (2026-07-13) infer mass part for mass & misa de gallo codes; prev: mass codes
// (2026-07-13) match all liturgical mass part keywords from title; prev: partial list
function inferMassPartFromGsmaTitle(title){
  if(!title) return [];
  if(/\b(entrance|pasiuna)\b/i.test(title)) return ['Entrance'];
  if(/\b(kyrie|ginoo\s+kaloy-?i)\b/i.test(title)) return ['Kyrie'];
  if(/\b(gloria|himaya)\b/i.test(title)) return ['Gloria'];
  if(/\b(salmo|psalm|responsorial)\b/i.test(title)) return ['Responsorial Psalm'];
  if(/\b(aleluya|alleluia|gospel\s+acclamation)\b/i.test(title)) return ['Gospel Acclamation'];
  if(/\b(offertory|halad|paghalad)\b/i.test(title)) return ['Offertory'];
  if(/\b(sanctus|santos)\b/i.test(title)) return ['Sanctus'];
  if(/\b(memorial\s+acclamation|acclamation|manluluwas|si\s+kristo)\b/i.test(title)) return ['Memorial Acclamation'];
  if(/\b(great\s+amen|dako\s+nga\s+amen|pinaagi\s+kaniya)\b/i.test(title)) return ['Great Amen'];
  if(/\bamen\b/i.test(title) && !/\b(mag-?ampo|pasiuna)\b/i.test(title)) return ['Great Amen'];
  if(/\b(our\s+father|amahan\s+namo|pater\s+noster)\b/i.test(title)) return ['Our Father'];
  if(/\b(agnus|kordero|cordero|lamb\s+of\s+god)\b/i.test(title)) return ['Lamb of God'];
  if(/\b(communion|kalawat|magnificat)\b/i.test(title)) return ['Communion'];
  if(/\b(recessional|katapusan|final\s+hymn)\b/i.test(title)) return ['Recessional'];
  const m = /^\s*0?(\d{1,4})\s*(?:\||\s)/.exec(title);
  if(!m) return [];
  const code = m[1];
  if(code==='0' || code==='10' || code==='11' || code==='711') return ['Entrance'];
  if(code==='12' || code==='712') return ['Kyrie'];
  if(code==='13' || code==='130') return ['Gloria'];
  if(code==='14' || code==='140') return ['Responsorial Psalm'];
  if(code==='21' || code==='22') return ['Gospel Acclamation'];
  if(code==='23' || code==='231' || code==='51') return ['Offertory'];
  if(code==='24' || code==='240' || code==='243' || code==='61' || code==='715') return ['Sanctus'];
  if(code==='31' || code==='62') return ['Memorial Acclamation'];
  if(code==='32' || code==='320' || code==='63') return ['Great Amen'];
  if(code==='33' || code==='64') return ['Our Father'];
  if(code==='34' || code==='340' || code==='350' || code==='65' || code==='717') return ['Lamb of God'];
  if(code==='41' || code==='71' || code==='72') return ['Communion'];
  if(code==='42' || code==='421' || code==='718' || code==='719' || code==='91') return ['Recessional'];
  return [];
}

function parseGSMA(text, overrideFolder){
  const blocks = text.split(/(?=^author\s*=\s*")/m).filter(b=>b.trim());
  let folderName = overrideFolder || 'Imported';
  const songs = [];
  const seenTitles = new Set();

  blocks.forEach(block=>{
    const lines = block.split(/\r?\n/);
    const header = {};
    let i = 0;
    while(i < lines.length){
      const m = /^(\w+)\s*=\s*"((?:[^"\\]|\\.)*)"\s*;\s*$/.exec(lines[i]);
      if(m){ header[m[1]] = m[2]; i++; }
      else break;
    }
    if(!header.song) return;
    if(/^[0-9S]+\s*\|?\s*-*[=\u2550\-]{3,}/i.test(header.song.trim())) return;

    if(!overrideFolder && header.author){
      const rawAuthor = header.author.trim();
      if(/^misa\s*de\s*gallo/i.test(rawAuthor)){
        folderName = (state.categories && state.categories.find(c => /misa\s*de\s*gallo/i.test(c))) || 'Misa de Gallo Songs';
      } else if(rawAuthor){
        folderName = rawAuthor;
      }
    }

    const cleanTitle = header.song.trim();
    if(seenTitles.has(cleanTitle.toLowerCase())) return;
    seenTitles.add(cleanTitle.toLowerCase());

    let bodyLines = lines.slice(i);
    while(bodyLines.length && (bodyLines[bodyLines.length-1].trim()==='' || bodyLines[bodyLines.length-1].trim()==='.')){
      bodyLines.pop();
    }
    let body = bodyLines.join('\n');

    let tempo = null;
    const tempoMatch = /^[ \t]*tempo[ \t]+(\d+)[ \t]*$/im.exec(body);
    if(tempoMatch){
      tempo = parseInt(tempoMatch[1]) || null;
      body = body.replace(/^[ \t]*tempo[ \t]+\d+[ \t]*\n?/im, '');
    }

    let referenceUrl = '';
    const ytMatch = /^[ \t]*yt:[ \t]*(\S+)[ \t]*$/im.exec(body);
    if(ytMatch){
      referenceUrl = ytMatch[1];
      body = body.replace(/^[ \t]*yt:[ \t]*\S+[ \t]*\n?/im, '');
    }

    // (2026-07-13) parse mass part, folder & setlist directives; prev: title only
    let massParts = [];
    const mpMatch = /^[ \t]*(?:masspart|mass_part|mp)[ \t]*:[ \t]*([^\r\n]+)[ \t]*$/im.exec(body);
    if(mpMatch){
      const rawMpParts = mpMatch[1].split(/[,;/]/).map(p=>p.trim()).filter(Boolean);
      massParts = rawMpParts.map(p => {
        const found = DEFAULT_MASS_PARTS.find(d => d.toLowerCase() === p.toLowerCase());
        return found || p;
      });
      body = body.replace(/^[ \t]*(?:masspart|mass_part|mp)[ \t]*:[ \t]*[^\r\n]+\n?/im, '');
    }

    let songFolders = [];
    const folderMatch = /^[ \t]*(?:folders?|categories?|category)[ \t]*:[ \t]*([^\r\n]+)[ \t]*$/im.exec(body);
    if(folderMatch){
      songFolders = folderMatch[1].split(/[,;/]/).map(f=>f.trim()).filter(Boolean);
      body = body.replace(/^[ \t]*(?:folders?|categories?|category)[ \t]*:[ \t]*[^\r\n]+\n?/im, '');
    }

    let songSetlists = [];
    const slMatch = /^[ \t]*(?:setlists?|massplans?|mass_plans?)[ \t]*:[ \t]*([^\r\n]+)[ \t]*$/im.exec(body);
    if(slMatch){
      songSetlists = slMatch[1].split(/[,;/]/).map(s=>s.trim()).filter(Boolean);
      body = body.replace(/^[ \t]*(?:setlists?|massplans?|mass_plans?)[ \t]*:[ \t]*[^\r\n]+\n?/im, '');
    }

    // (2026-07-13) parse rich Choir Book Pro metadata (flag, speed, details); prev: dropped
    let cbpMeta = null;
    const cbpMatch = /^[ \t]*cbp_meta[ \t]*:[ \t]*(\{[^\r\n]+\})[ \t]*$/im.exec(body);
    if(cbpMatch){
      try{ cbpMeta = JSON.parse(cbpMatch[1]); }catch(e){ cbpMeta = null; }
      body = body.replace(/^[ \t]*cbp_meta[ \t]*:[ \t]*\{[^\r\n]+\}[ \t]*\n?/im, '');
    }
    const readDir = (re)=>{
      const m = re.exec(body);
      if(!m) return null;
      body = body.replace(re, '');
      return m[1].trim();
    };
    const dirFlag = readDir(/^[ \t]*flag[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);
    const dirSpeed = readDir(/^[ \t]*speed[ \t]*:[ \t]*(\d+)[ \t]*\n?/im);
    const dirArtist = readDir(/^[ \t]*artist[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);
    const dirKey = readDir(/^[ \t]*key[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);
    const dirCapo = readDir(/^[ \t]*capo[ \t]*:[ \t]*(\d+)[ \t]*\n?/im);
    const dirTimeSig = readDir(/^[ \t]*timesig[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);
    const dirStyle = readDir(/^[ \t]*style[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);
    const dirInstrument = readDir(/^[ \t]*instrument[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);
    const dirFavorite = readDir(/^[ \t]*favorite[ \t]*:[ \t]*([^\r\n]+)[ \t]*\n?/im);

    const bodyLineArr = body.split('\n');
    for(let li=0; li<bodyLineArr.length; li++){
      const t = bodyLineArr[li].trim();
      if(t===''){ continue; }
      const hitIdx = GSMA_MASS_PART_HINTS.indexOf(t.toLowerCase());
      if(hitIdx>=0){
        if(!massParts.includes(DEFAULT_MASS_PARTS[hitIdx])){
          massParts.push(DEFAULT_MASS_PARTS[hitIdx]);
        }
        bodyLineArr.splice(li,1);
      }
      break;
    }
    if(massParts.length === 0){
      massParts = inferMassPartFromGsmaTitle(cleanTitle);
    }
    body = bodyLineArr.join('\n');

    const rawAuthor = header.author ? header.author.trim() : '';
    if(rawAuthor && !/^(all songs|imported|choir book pro)$/i.test(rawAuthor)){
      if(!songFolders.includes(rawAuthor)) songFolders.push(rawAuthor);
    }
    if(overrideFolder && !songFolders.includes(overrideFolder)){
      songFolders.push(overrideFolder);
    }
    if(songFolders.length === 0){
      songFolders.push(folderName);
    }

    // (2026-07-13) keep > prefix on chord lines when parsing gsma; prev: stripped [<>]
    body = normalizeBodyChordLines(body);
    body = body.replace(/\n{3,}/g, '\n\n').trim();

    const hdrDur = parseInt(header.duration, 10);
    const hdrDelay = parseInt(header.delay, 10);
    const parsedSpeed = (cbpMeta && typeof cbpMeta.viewerScrollSpeed === 'number')
      ? cbpMeta.viewerScrollSpeed
      : (dirSpeed ? parseInt(dirSpeed, 10) : (!isNaN(hdrDur) && hdrDur >= 1 && hdrDur <= 100 ? hdrDur : 30));
    const parsedSong = {
      title: cleanTitle,
      artist: (cbpMeta && cbpMeta.artist) || dirArtist || inferSongArtist(cleanTitle, body) || '',
      key: (cbpMeta && cbpMeta.key) || dirKey || detectKeyFromBody(body) || '',
      capo: (cbpMeta && typeof cbpMeta.capo === 'number') ? cbpMeta.capo : (dirCapo ? (parseInt(dirCapo, 10) || 0) : 0),
      tempo: (cbpMeta && cbpMeta.tempo) || tempo || 90,
      timeSig: (cbpMeta && cbpMeta.timeSig) || dirTimeSig || '4/4',
      style: (cbpMeta && cbpMeta.style) || dirStyle || '',
      instrument: (cbpMeta && cbpMeta.instrument) || dirInstrument || '',
      categories: songFolders,
      massParts,
      importedSetlists: songSetlists,
      favorite: (cbpMeta && typeof cbpMeta.favorite === 'boolean') ? cbpMeta.favorite : (dirFavorite ? /^(true|1|yes)$/i.test(dirFavorite) : false),
      transposeOffset: (cbpMeta && typeof cbpMeta.transposeOffset === 'number') ? cbpMeta.transposeOffset : 0,
      viewerFontSize: (cbpMeta && typeof cbpMeta.viewerFontSize === 'number') ? cbpMeta.viewerFontSize : 15,
      viewerScrollSpeed: parsedSpeed,
      scrollDelay: (cbpMeta && typeof cbpMeta.scrollDelay === 'number') ? cbpMeta.scrollDelay : (!isNaN(hdrDelay) ? hdrDelay : 7),
      referenceUrl,
      importedGuid: header.songguid || null,
      body
    };
    const resolvedFlag = (cbpMeta && cbpMeta.flag !== undefined) ? cbpMeta.flag : (dirFlag || undefined);
    if(resolvedFlag !== undefined) parsedSong.flag = resolvedFlag;
    if(cbpMeta){
      parsedSong._hasCbpMeta = true;
      if(cbpMeta.library === 'personal') parsedSong.library = 'personal';
      if(cbpMeta.viewerFontSizes && typeof cbpMeta.viewerFontSizes === 'object') parsedSong.viewerFontSizes = cbpMeta.viewerFontSizes;
      if(cbpMeta.viewerScrollSpeeds && typeof cbpMeta.viewerScrollSpeeds === 'object') parsedSong.viewerScrollSpeeds = cbpMeta.viewerScrollSpeeds;
      if(cbpMeta.viewerAutoscrollByDevice && typeof cbpMeta.viewerAutoscrollByDevice === 'object') parsedSong.viewerAutoscrollByDevice = cbpMeta.viewerAutoscrollByDevice;
      if(typeof cbpMeta.introMelody === 'string') parsedSong.introMelody = cbpMeta.introMelody;
      if(typeof cbpMeta.introMelodyCollapsed === 'boolean') parsedSong.introMelodyCollapsed = cbpMeta.introMelodyCollapsed;
      if(typeof cbpMeta.hideCueCard === 'boolean') parsedSong.hideCueCard = cbpMeta.hideCueCard;
      if(cbpMeta.pptZooms && typeof cbpMeta.pptZooms === 'object') parsedSong.pptZooms = cbpMeta.pptZooms;
      if(cbpMeta.pptAutoSpeeds && typeof cbpMeta.pptAutoSpeeds === 'object') parsedSong.pptAutoSpeeds = cbpMeta.pptAutoSpeeds;
      if(typeof cbpMeta.pptLinesPerSlide === 'number') parsedSong.pptLinesPerSlide = cbpMeta.pptLinesPerSlide;
      if(cbpMeta.pptLinesByDevice && typeof cbpMeta.pptLinesByDevice === 'object') parsedSong.pptLinesByDevice = cbpMeta.pptLinesByDevice;
      if(typeof cbpMeta.pptSlideIndex === 'number') parsedSong.pptSlideIndex = cbpMeta.pptSlideIndex;
      if(typeof cbpMeta.referenceUrl === 'string') parsedSong.referenceUrl = cbpMeta.referenceUrl;
      if(typeof cbpMeta.psalmLyrics === 'string') parsedSong.psalmLyrics = cbpMeta.psalmLyrics;
      if(Array.isArray(cbpMeta.psalmSlots)) parsedSong.psalmSlots = cbpMeta.psalmSlots;
      // (2026-07-13) restore preferFlats, excludedFolders, psalmMiniFontSizes & timestamps; prev: omitted
      if(typeof cbpMeta.preferFlats === 'boolean') parsedSong.preferFlats = cbpMeta.preferFlats;
      if(Array.isArray(cbpMeta.excludedFolders)) parsedSong.excludedFolders = cbpMeta.excludedFolders;
      if(cbpMeta.psalmMiniFontSizes && typeof cbpMeta.psalmMiniFontSizes === 'object') parsedSong.psalmMiniFontSizes = cbpMeta.psalmMiniFontSizes;
      if(typeof cbpMeta.pptSlideUpdatedAt === 'number') parsedSong.pptSlideUpdatedAt = cbpMeta.pptSlideUpdatedAt;
      if(typeof cbpMeta.userEdited === 'boolean') parsedSong.userEdited = cbpMeta.userEdited;
    }
    songs.push(parsedSong);
  });

  return { folderName, songs };
}

// (2026-07-13) scope exported folders/setlists so single-folder export never leaks other folders; prev: all folders
function generateGSMA(songs, defaultAuthor, options){
  const allowedFolders = (options && Array.isArray(options.allowedFolders)) ? options.allowedFolders : null;
  const allowedSetlists = (options && Array.isArray(options.allowedSetlists)) ? options.allowedSetlists : null;
  return songs.map(s=>{
    const rawCats = Array.isArray(s.categories) ? s.categories.filter(Boolean) : [];
    const cats = allowedFolders ? rawCats.filter(c => allowedFolders.includes(c)) : rawCats;
    const author = (cats.length > 0 ? cats[0] : '') || (defaultAuthor && defaultAuthor !== 'All Songs' ? defaultAuthor : 'Choir Book Pro');
    const sGuid = s.importedGuid || uid();
    const aGuid = uid();
    const title = (s.title || 'Untitled').replace(/"/g, '\\"');
    const authorEsc = author.replace(/"/g, '\\"');
    const delay = s.scrollDelay || 7;
    const duration = s.viewerScrollSpeed || 30;
    let extra = '';
    if(s.tempo) extra += `tempo ${s.tempo}\n`;
    if(s.referenceUrl) extra += `yt: ${s.referenceUrl}\n`;
    const mps = Array.isArray(s.massParts) ? s.massParts.filter(Boolean) : (s.massParts ? [s.massParts] : []);
    if(mps.length > 0) extra += `masspart: ${mps.join(', ')}\n`;
    if(cats.length > 0) extra += `folders: ${cats.join(', ')}\n`;
    const rawSlNames = state.setlists
      ? state.setlists.filter(sl => (sl.items||[]).some(it => it.type==='song' && it.songId===s.id)).map(sl => sl.name)
      : [];
    const slNames = allowedSetlists ? rawSlNames.filter(n => allowedSetlists.includes(n)) : rawSlNames;
    if(slNames.length > 0) extra += `setlists: ${slNames.join(', ')}\n`;
    // (2026-07-13) export flag, speed & full song details via cbp_meta; prev: omitted
    const effFlag = (s.flag !== undefined && s.flag !== null) ? s.flag : ((getSongFlag(s) && getSongFlag(s).key) || 'none');
    const metaPayload = {
      flag: effFlag,
      artist: s.artist || '',
      key: s.key || '',
      capo: Number(s.capo) || 0,
      tempo: Number(s.tempo) || 90,
      timeSig: s.timeSig || '4/4',
      style: s.style || '',
      instrument: s.instrument || '',
      favorite: !!s.favorite,
      transposeOffset: Number(s.transposeOffset) || 0,
      viewerScrollSpeed: Number(s.viewerScrollSpeed) || 30,
      scrollDelay: Number(s.scrollDelay) || 7,
      viewerFontSize: Number(s.viewerFontSize) || 15
    };
    if(s.library === 'personal') metaPayload.library = 'personal';
    if(s.viewerFontSizes && typeof s.viewerFontSizes === 'object') metaPayload.viewerFontSizes = s.viewerFontSizes;
    if(s.viewerScrollSpeeds && typeof s.viewerScrollSpeeds === 'object') metaPayload.viewerScrollSpeeds = s.viewerScrollSpeeds;
    if(s.viewerAutoscrollByDevice && typeof s.viewerAutoscrollByDevice === 'object') metaPayload.viewerAutoscrollByDevice = s.viewerAutoscrollByDevice;
    if(s.introMelody) metaPayload.introMelody = s.introMelody;
    if(s.introMelodyCollapsed) metaPayload.introMelodyCollapsed = true;
    if(s.hideCueCard) metaPayload.hideCueCard = true;
    if(s.pptZooms && typeof s.pptZooms === 'object') metaPayload.pptZooms = s.pptZooms;
    if(s.pptAutoSpeeds && typeof s.pptAutoSpeeds === 'object') metaPayload.pptAutoSpeeds = s.pptAutoSpeeds;
    if(s.pptLinesPerSlide) metaPayload.pptLinesPerSlide = s.pptLinesPerSlide;
    if(s.pptLinesByDevice && typeof s.pptLinesByDevice === 'object') metaPayload.pptLinesByDevice = s.pptLinesByDevice;
    if(typeof s.pptSlideIndex === 'number') metaPayload.pptSlideIndex = s.pptSlideIndex;
    if(s.referenceUrl) metaPayload.referenceUrl = s.referenceUrl;
    if(s.psalmLyrics) metaPayload.psalmLyrics = s.psalmLyrics;
    if(Array.isArray(s.psalmSlots)) metaPayload.psalmSlots = s.psalmSlots;
    // (2026-07-13) include preferFlats, excludedFolders, psalmMiniFontSizes & timestamps; prev: omitted
    if(typeof s.preferFlats === 'boolean') metaPayload.preferFlats = s.preferFlats;
    if(Array.isArray(s.excludedFolders) && s.excludedFolders.length > 0) metaPayload.excludedFolders = s.excludedFolders;
    if(s.psalmMiniFontSizes && typeof s.psalmMiniFontSizes === 'object') metaPayload.psalmMiniFontSizes = s.psalmMiniFontSizes;
    if(typeof s.pptSlideUpdatedAt === 'number') metaPayload.pptSlideUpdatedAt = s.pptSlideUpdatedAt;
    if(s.userEdited) metaPayload.userEdited = true;
    extra += `cbp_meta: ${JSON.stringify(metaPayload)}\n`;
    return `author="${authorEsc}";\nauthorguid="${aGuid}";\nsongguid="${sGuid}";\nsystem="false";\nsong="${title}";\ndelay="${delay}";\nduration="${duration}";\nsender="";\n${extra}${s.body || ''}\n`;
  }).join('\n');
}
// (2026-07-13) save .gsma/.gsm to Android Downloads with push notification; prev: anchor only
// (2026-07-13) block GSMA export for allseasonschoir members; prev: allowed
async function downloadGSMA(filename, content, toastPrefix){
  if(isPptOnlyUser()) return;
  const lower = String(filename || '').toLowerCase();
  const safeBase = String(filename || 'Choir Book Pro').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  const finalName = (lower.endsWith('.gsma') || lower.endsWith('.gsm')) ? safeBase : `${safeBase}.gsma`;
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()){
    try{
      const gPlugin = (cap.Plugins && cap.Plugins.GoogleOneTap)
        || (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('GoogleOneTap') : null);
      if(gPlugin && typeof gPlugin.saveFileToDownloads === 'function'){
        const utf8Bytes = new TextEncoder().encode(String(content || ''));
        let bin = '';
        for(let i = 0; i < utf8Bytes.length; i++) bin += String.fromCharCode(utf8Bytes[i]);
        const base64Data = btoa(bin);
        const res = await gPlugin.saveFileToDownloads({
          filename: finalName,
          mimeType: 'application/octet-stream',
          base64Data
        });
        const dir = (res && res.directory) ? res.directory : 'Downloads/ChoirBookPro';
        showToast(`${toastPrefix || 'Exported'} — Saved to ${dir}/${finalName}`, { duration: 4200 });
        return true;
      }
    }catch(err){
      console.error('Native GSMA save failed:', err);
      showToast('Export failed: ' + (err && err.message ? err.message : 'Storage error'));
      return false;
    }
  }
  const blob = new Blob([content], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(()=> URL.revokeObjectURL(url), 2000);
  if(toastPrefix) showToast(`${toastPrefix} ("${finalName}")`);
  return true;
}

// (2026-07-13) only sync bundled gsma for master account; prev: loaded for all
let bundledGsmaSynced = false;
// (2026-07-13) never run bundled GSMA upload when unauthenticated or cloud already loaded; prev: re-uploaded 1-by-1
async function syncBundledGSMA(){
  if(isPptOnlyUser()) return;
  if(FIREBASE_READY && firebase.auth && !firebase.auth().currentUser) return;
  const email = (firebaseUser && firebaseUser.email ? firebaseUser.email : '').toLowerCase().trim();
  const isMaster = email === 'johnpaulinso123@gmail.com' || email === 'johnpaulinso2317@gmail.com';
  if(!isMaster) return;
  if(bundledGsmaSynced) return;
  bundledGsmaSynced = true;
  const hasMassSongs = (state.songs || []).filter(s => !isPersonalSong(s)).length >= 20;
  const hasPersonalSongs = (state.songs || []).filter(s => isPersonalSong(s)).length >= 10;
  if(hasMassSongs && hasPersonalSongs) return;
  const misaFolder = state.categories.find(c => /misa\s*de\s*gallo/i.test(c)) || 'Misa de Gallo Songs';
  // (2026-07-13) auto-sync Personal Songs bundle for master accounts; prev: mass bundles only
  const bundles = [
    ...(!hasMassSongs ? [
      { url: './MASS%20SONGS%20BOGO%20-%20JPI.gsma', folder: null, isPersonal: false },
      { url: './MISA%20DE%20GALLO%20BOGO%20CEBU%20-%20JPI.gsma', folder: misaFolder, isPersonal: false }
    ] : []),
    ...(!hasPersonalSongs ? [
      { url: './PERSONAL%20SONGS%20-%20JPI.gsma', folder: null, isPersonal: true }
    ] : [])
  ];
  let changed = false;
  for(const b of bundles){
    try{
      const res = await fetch(b.url);
      if(!res.ok) continue;
      const text = await res.text();
      const { folderName, songs } = parseGSMA(text, b.folder);
      if(!songs.length) continue;
      if(!b.isPersonal && folderName && !state.categories.includes(folderName)){
        state.categories.push(folderName);
        await Store.saveCategories(state.categories);
        changed = true;
      }
      let personalCatsDirty = false;
      const deletedArr = await Store.getDeletedSongKeys();
      const deletedSet = new Set(deletedArr.map(k => String(k).toLowerCase()));
      const baseTime = Date.now();
      for(let i=0; i<songs.length; i++){
        const incoming = songs[i];
        if(b.isPersonal){
          incoming.library = 'personal';
          incoming.massParts = [];
          (incoming.categories || []).forEach(c => {
            if(c && !state.personalCategories.includes(c)){
              state.personalCategories.push(c);
              personalCatsDirty = true;
            }
          });
          if(incoming.artist) registerPersonalArtist(incoming.artist);
        }
        const incClean = cleanSongTitleForDisplay(incoming.title).toLowerCase();
        if(deletedSet.has(incClean) || (incoming.importedGuid && deletedSet.has(incoming.importedGuid.toLowerCase()))) {
          continue;
        }
        let existingIdx = -1;
        if(incoming.importedGuid){
          existingIdx = state.songs.findIndex(s => s.importedGuid === incoming.importedGuid);
        }
        if(existingIdx < 0){
          existingIdx = state.songs.findIndex(s => {
            if(!s || !s.title) return false;
            if(!!b.isPersonal !== isPersonalSong(s)) return false;
            return s.title === incoming.title || cleanSongTitleForDisplay(s.title).toLowerCase() === incClean;
          });
        }
        if(existingIdx >= 0){
          const cur = state.songs[existingIdx];
          // (2026-07-13) preserve user folders in syncBundledGSMA; prev: forced bundle folder
          let itemChanged = false;
          if(incoming.importedGuid && !cur.importedGuid){
            cur.importedGuid = incoming.importedGuid;
            itemChanged = true;
          }
          if(!Array.isArray(cur.categories)){
            cur.categories = folderName ? [folderName] : [];
            itemChanged = true;
          }
          if(itemChanged){
            await Store.saveSong(cur);
            changed = true;
          }
        } else {
          const fresh = { ...incoming, id: uid(), dateAdded: baseTime - (songs.length - i) * 10 };
          delete fresh._hasCbpMeta;
          state.songs.push(fresh);
          await Store.saveSong(fresh);
          changed = true;
        }
      }
      if(personalCatsDirty){
        LocalAdapter.save('meta:personalCategories', state.personalCategories);
        await Store.savePersonalCategories(state.personalCategories);
        changed = true;
      }
    }catch(e){}
  }
  ensureGreatAmenMigration();
  if(changed) render();
}

// (2026-07-13) add no-referrer & initial fallback for Google avatar; prev: bare img
function profileAvatarHtml(){
  const name = firebaseUser ? (firebaseUser.displayName || firebaseUser.email || 'Choir') : 'Guest';
  const letter = escapeHtml((name[0] || 'C').toUpperCase());
  if(firebaseUser && firebaseUser.photoURL){
    return `<img src="${escapeHtml(firebaseUser.photoURL)}" class="profile-avatar" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=&quot;profile-avatar&quot;>${letter}</div>'"/>`;
  }
  return `<div class="profile-avatar">${letter}</div>`;
}
// (2026-07-13) profile dropdown with light mode & app settings; prev: folder order only
function profileDropdownHtml(){
  if(!state.profileMenuOpen) return '';
  const userName = firebaseUser ? (firebaseUser.displayName || 'Choir Director') : 'Guest User';
  const userEmail = firebaseUser ? (firebaseUser.email || (firebaseUser.isAnonymous ? 'Guest Account' : '')) : 'Local Storage Mode';
  return `
    <div class="profile-dropdown" id="profile-dropdown">
      <div class="profile-dropdown-header">
        <div style="font-weight:700;font-size:13.5px;color:var(--text);">${escapeHtml(userName)}</div>
        ${userEmail ? `<div style="font-size:11px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;">${escapeHtml(userEmail)}</div>` : ''}
        <div style="font-size:10px;color:var(--accent);font-weight:700;margin-top:3px;">&#9729; Database Synced</div>
      </div>
      <div class="dropdown-divider"></div>
      <div class="dropdown-item" id="menu-toggle-theme">
        <span class="dropdown-icon">${state.theme === 'light' ? '&#9789;' : '&#9728;'}</span>
        <div>
          <div style="font-weight:600;">${state.theme === 'light' ? 'Dark Mode' : 'Light Mode'}</div>
          <div class="dropdown-subtext">Switch color appearance</div>
        </div>
      </div>
      <!-- (2026-07-13) clean single-line BIS/ENG switch row in profile dropdown; prev: wrapped 2-line subtext -->
      <div class="dropdown-lang-row" id="menu-mass-lang-row">
        <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
          <span class="dropdown-icon"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></span>
          <div style="min-width:0;">
            <div style="font-weight:600;white-space:nowrap;">Mass Responses</div>
            <div class="dropdown-subtext" style="white-space:nowrap;">PPT &amp; Cues</div>
          </div>
        </div>
        <div class="mass-lang-toggle is-compact" id="dropdown-mass-lang-toggle" data-lang="${getMassLang()==='english'?'english':'bisaya'}" role="group" aria-label="Mass responses language">
          <span class="mass-lang-thumb" aria-hidden="true"></span>
          <button type="button" class="mass-lang-opt" data-lang-opt="bisaya">BIS</button>
          <button type="button" class="mass-lang-opt" data-lang-opt="english">ENG</button>
        </div>
      </div>
      <div class="dropdown-item" id="menu-open-settings">
        <span class="dropdown-icon">&#9881;</span>
        <div>
          <div style="font-weight:600;">App Settings</div>
          <div class="dropdown-subtext">Screen keep awake & display</div>
        </div>
      </div>
      <div class="dropdown-divider"></div>
      <div class="dropdown-item" id="menu-sort-folders">
        <span class="dropdown-icon">&#128193;</span>
        <div>
          <div style="font-weight:600;">Folder Order & Sorting</div>
          <div class="dropdown-subtext">Adjust sorting or custom reorder</div>
        </div>
      </div>
      <div class="dropdown-item" id="menu-sort-massparts">
        <span class="dropdown-icon">&#10022;</span>
        <div>
          <div style="font-weight:600;">Mass Parts Settings</div>
          <div class="dropdown-subtext">Fixed liturgical Mass order</div>
        </div>
      </div>
      <!-- (2026-07-13) add trash bin menu item in profile dropdown; prev: none -->
      <div class="dropdown-item" id="menu-open-trash">
        <span class="dropdown-icon" style="color:var(--text-dim);">${iconTrash()}</span>
        <div style="flex:1;">
          <div style="font-weight:600;display:flex;align-items:center;justify-content:space-between;">
            <span>Trash Bin</span>
            <span class="chip-count" style="font-size:11px;padding:1px 6px;border-radius:10px;background:rgba(255,255,255,0.08);">${(state.trash||[]).length}</span>
          </div>
          <div class="dropdown-subtext">Restore accidentally deleted items</div>
        </div>
      </div>
      <div class="dropdown-divider"></div>
      ${Store.mode==='firebase' ? `
        <div class="dropdown-item text-danger" id="menu-signout">
          <span class="dropdown-icon">&#8677;</span>
          <span style="font-weight:600;">Sign out</span>
        </div>
      ` : `
        <div class="dropdown-item" id="menu-signin">
          <span class="dropdown-icon">&#128273;</span>
          <span style="font-weight:600;">Sign in with Google</span>
        </div>
      `}
    </div>`;
}

// (2026-07-13) per-mass-part custom order & non-alphabetical gsma order; prev: alphabetical fallback
function getCodeSortRank(title){
  const t = (title || '').trim();
  const m = /^(0?\d+)\s*\|/.exec(t);
  if(!m) return { group: 3, num: 999999 };
  const raw = m[1];
  const num = parseInt(raw, 10);
  if(raw.startsWith('0')) return { group: 0, num };
  if(num >= 700) return { group: 2, num };
  return { group: 1, num };
}

// (2026-07-13) sort by flag priority then alphabetical title; prev: getCodeSortRank
function sortSongsArray(arr, massPart){
  return arr.slice().sort((a,b)=>{
    if(state.sortBy==='massflow' || !state.sortBy || state.sortBy==='flag'){
      const ordA = (massPart && a.partOrders && a.partOrders[massPart]!==undefined) ? a.partOrders[massPart] : a.sortOrder;
      const ordB = (massPart && b.partOrders && b.partOrders[massPart]!==undefined) ? b.partOrders[massPart] : b.sortOrder;
      if(ordA!==undefined && ordB!==undefined && ordA!==ordB) return ordA - ordB;
      if(ordA!==undefined && ordB===undefined) return -1;
      if(ordA===undefined && ordB!==undefined) return 1;
      const fA = getSongFlagRank(a);
      const fB = getSongFlagRank(b);
      if(fA !== fB) return fA - fB;
      const titleCmp = cleanSongTitleForDisplay(a.title).localeCompare(cleanSongTitleForDisplay(b.title));
      if(titleCmp !== 0) return titleCmp;
      if(a.dateAdded !== b.dateAdded) return (a.dateAdded||0) - (b.dateAdded||0);
      return 0;
    }
    if(state.sortBy==='code'){
      const fA = getSongFlagRank(a);
      const fB = getSongFlagRank(b);
      if(fA !== fB) return fA - fB;
      return cleanSongTitleForDisplay(a.title).localeCompare(cleanSongTitleForDisplay(b.title));
    }
    // (2026-07-13) support A-Z and Z-A alphabetical sorting; prev: A-Z only
    if(state.sortBy==='title' || state.sortBy==='alpha') return cleanSongTitleForDisplay(a.title).localeCompare(cleanSongTitleForDisplay(b.title));
    if(state.sortBy==='title-desc') return cleanSongTitleForDisplay(b.title).localeCompare(cleanSongTitleForDisplay(a.title));
    if(state.sortBy==='artist') return (a.artist||'').localeCompare(b.artist||'');
    if(state.sortBy==='date') return b.dateAdded - a.dateAdded;
    if(state.sortBy==='key') return (getEffectiveSongKey(a)).localeCompare(getEffectiveSongKey(b));
    return 0;
  });
}

// (2026-07-13) support folder swipe peek with category override; prev: current
function getFilteredSongsForCurrentView(catOverride){
  syncLiturgicalDialogues(false);
  // (2026-07-13) isolate Personal/Non-Mass library & enforce master-only access; prev: open
  if(state.libraryMode === 'personal' && !canAccessPersonalLibrary()) state.libraryMode = 'mass';
  const inPersonal = state.libraryMode === 'personal' && canAccessPersonalLibrary();
  let songs = state.songs.filter(s => inPersonal ? isPersonalSong(s) : !isPersonalSong(s));
  const effectiveCat = catOverride !== undefined ? catOverride : state.filterCat;
  const hasSearchQuery = catOverride === undefined && !!(state.search && state.search.trim());
  // (2026-07-13) search across all songs regardless of active folder; prev: folder only
  if(hasSearchQuery){
    // Skip folder/setlist/massPart/flag filter so search checks every song
  // (2026-07-13) support artist: peek override for swiping between artists; prev: flag only
  } else if(typeof catOverride === 'string' && catOverride.startsWith('artist:')){
    const targetA = catOverride.slice(7).toLowerCase().trim();
    songs = songs.filter(s => ((s.artist || '').trim().toLowerCase() || 'unknown artist') === targetA);
  } else if(typeof catOverride === 'string' && catOverride.startsWith('flag:')){
    const fKey = catOverride.slice(5);
    if(fKey === 'all'){
      songs = songs.filter(s => getSongFlag(s) !== null);
    } else {
      songs = songs.filter(s => {
        const f = getSongFlag(s);
        return f && f.key === fKey;
      });
    }
  } else if(state.filterSetlistId && catOverride === undefined){
    const sl = state.setlists.find(s=>String(s.id)===String(state.filterSetlistId));
    if(sl && Array.isArray(sl.items)){
      const ids = sl.items.filter(it=>it.type==='song'&&it.songId).map(it=>it.songId);
      const reg = ids.map(id=>state.songs.find(s=>s.id===id)).filter(Boolean);
      const litAll = state.songs.filter(s=>s.id && String(s.id).startsWith('lit-'));
      songs = reg.concat(litAll);
    } else {
      const litAll = state.songs.filter(s=>s.id && String(s.id).startsWith('lit-'));
      songs = litAll.slice();
    }
  } else if(state.filterFlag && catOverride === undefined){
    if(state.filterFlag === 'all'){
      songs = songs.filter(s => getSongFlag(s) !== null);
    } else {
      songs = songs.filter(s => {
        const f = getSongFlag(s);
        return f && f.key === state.filterFlag;
      });
    }
  } else if(state.filterMassPart && catOverride === undefined){
    songs = songs.filter(s=>(s.massParts||[]).includes(state.filterMassPart));
  } else if(inPersonal && state.filterArtist && catOverride === undefined){
    const targetA = state.filterArtist.toLowerCase().trim();
    songs = songs.filter(s => ((s.artist || '').trim().toLowerCase() || 'unknown artist') === targetA);
  } else if(effectiveCat==='Favorites'){
    songs = songs.filter(s=>s.favorite);
  } else if(effectiveCat!=='All'){
    // (2026-07-13) exclude lit dialogues in Personal mode folders; prev: appended always
    const folderReg = songs.filter(s=>!(s.id && String(s.id).startsWith('lit-')) && (s.categories||[]).includes(effectiveCat));
    if(inPersonal){
      songs = folderReg;
    } else {
      const litAll = state.songs.filter(s=>s.id && String(s.id).startsWith('lit-'));
      songs = folderReg.concat(litAll);
    }
  }
  // (2026-07-13) filter favorited only songs when toggle active; prev: none
  if(state.favOnly && catOverride === undefined){
    songs = songs.filter(s=>s.favorite);
  }
  if(state.search.trim() && catOverride === undefined){
    // (2026-07-13) search ignoring commas, dots & punctuation; prev: raw includes
    const cleanSearchPunct = s => (s || '').toLowerCase().replace(/[^a-z0-9\s]/gi, ' ').replace(/\s+/g, ' ').trim();
    const qTokens = cleanSearchPunct(state.search).split(' ').filter(Boolean);
    songs = songs.filter(s => {
      const combined = cleanSearchPunct(s.title + ' ' + (s.artist||'') + ' ' + (s.sectionTitle||'') + ' ' + (s.body||''));
      return qTokens.every(tok => combined.includes(tok));
    });
  }
  return songs;
}

function matchesAnchorPart(mpName, anchorPart){
  if(!mpName || !anchorPart) return false;
  if(mpName.toLowerCase() === anchorPart.toLowerCase()) return true;
  const cueA = findMassPartCue(mpName);
  const cueB = findMassPartCue(anchorPart);
  return !!(cueA && cueB && cueA === cueB);
}

// (2026-07-13) match songs to mass part for picker; prev: exact massParts only
function isSongMatchingMassPart(s, targetMp){
  if(!s || !targetMp) return false;
  const parts = (s.massParts || []).map(p => (p||'').trim().toLowerCase());
  const t = targetMp.trim().toLowerCase();
  if(parts.includes(t)) return true;
  if(t === 'sanctus' || t === 'santos'){
    if(parts.includes('sanctus') || parts.includes('santos')) return true;
    if(/\b(santos|sanctus)\b/i.test(s.title)) return true;
  }
  if(t === 'kyrie'){
    if(parts.includes('kyrie') || /\b(kyrie|isugid ko|ginoo kaloy-?i|panginoon maawa ka)\b/i.test(s.title)) return true;
  }
  if(t === 'gloria'){
    if(parts.includes('gloria') || /\b(gloria|himaya|papuri)\b/i.test(s.title)) return true;
  }
  if(t === 'great amen' || t === 'amen'){
    if(parts.includes('great amen') || parts.includes('amen')) return true;
    if(/\bamen\b/i.test(s.title) && !/\b(mag-?ampo|pasiuna)\b/i.test(s.title)) return true;
  }
  if(t === 'lamb of god' || t === 'agnus dei' || t === 'kordero'){
    if(parts.includes('lamb of god') || parts.includes('agnus dei') || parts.includes('kordero')) return true;
    if(/\b(kordero|agnus dei|lamb of god)\b/i.test(s.title)) return true;
  }
  if(t === 'our father' || t === 'amahan namo' || t === 'ama namin'){
    if(parts.includes('our father') || parts.includes('amahan namo') || parts.includes('ama namin')) return true;
    if(/\b(amahan namo|ama namin|our father|pater noster)\b/i.test(s.title)) return true;
  }
  if(t === 'memorial acclamation' || t === 'acclamation'){
    if(parts.includes('memorial acclamation') || parts.includes('acclamation')) return true;
    if(/\b(si kristo namatay|si kristo ay namatay|anamnesis|memorial acclamation)\b/i.test(s.title)) return true;
  }
  if(t === 'entrance'){
    if(parts.includes('entrance') || parts.includes('entrance song') || parts.includes('pasiuna')) return true;
  }
  if(t === 'offertory'){
    if(parts.includes('offertory') || parts.includes('halad') || parts.includes('pag-aalay')) return true;
  }
  if(t === 'communion'){
    if(parts.includes('communion') || parts.includes('kalawat') || parts.includes('pakikinabang')) return true;
  }
  if(t === 'recessional'){
    if(parts.includes('recessional') || parts.includes('panapos')) return true;
  }
  if(t === 'responsorial psalm' || t === 'psalm'){
    if(parts.includes('responsorial psalm') || parts.includes('psalm') || parts.includes('salmo')) return true;
    if(/\b(salmo|psalm)\b/i.test(s.title)) return true;
  }
  if(t === 'gospel acclamation' || t === 'alleluia'){
    if(parts.includes('gospel acclamation') || parts.includes('alleluia') || parts.includes('aleluya')) return true;
    if(/\b(alleluia|aleluya|gospel acclamation)\b/i.test(s.title)) return true;
  }
  return false;
}

// (2026-07-13) rank search results Title > Artist > Lyrics & isolate single filterMassPart; prev: A-Z/all parts
function getOrderedSongSections(songs, catOverride){
  const rawSearch = (catOverride === undefined && state.search) ? state.search.trim() : '';
  if(rawSearch){
    const cleanP = s => (s || '').toLowerCase().replace(/[^a-z0-9\s]/gi, ' ').replace(/\s+/g, ' ').trim();
    const qNorm = cleanP(rawSearch);
    const qTokens = qNorm.split(' ').filter(Boolean);
    const titleBuckets = [], artistBuckets = [], lyricBuckets = [];
    songs.forEach(s => {
      const dispTitle = cleanSongTitleForDisplay(s.title || '');
      const cTitle = cleanP(dispTitle);
      const rTitle = cleanP(s.title || '');
      const cArtist = cleanP(s.artist || '');
      const cBody = cleanP((s.sectionTitle || '') + ' ' + (s.body || ''));
      let tScore = -1;
      if(cTitle === qNorm || rTitle === qNorm) tScore = 0;
      else if(cTitle.startsWith(qNorm) || rTitle.startsWith(qNorm)) tScore = 1;
      else if(cTitle.includes(qNorm) || rTitle.includes(qNorm)) tScore = 2;
      else if(qTokens.length > 1 && qTokens.every(t => cTitle.includes(t) || rTitle.includes(t))) tScore = 3;
      if(tScore >= 0){ titleBuckets.push({ s, score: tScore, name: dispTitle }); return; }
      let aScore = -1;
      if(cArtist === qNorm) aScore = 0;
      else if(cArtist.startsWith(qNorm)) aScore = 1;
      else if(cArtist.includes(qNorm)) aScore = 2;
      else if(qTokens.length > 1 && qTokens.every(t => cArtist.includes(t))) aScore = 3;
      if(aScore >= 0){ artistBuckets.push({ s, score: aScore, name: dispTitle }); return; }
      const lScore = cBody.includes(qNorm) ? 0 : 1;
      lyricBuckets.push({ s, score: lScore, name: dispTitle });
    });
    const sortBucket = (arr) => arr.sort((a, b) => a.score !== b.score ? a.score - b.score : a.name.localeCompare(b.name)).map(x => x.s);
    const out = [];
    if(titleBuckets.length) out.push({ title: 'Title Matches', isLiturgical: false, optionalLit: false, massPart: null, songs: sortBucket(titleBuckets) });
    if(artistBuckets.length) out.push({ title: 'Artist Matches', isLiturgical: false, optionalLit: false, massPart: null, songs: sortBucket(artistBuckets) });
    if(lyricBuckets.length) out.push({ title: 'Lyrics Matches', isLiturgical: false, optionalLit: false, massPart: null, songs: sortBucket(lyricBuckets) });
    return out;
  }
  // (2026-07-13) group Personal/Non-Mass songs A-Z instead of Mass Parts; prev: mass only
  if(state.libraryMode === 'personal'){
    const sorted = songs.slice().sort((a,b)=> cleanSongTitleForDisplay(a.title||'').localeCompare(cleanSongTitleForDisplay(b.title||'')));
    const map = new Map();
    sorted.forEach(s => {
      const ch = (cleanSongTitleForDisplay(s.title||'').trim().charAt(0) || '#').toUpperCase();
      const letter = /[A-Z]/.test(ch) ? ch : '#';
      if(!map.has(letter)) map.set(letter, []);
      map.get(letter).push(s);
    });
    const out = [];
    // (2026-07-13) sort # numbers section at the top before A-Z; prev: bottom
    Array.from(map.keys()).sort((a,b)=> a === '#' ? -1 : (b === '#' ? 1 : a.localeCompare(b))).forEach(letter => {
      out.push({ title: letter, isLiturgical: false, optionalLit: false, massPart: null, songs: map.get(letter) });
    });
    return out;
  }
  const litMetaMap = {};
  getLiturgicalDialogueSongs().forEach((ls, idx)=>{ litMetaMap[ls.id] = { ...ls, orderIdx: idx }; });

  const litSongs = songs.filter(s=>s.id && String(s.id).startsWith('lit-')).sort((a,b)=>{
    const oa = litMetaMap[a.id] ? litMetaMap[a.id].orderIdx : 99;
    const ob = litMetaMap[b.id] ? litMetaMap[b.id].orderIdx : 99;
    return oa - ob;
  });
  const regSongs = songs.filter(s=>!(s.id && String(s.id).startsWith('lit-')));

  // (2026-07-13) show only the selected Mass Part when browsing by Mass Part; prev: showed all tagged parts
  if(state.filterMassPart && catOverride === undefined){
    const mp = state.filterMassPart;
    const onlyMpReg = sortSongsArray(regSongs, mp);
    return onlyMpReg.length > 0 ? [{ title: mp, isLiturgical: false, optionalLit: false, massPart: mp, songs: onlyMpReg }] : [];
  }
  const placedLitIds = new Set();
  const placedRegIds = new Set();
  const sections = [];

  // (2026-07-13) ensure standard mass parts in active parts; prev: rawParts
  const rawParts = (state.massParts && state.massParts.length > 0) ? [...new Set([...DEFAULT_MASS_PARTS, ...state.massParts])] : DEFAULT_MASS_PARTS;
  const activeParts = [...new Set(rawParts)].sort((a,b)=>{
    const ia = DEFAULT_MASS_PARTS.indexOf(a);
    const ib = DEFAULT_MASS_PARTS.indexOf(b);
    if(ia >= 0 && ib >= 0) return ia - ib;
    if(ia >= 0) return -1;
    if(ib >= 0) return 1;
    return 0;
  });

  // (2026-07-13) show all mass part dividers in all masses/folders; prev: setlists only
  const shouldKeepEmptyParts = !state.favOnly && !state.search?.trim() && !state.filterMassPart && !state.filterFlag;
  const coreParts = new Set(DEFAULT_MASS_PARTS.filter(p => p !== 'Other'));

  activeParts.forEach(mp=>{
    litSongs.forEach(ls=>{
      const meta = litMetaMap[ls.id] || ls;
      if(!placedLitIds.has(ls.id) && meta.anchorPos === 'before' && matchesAnchorPart(mp, meta.anchorPart)){
        placedLitIds.add(ls.id);
        sections.push({
          title: meta.sectionTitle || ls.title,
          isLiturgical: true,
          optionalLit: !!meta.optionalLit,
          litId: ls.id,
          massPart: mp,
          songs: [ls]
        });
      }
    });

    // (2026-07-13) match songs by massParts or inferral; prev: massParts only
    const mpReg = sortSongsArray(regSongs.filter(s=>(s.massParts||[]).includes(mp) || isSongMatchingMassPart(s, mp)), mp);
    if(mpReg.length > 0 || (shouldKeepEmptyParts && coreParts.has(mp))){
      mpReg.forEach(s=>placedRegIds.add(s.id));
      sections.push({
        title: mp,
        isLiturgical: false,
        optionalLit: false,
        massPart: mp,
        songs: mpReg
      });
    }

    litSongs.forEach(ls=>{
      const meta = litMetaMap[ls.id] || ls;
      if(!placedLitIds.has(ls.id) && meta.anchorPos === 'after' && matchesAnchorPart(mp, meta.anchorPart)){
        placedLitIds.add(ls.id);
        sections.push({
          title: meta.sectionTitle || ls.title,
          isLiturgical: true,
          optionalLit: !!meta.optionalLit,
          litId: ls.id,
          massPart: mp,
          songs: [ls]
        });
      }
    });
  });

  litSongs.forEach(ls=>{
    if(!placedLitIds.has(ls.id)){
      const meta = litMetaMap[ls.id] || ls;
      placedLitIds.add(ls.id);
      sections.push({
        title: meta.sectionTitle || ls.title,
        isLiturgical: true,
        optionalLit: !!meta.optionalLit,
        litId: ls.id,
        massPart: meta.anchorPart || null,
        songs: [ls]
      });
    }
  });

  const unplacedReg = sortSongsArray(regSongs.filter(s=>!placedRegIds.has(s.id)), 'Other');
  if(unplacedReg.length > 0){
    sections.push({
      title: 'General / Other Songs',
      isLiturgical: false,
      optionalLit: false,
      massPart: 'Other',
      songs: unplacedReg
    });
  }

  return sections;
}

// (2026-07-13) include/exclude songs per folder & skip excluded on swipe; prev: checkedSongIds
function getActiveScopeKey(){
  // (2026-07-13) scope key for flag browsing mode; prev: mp or cat
  if(state.filterFlag) return 'flag:' + state.filterFlag;
  return state.filterMassPart ? ('mp:' + state.filterMassPart) : (state.filterCat || 'All');
}
function isSongExcluded(s, scopeKey){
  if(!s) return false;
  const key = scopeKey || getActiveScopeKey();
  return Array.isArray(s.excludedFolders) && s.excludedFolders.includes(key);
}
// (2026-07-13) instant optimistic exclude/include with silent bg sync; prev: awaited Firestore
function toggleSongIncludeExclude(id){
  const song = state.songs.find(s=>s.id===id);
  if(!song) return;
  if(!Array.isArray(song.excludedFolders)) song.excludedFolders = [];
  const key = getActiveScopeKey();
  const idx = song.excludedFolders.indexOf(key);
  const nowExcluded = idx < 0;
  if(idx >= 0){
    song.excludedFolders.splice(idx, 1);
  } else {
    song.excludedFolders.push(key);
  }
  LocalAdapter.save('song:' + song.id, song);
  const lw = document.getElementById('list-wrap');
  if(lw){
    const prevTop = lw.scrollTop;
    lw.innerHTML = buildSongListRowsHtml();
    lw.scrollTop = prevTop;
    wireListWrapRows();
  } else {
    renderListView();
  }
  // (2026-07-13) show toast with undo on song include/exclude; prev: silent
  const scopeLabel = state.filterMassPart || state.filterCat || 'All';
  const songTitle = cleanSongTitleForDisplay(song.title);
  showToast(
    nowExcluded ? `Excluded "${songTitle}" from ${scopeLabel}` : `Included "${songTitle}" in ${scopeLabel}`,
    { undo: ()=>{ toggleSongIncludeExclude(id); } }
  );
  Store.saveSong(song).catch(err => console.warn('Background exclude sync:', err));
}

// (2026-07-13) toggle song checkmark for batch folder assignment; prev: exclude toggle
function toggleSongChecked(id){
  const idx = state.checkedSongIds.indexOf(id);
  if(idx >= 0){
    state.checkedSongIds.splice(idx, 1);
  } else {
    state.checkedSongIds.push(id);
  }
  renderListView();
}

// (2026-07-13) default none checked in edit mode & select specific songs; prev: checked all
// (2026-07-13) render wide song flag pill & cleaned title; prev: raw title
function renderSongRowHtml(s, secMassPart){
  const isExcluded = isSongExcluded(s);
  const isChecked = state.checkedSongIds.includes(s.id);
  const flag = getSongFlag(s);
  const flagPill = flag ? `<span class="song-flag-pill" style="background-color:${flag.color};" title="${flag.name} Flag"></span>` : '';
  const displayTitle = cleanSongTitleForDisplay(s.title);
  const leftControl = state.listEditMode
    ? `<button class="song-check-btn ${isChecked?'checked':''}" data-check-id="${s.id}" title="${isChecked?'Deselect':'Select'}">${isChecked?iconCheckSmall():''}</button>`
    : `<span class="fav" style="display:flex;align-items:center;">${s.favorite ? iconStar(true) : iconStar(false)}</span>`;
  const rightControl = state.listEditMode
    ? `<span class="song-drag-handle" data-drag-handle="1" title="Hold and drag to reorder">${iconDragBars()}</span>`
    : '';
  const excludedBadge = isExcluded ? `<span class="excluded-badge" title="Skipped when swiping in this folder">Excluded</span>` : '';
  // (2026-07-13) display matching lyric snippet when search term matches body; prev: none
  let lyricSnippetHtml = '';
  if(state.search && state.search.trim()){
    const q = state.search.trim().toLowerCase();
    const bodyLower = (s.body || '').toLowerCase();
    const titleLower = (s.title || '').toLowerCase();
    const artistLower = (s.artist || '').toLowerCase();
    if(!titleLower.includes(q) && !artistLower.includes(q) && bodyLower.includes(q)){
      const lines = (s.body || '').split('\n');
      for(const l of lines){
        const clean = l.replace(/^[>♩➤\s]+/, '').replace(/<[^>]+>/g, '').trim();
        if(clean && clean.toLowerCase().includes(q) && !clean.startsWith('>')){
          lyricSnippetHtml = `<div class="song-sub" style="color:var(--accent);font-style:italic;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px;">"...${escapeHtml(clean)}..."</div>`;
          break;
        }
      }
    }
  }

  return `
    <div class="song-row ${state.listEditMode?'edit-mode':''} ${isChecked?'is-checked':''} ${isExcluded?'is-excluded':''}" data-id="${s.id}" data-section-mp="${escapeHtml(secMassPart||'')}">
      ${leftControl}
      <div style="flex:1;min-width:0;">
        <div class="song-title" style="display:flex;align-items:center;min-width:0;">${flagPill}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(displayTitle)}</span>${excludedBadge}</div>
        <!-- (2026-07-13) hierarchy formatting with pipe separator; prev: dot join -->
        <div class="song-sub">${(()=>{
          const effArtist = getEffectiveSongArtist(s);
          const keyLabel = transposeKeyLabel(getEffectiveSongKey(s), s.transposeOffset||0);
          const keySub = keyLabel && keyLabel !== '—' ? ('Key ' + escapeHtml(keyLabel)) : (!isSectionDivider(s.title) ? 'Key —' : '');
          const metaPrefix = [];
          if(effArtist) metaPrefix.push(escapeHtml(effArtist));
          else if(s.artist && s.artist.trim() && s.artist.trim().toLowerCase() !== 'unknown') metaPrefix.push(escapeHtml(s.artist.trim()));
          else if(!isSectionDivider(s.title)) metaPrefix.push('Unknown');
          if(keySub) metaPrefix.push(keySub);
          const catStr = s.categories && s.categories.length ? escapeHtml(s.categories.join(', ')) : '';
          if(metaPrefix.length && catStr) {
            return metaPrefix.join(' &middot; ') + ' <span style="opacity:0.35;margin:0 4px;">|</span> ' + catStr;
          } else if(metaPrefix.length) {
            return metaPrefix.join(' &middot; ');
          } else {
            return catStr;
          }
        })()}</div>
        ${lyricSnippetHtml}
      </div>
      ${rightControl}
    </div>`;
}

// (2026-07-13) resolve current view section title for dividers; prev: none
function getCurrentViewSectionTitle(){
  if(state.filterMassPart) return state.filterMassPart;
  if(state.filterFlag){
    if(state.filterFlag === 'all') return 'Flagged Songs';
    const f = SONG_FLAGS.find(x => x.key === state.filterFlag);
    return (f ? f.name : state.filterFlag) + ' Flagged Songs';
  }
  if(state.filterCat && state.filterCat !== 'All') return state.filterCat;
  if(state.search && state.search.trim()) return 'Search Results';
  return 'All Songs';
}

// (2026-07-13) expand setlist with misal romano dialogue responses; prev: raw items
function getExpandedSetlistItemsWithLit(sl){
  if(!sl || !Array.isArray(sl.items) || sl.items.length === 0) return [];
  const items = sl.items;
  const hasLitEbanghelyo = items.some(it => it.type === 'song' && it.songId === 'lit-ebanghelyo');
  const hasLitPreface = items.some(it => it.type === 'song' && it.songId === 'lit-preface');

  if(hasLitEbanghelyo && hasLitPreface) return items;

  const out = [];
  let placedEbanghelyo = hasLitEbanghelyo;
  let placedPreface = hasLitPreface;

  const insertEbanghelyo = ()=>{
    if(placedEbanghelyo) return;
    placedEbanghelyo = true;
    out.push({ type: 'section', label: 'Ebanghelyo (Gospel) \u2022 After Gospel Acclamation', isLit: true, id: 'sec-lit-ebanghelyo' });
    out.push({ type: 'song', songId: 'lit-ebanghelyo', isLit: true, id: 'song-lit-ebanghelyo' });
  };

  const insertPreface = ()=>{
    if(placedPreface) return;
    placedPreface = true;
    out.push({ type: 'section', label: 'Pasiuna nga Pag-ampo (Preface) \u2022 Before Sanctus', isLit: true, id: 'sec-lit-preface' });
    out.push({ type: 'song', songId: 'lit-preface', isLit: true, id: 'song-lit-preface' });
  };

  for(let i = 0; i < items.length; i++){
    const it = items[i];
    const lbl = (it.label || '').toLowerCase();

    if(it.type === 'section' && (lbl.includes('sanctus') || lbl.includes('santos') || lbl.includes('memorial') || lbl.includes('great amen'))){
      if(!placedEbanghelyo) insertEbanghelyo();
      if(!placedPreface) insertPreface();
    } else if(it.type === 'section' && (lbl.includes('offertory') || lbl.includes('halad'))){
      if(!placedEbanghelyo) insertEbanghelyo();
    }

    out.push(it);

    if(it.type === 'section' && (lbl.includes('gospel') || lbl.includes('ebanghelyo') || lbl.includes('aleluya') || lbl.includes('alleluia'))){
      let j = i + 1;
      while(j < items.length && items[j].type === 'song'){
        out.push(items[j]);
        j++;
      }
      i = j - 1;
      insertEbanghelyo();
    }
  }

  if(!placedEbanghelyo) insertEbanghelyo();
  if(!placedPreface) insertPreface();

  return out;
}

// (2026-07-13) render skeleton preloader matching real song rows; prev: none
function renderSkeletonSongListHtml(){
  const titleWidths = [56, 75, 48, 68, 82, 52, 70, 44, 64];
  const subWidths = [42, 58, 36, 48, 62, 40, 54, 32, 46];
  let rowsHtml = '';
  titleWidths.forEach((tw, idx) => {
    const sw = subWidths[idx];
    rowsHtml += `
      <div class="song-row song-row-skeleton">
        <span class="fav" style="display:flex;align-items:center;">
          <span class="skeleton-shimmer" style="width:16px;height:16px;border-radius:3px;"></span>
        </span>
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;">
          <div class="song-title" style="display:flex;align-items:center;min-width:0;">
            <span class="song-flag-pill skeleton-shimmer" style="opacity:0.35;"></span>
            <span class="skeleton-shimmer" style="width:${tw}%;height:15px;border-radius:4px;"></span>
          </div>
          <div class="song-sub" style="display:flex;align-items:center;">
            <span class="skeleton-shimmer" style="width:${sw}%;height:11px;border-radius:3px;opacity:0.65;"></span>
          </div>
        </div>
      </div>`;
  });
  return `
    <div class="song-section-group song-skeleton-group">
      <div class="letter-divider" style="display:flex;align-items:center;justify-content:space-between;">
        <span class="skeleton-shimmer" style="width:120px;height:14px;border-radius:4px;"></span>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="skeleton-shimmer" style="width:64px;height:22px;border-radius:12px;"></span>
          <span class="skeleton-shimmer" style="width:36px;height:22px;border-radius:12px;"></span>
        </div>
      </div>
      ${rowsHtml}
    </div>`;
}

// (2026-07-13) support folder peek rendering with category override; prev: cur
function buildSongListRowsHtml(catOverride){
  const isPeek = catOverride !== undefined;
  // (2026-07-13) render skeleton preloader on cloud sync; prev: empty state
  if(state.loading && !isPeek && (!state.songs || state.songs.length === 0)){
    return renderSkeletonSongListHtml();
  }
  // (2026-07-13) align & balance action button pills; prev: mismatched sizes
  const favToggleBtn = isPeek ? '' : `
    <button type="button" class="fav-toggle-pill ${state.favOnly?'is-active':''}" id="btn-toggle-fav-only" title="${state.favOnly?'Show all songs' : 'Show favorited only'}">
      <span class="pill-icon-wrap">${iconStar(state.favOnly)}</span>
      <span>${state.favOnly?'Favorites':'All'}</span>
    </button>`;

  // (2026-07-13) A-Z artist directory view matching song-list style; prev: songs only
  const effViewCat = catOverride !== undefined ? catOverride : state.filterCat;
  if(state.libraryMode === 'personal' && effViewCat === 'Artists' && !state.filterArtist && !(state.search && state.search.trim())){
    const pSongs = state.songs.filter(isPersonalSong);
    const byArtist = new Map();
    pSongs.forEach(s => {
      const name = (s.artist || '').trim() || 'Unknown Artist';
      const key = name.toLowerCase();
      if(!byArtist.has(key)) byArtist.set(key, { name, count: 0, folders: new Set() });
      const rec = byArtist.get(key);
      rec.count++;
      (s.categories || []).forEach(c => { if(c) rec.folders.add(c); });
    });
    const artists = Array.from(byArtist.values()).sort((a,b)=> a.name.localeCompare(b.name));
    if(artists.length === 0){
      return '<div style="padding:48px 24px;text-align:center;color:var(--text-dim);font-size:13.5px;">No artists yet.</div>';
    }
    const grouped = new Map();
    artists.forEach(a => {
      const ch = (a.name.trim().charAt(0) || '#').toUpperCase();
      const letter = /[A-Z]/.test(ch) ? ch : '#';
      if(!grouped.has(letter)) grouped.set(letter, []);
      grouped.get(letter).push(a);
    });
    const letters = Array.from(grouped.keys()).sort((a,b)=> a === '#' ? -1 : (b === '#' ? 1 : a.localeCompare(b)));
    return letters.map(letter => {
      const itemsHtml = grouped.get(letter).map(a => {
        const folderStr = Array.from(a.folders).join(', ');
        const sub = a.count + (a.count === 1 ? ' song' : ' songs') + (folderStr ? '  &middot;  ' + escapeHtml(folderStr) : '');
        return `<div class="artist-pick-row" data-pick-artist="${escapeHtml(a.name)}" style="display:flex;align-items:center;gap:11px;padding:12px 16px;border-bottom:1px solid var(--line);cursor:pointer;transition:background .12s;">
          <div style="width:30px;height:30px;border-radius:50%;background:var(--accent-dim);color:var(--accent);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12.5px;flex-shrink:0;">${escapeHtml((a.name[0]||'?').toUpperCase())}</div>
          <div class="song-main" style="flex:1;min-width:0;">
            <div class="song-title" style="font-weight:800;">${escapeHtml(a.name.toUpperCase())}</div>
            <div class="song-sub">${sub}</div>
          </div>
          <span class="artist-pick-chevron" style="color:var(--text-dim);font-size:18px;padding-left:8px;opacity:0.7;flex-shrink:0;">&rsaquo;</span>
        </div>`;
      }).join('');
      return `<div class="song-section-group"><div class="letter-divider"><span class="letter-divider-title">${escapeHtml(letter)}</span></div>${itemsHtml}</div>`;
    }).join('');
  }
  // (2026-07-13) render setlist with mass sections & empty slots; prev: subset
  const songs = getFilteredSongsForCurrentView(catOverride);
  const sections = getOrderedSongSections(songs, catOverride);
  let rows = '';

  if(sections.length > 0){
    sections.forEach((sec, secIdx)=>{
      let secHtml = '';
      const isFirstSection = secIdx === 0;
      const toggle = (isFirstSection && !isPeek) ? favToggleBtn : '';

      const editCuePill = (isFirstSection && !isPeek && (state.filterMassPart || sec.massPart)) ? `
        <button type="button" class="fav-toggle-pill" id="btn-edit-cue-pill" data-edit-mp-cue="${escapeHtml(state.filterMassPart || sec.massPart)}" title="Edit Liturgical Cue">
          <span class="pill-icon-wrap">${iconEdit()}</span>
          <span>Edit Cue</span>
        </button>` : '';
      const rightControls = (isFirstSection && !isPeek) ? `<div style="display:flex;align-items:center;gap:6px;">${editCuePill}${toggle}</div>` : '';

      // (2026-07-13) wire letter-divider title to open masspart-picker modal; prev: plain span
      const targetMpName = sec.massPart || (DEFAULT_MASS_PARTS.find(p=>p.toLowerCase() === (sec.title||'').toLowerCase()) || sec.title);
      const canPickMp = !isPeek && targetMpName && targetMpName !== 'Other';

      if(sec.optionalLit){
        const hidden = !!state.hideOptionalCommunionLit;
        secHtml += `
          <!-- (2026-07-13) make entire letter-divider bar clickable for mass part picker; prev: title span only -->
          <div class="letter-divider ${canPickMp ? 'clickable' : ''}" ${canPickMp ? `data-open-mp-picker="${escapeHtml(targetMpName)}" role="button" tabindex="0" title="Find &amp; add songs for ${escapeHtml(targetMpName)}"` : ''} style="display:flex;align-items:center;justify-content:space-between;${canPickMp ? 'cursor:pointer;' : ''}">
            <span class="letter-divider-title ${canPickMp ? 'clickable' : ''}">&#10022; ${escapeHtml(sec.title)}</span>
            <div style="display:flex;align-items:center;gap:6px;">
              ${rightControls || toggle}
              ${!isPeek ? `<button class="cue-toggle-btn" data-toggle-opt-lit="${escapeHtml(sec.litId)}" style="padding:1px 7px;font-size:10px;">${hidden ? 'Show Page' : 'Hide Page'}</button>` : ''}
            </div>
          </div>`;
        if(!hidden){
          sec.songs.forEach(s=>{ secHtml += renderSongRowHtml(s, sec.massPart); });
        }
      } else {
        secHtml += `
          <!-- (2026-07-13) make entire letter-divider bar clickable for mass part picker; prev: title span only -->
          <div class="letter-divider ${canPickMp ? 'clickable' : ''}" ${canPickMp ? `data-open-mp-picker="${escapeHtml(targetMpName)}" role="button" tabindex="0" title="Find &amp; add songs for ${escapeHtml(targetMpName)}"` : ''} style="${isFirstSection?'display:flex;align-items:center;justify-content:space-between;':''}${canPickMp ? 'cursor:pointer;' : ''}">
            <span class="letter-divider-title ${canPickMp ? 'clickable' : ''}">${sec.isLiturgical ? '&#10022; ' : ''}${escapeHtml(sec.title)}</span>
            ${rightControls || toggle}
          </div>`;
        // (2026-07-13) empty mass part slot text for setlist or folder; prev: folder
        if(sec.songs.length === 0){
          secHtml += `<div class="empty-mass-part-slot clickable" data-open-mp-picker="${escapeHtml(targetMpName)}" role="button" tabindex="0" title="Find ${escapeHtml(sec.title)} songs" style="padding:6px 12px;font-size:11.5px;color:var(--text-dim);display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:all 0.15s ease;border-radius:8px;margin:3px 10px 5px;background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.12);">
            <span style="font-style:italic;opacity:0.65;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">No ${escapeHtml(sec.title)} song${state.filterSetlistId ? ' in this setlist' : (state.filterCat && state.filterCat !== 'All' ? ' in this folder' : '')}</span>
            <span style="color:var(--accent);font-weight:700;font-size:11px;display:inline-flex;align-items:center;gap:4px;flex-shrink:0;padding:2px 9px;border-radius:12px;background:var(--accent-dim, rgba(224,142,66,0.18));border:1px solid var(--accent);white-space:nowrap;">&plus; Select</span>
          </div>`;
        } else {
          sec.songs.forEach(s=>{ secHtml += renderSongRowHtml(s, sec.massPart); });
        }
      }
      rows += `<div class="song-section-group" data-group-mp="${escapeHtml(sec.massPart||'')}">${secHtml}</div>`;
    });
  } else {
    const viewTitle = isPeek ? catOverride : getCurrentViewSectionTitle();
    const canPickViewMp = !isPeek && (state.filterMassPart || DEFAULT_MASS_PARTS.find(p => p.toLowerCase() === (viewTitle||'').toLowerCase()));
    const targetViewMp = state.filterMassPart || canPickViewMp || viewTitle;
    rows = `
      <div class="song-section-group">
        <!-- (2026-07-13) make entire letter-divider bar clickable for mass part picker; prev: title span only -->
        <div class="letter-divider ${canPickViewMp ? 'clickable' : ''}" ${canPickViewMp ? `data-open-mp-picker="${escapeHtml(targetViewMp)}" role="button" tabindex="0" title="Find &amp; add songs for ${escapeHtml(targetViewMp)}"` : ''} style="display:flex;align-items:center;justify-content:space-between;${canPickViewMp ? 'cursor:pointer;' : ''}">
          <span class="letter-divider-title ${canPickViewMp ? 'clickable' : ''}">${escapeHtml(viewTitle)}</span>
          <div style="display:flex;align-items:center;gap:6px;">
            ${(state.filterMassPart && !isPeek) ? `
              <button type="button" class="fav-toggle-pill" id="btn-edit-cue-pill" data-edit-mp-cue="${escapeHtml(state.filterMassPart)}" title="Edit Liturgical Cue">
                <span class="pill-icon-wrap">${iconEdit()}</span>
                <span>Edit Cue</span>
              </button>` : ''}
            ${favToggleBtn}
          </div>
        </div>
        <div class="empty-state">
          ${(state.favOnly && !isPeek)
            ? 'No favorited songs found in this view.<br><button type="button" class="btn btn-secondary" id="btn-empty-clear-fav" style="margin-top:12px;font-size:12px;padding:6px 14px;border-radius:16px;">Show All Songs</button>'
            : 'No songs here yet.<br>Tap the + button to add one, or long-press a song to file it in this ' + (state.filterFlag?'flag color':(state.filterMassPart?'Mass Part':'folder')) + '.'}
        </div>
      </div>`;
  }
  return rows;
}

// (2026-07-13) wire favorited-only divider toggle & empty state reset; prev: toggle only
function wireListWrapRows(){
  // (2026-07-13) wire artist picker rows inside wireListWrapRows; prev: clobbered by song-row
  document.querySelectorAll('[data-pick-artist]').forEach(el => {
    el.onclick = (e)=>{
      e.stopPropagation();
      state.filterArtist = el.dataset.pickArtist;
      state.lastListScroll = 0;
      state._listEnterAnim = 'left';
      renderListView();
    };
  });
  // (2026-07-13) wire edit cue pill click in song list divider; prev: none
  const btnEditCuePill = document.getElementById('btn-edit-cue-pill');
  if(btnEditCuePill){
    btnEditCuePill.onclick = (e)=>{
      e.preventDefault();
      e.stopPropagation();
      openCueEditor(btnEditCuePill.dataset.editMpCue || state.filterMassPart);
    };
  }
  const btnFavOnly = document.getElementById('btn-toggle-fav-only');
  if(btnFavOnly){
    btnFavOnly.onclick = (e)=>{
      e.stopPropagation();
      e.preventDefault();
      state.favOnly = !state.favOnly;
      renderListView();
    };
  }
  const btnEmptyClear = document.getElementById('btn-empty-clear-fav');
  if(btnEmptyClear){
    btnEmptyClear.onclick = (e)=>{
      e.stopPropagation();
      e.preventDefault();
      state.favOnly = false;
      renderListView();
    };
  }
  document.querySelectorAll('[data-toggle-opt-lit]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      state.hideOptionalCommunionLit = !state.hideOptionalCommunionLit;
      renderListView();
    };
  });
  // (2026-07-13) wire empty mass part slot to open picker modal; prev: none
  document.querySelectorAll('[data-open-mp-picker]').forEach(el=>{
    el.onclick = (e)=>{
      if(e.target.closest('button')) return;
      e.stopPropagation();
      e.preventDefault();
      const mp = el.dataset.openMpPicker;
      state.modal = { type: 'masspart-picker', massPart: mp, search: '', folder: 'All' };
      render();
    };
  });
  const curWrap = document.getElementById('list-wrap');
  if(curWrap){
    curWrap.querySelectorAll('.song-row').forEach(el=>{
      wireSongRowInteractions(el, el.dataset.id, el.dataset.sectionMp);
    });
    // (2026-07-13) sync fab fade state after row rebuild; prev: un-synced
    const fab = document.getElementById('fab-add');
    if(fab){
      const canScroll = curWrap.scrollHeight > curWrap.clientHeight + 60;
      const nearBottom = (curWrap.scrollTop + curWrap.clientHeight) >= (curWrap.scrollHeight - 80);
      fab.classList.toggle('is-faded', canScroll && nearBottom);
    }
  }
}

function renderListView(animateChipScroll){
  const wasSearchFocused = document.activeElement && document.activeElement.id === 'search-input';
  const searchSelStart = wasSearchFocused ? document.activeElement.selectionStart : null;
  const searchSelEnd = wasSearchFocused ? document.activeElement.selectionEnd : null;
  const prevChipRow = document.querySelector('.chiprow');
  const prevChipScroll = prevChipRow ? prevChipRow.scrollLeft : 0;

  applyFolderTheme(state.filterCat);
  const rows = buildSongListRowsHtml();

  if(state.libraryMode === 'personal' && !canAccessPersonalLibrary()) state.libraryMode = 'mass';
  const activeLibCats = state.libraryMode === 'personal' ? (state.personalCategories || []) : state.categories;
  const cats = state.libraryMode === 'personal'
    ? ['All', 'Favorites', 'Artists', ...activeLibCats]
    : ['All', 'Favorites', ...activeLibCats];
  // (2026-07-13) render flag color chips when in flag browse mode; prev: folder chips only
  let chips = '';
  if(state.filterFlag){
    const allActive = state.filterFlag === 'all';
    const allChip = `<div class="chip ${allActive?'active':''}" data-flag-chip="all"><span class="chip-dot" style="background:var(--accent);"></span>All Flags</div>`;
    const flagChips = SONG_FLAGS.map(f=>{
      const isActive = state.filterFlag === f.key;
      const styleAttr = isActive
        ? `style="background:${f.color}26;border-color:${f.color};color:${f.color};"`
        : `style="border-color:${f.color}55;"`;
      return `<div class="chip ${isActive?'active':''}" data-flag-chip="${f.key}" ${styleAttr}><span class="chip-dot" style="background:${f.color};"></span>${f.name}</div>`;
    }).join('');
    chips = allChip + flagChips;
  } else if(state.libraryMode === 'personal' && state.filterArtist){
    // (2026-07-13) show back + scrollable artist chips for swipe/tap navigation; prev: single chip
    const _artistMap = new Map();
    state.songs.filter(isPersonalSong).forEach(s => {
      const nm = (s.artist || '').trim() || 'Unknown Artist';
      const k = nm.toLowerCase();
      if(!_artistMap.has(k)) _artistMap.set(k, nm);
    });
    const _sortedArtists = Array.from(_artistMap.values()).sort((a, b)=>{
      const ca = (a.trim().charAt(0) || '#').toUpperCase();
      const cb = (b.trim().charAt(0) || '#').toUpperCase();
      const la = /[A-Z]/.test(ca) ? ca : '#';
      const lb = /[A-Z]/.test(cb) ? cb : '#';
      if(la !== lb) return la === '#' ? -1 : (lb === '#' ? 1 : la.localeCompare(lb));
      return a.localeCompare(b);
    });
    const curArtistLower = state.filterArtist.toLowerCase().trim();
    chips = `<div class="chip" data-back-to-artists="1">&larr; Artists</div>` + _sortedArtists.map(aName => {
      const isAct = aName.toLowerCase().trim() === curArtistLower;
      return `<div class="chip ${isAct?'active':''}" data-artist-chip="${escapeHtml(aName)}">${escapeHtml(aName)}</div>`;
    }).join('');
  } else if(state.filterMassPart){
    chips = `<div class="chip active" data-back-to-folders="1">&larr; ${escapeHtml(state.filterMassPart)}</div>`;
  } else {
    const folderChipsHtml = cats.map(c=>{
      const ct = getFolderTheme(c);
      const isActive = !state.filterSetlistId && state.filterCat === c;
      const styleAttr = isActive
        ? `style="background:${ct.dim};border-color:${ct.accent};color:${ct.accent};"`
        : `style="border-color:${ct.dim};"`;
      return `<div class="chip ${isActive?'active':''}" data-cat="${escapeHtml(c)}" ${styleAttr}><span class="chip-dot" style="background:${ct.swatch};"></span>${escapeHtml(c)}</div>`;
    }).join('');

    // (2026-07-13) custom color themes for setlist chips; prev: fixed purple
    const enabledSetlists = state.setlists.filter(sl => sl.enabledInChips !== false);
    const setlistChipsHtml = enabledSetlists.map(sl => {
      // (2026-07-13) string match setlist id for active chip; prev: strict equals
      const isActive = String(state.filterSetlistId) === String(sl.id);
      const st = FOLDER_THEMES[sl.color || 'purple'] || FOLDER_THEMES.purple;
      return `<div class="chip setlist-chip ${isActive?'active':''}" data-setlist-chip="${sl.id}" style="${isActive ? `background:${st.dim};border-color:${st.accent};color:${st.accent};font-weight:700;` : `background:${st.dim};border-color:${st.accent}66;color:${st.accent};opacity:0.9;`}"><span class="chip-dot" style="background:${st.swatch};"></span><span style="display:inline-flex;align-items:center;margin-right:4px;width:12px;height:12px;color:${st.accent};">${iconSetlist()}</span>${escapeHtml(sl.name)}</div>`;
    }).join('');

    // (2026-07-13) personal mode shows personal folder chips + add folder btn; prev: mass setlists
    if(state.libraryMode === 'personal'){
      chips = folderChipsHtml + `<button class="chip-palette-btn" id="btn-add-personal-folder-chip" title="New Personal Folder" style="margin-left:3px;font-weight:800;font-size:15px;">+</button>`;
    } else {
      chips = folderChipsHtml + setlistChipsHtml + `<button class="chip-palette-btn ${enabledSetlists.length?'active':''}" id="btn-toggle-chips-setlists" title="Enable / Disable Setlists in Chips" style="margin-left:3px;color:#a855f7;">${iconSetlist()}</button><button class="chip-palette-btn" id="btn-goto-folders" title="Folders & Sort Chips" style="margin-left:3px;">${iconFolder()}</button>`;
    }
  }

  // (2026-07-13) string match setlist id for theme bar; prev: s.id===filterId
  const activeSlObj = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
  const activeThemeKey = activeSlObj
    ? (activeSlObj.color || 'purple')
    : ((state.folderColors && state.folderColors[state.filterCat]) || 'gold');
  const colorBarTargetName = activeSlObj ? activeSlObj.name : (state.filterCat || 'All');
  const colorBarHtml = (!state.filterFlag && state.showChipColorPicker) ? `
    <div class="chip-color-bar">
      <span class="chip-color-label">Theme for "${escapeHtml(colorBarTargetName)}":</span>
      <div class="chip-color-swatches">
        ${Object.values(FOLDER_THEMES).map(t=>`
          <button class="theme-swatch-btn ${activeThemeKey===t.key?'selected':''}" data-pick-folder-color="${t.key}" title="${t.label}" style="background:${t.swatch};"></button>
        `).join('')}
      </div>
    </div>` : '';

  // (2026-07-13) display active flag name or Flags in header; prev: folder only
  const activeSetlist = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
  const headerTitle = activeSetlist
    ? escapeHtml(activeSetlist.name)
    : (state.filterFlag
        ? (state.filterFlag === 'all' ? 'Flags' : `${(SONG_FLAGS.find(x=>x.key===state.filterFlag)||{}).name || ''} Flag`)
        : (state.libraryMode === 'personal' && state.filterArtist ? escapeHtml(state.filterArtist) : (state.filterMassPart ? escapeHtml(state.filterMassPart) : (state.filterCat==='All' ? (state.libraryMode === 'personal' ? 'Other Songs' : 'My Songbook') : escapeHtml(state.filterCat)))));
  const existingListWrap = document.getElementById('list-wrap');
  // (2026-07-13) fallback to state.lastListScroll when list-wrap was unmounted; prev: 0
  const prevListScroll = existingListWrap ? existingListWrap.scrollTop : (state.lastListScroll || 0);

  // (2026-07-13) support artist, folder & flag horizontal swiping; prev: folder/flag only
  const isSearching = state.searchActive || !!(state.search && state.search.trim());
  const canSwipeArtists = !isSearching && !state.listEditMode && !state.filterMassPart && !state.filterFlag && !state.filterSetlistId && state.libraryMode === 'personal' && !!state.filterArtist;
  let prevArtist = null, nextArtist = null;
  if(canSwipeArtists){
    const _aMap = new Map();
    state.songs.filter(isPersonalSong).forEach(s => {
      const nm = (s.artist || '').trim() || 'Unknown Artist';
      const k = nm.toLowerCase();
      if(!_aMap.has(k)) _aMap.set(k, nm);
    });
    const _aSorted = Array.from(_aMap.values()).sort((a, b)=>{
      const ca = (a.trim().charAt(0) || '#').toUpperCase();
      const cb = (b.trim().charAt(0) || '#').toUpperCase();
      const la = /[A-Z]/.test(ca) ? ca : '#';
      const lb = /[A-Z]/.test(cb) ? cb : '#';
      if(la !== lb) return la === '#' ? -1 : (lb === '#' ? 1 : la.localeCompare(lb));
      return a.localeCompare(b);
    });
    const curAIdx = _aSorted.findIndex(n => n.toLowerCase().trim() === String(state.filterArtist || '').toLowerCase().trim());
    if(curAIdx > 0) prevArtist = _aSorted[curAIdx - 1];
    if(curAIdx >= 0 && curAIdx < _aSorted.length - 1) nextArtist = _aSorted[curAIdx + 1];
  }
  const canSwipeCats = !isSearching && !state.listEditMode && !state.filterMassPart && !state.filterFlag && !state.filterSetlistId && !state.filterArtist;
  const currentCatIdx = Math.max(0, cats.indexOf(state.filterCat || 'All'));
  const prevCat = canSwipeCats && currentCatIdx > 0 ? cats[currentCatIdx - 1] : null;
  const nextCat = canSwipeCats && currentCatIdx < cats.length - 1 ? cats[currentCatIdx + 1] : null;
  const flagKeys = ['all', ...SONG_FLAGS.map(f=>f.key)];
  const canSwipeFlags = !isSearching && !state.listEditMode && !state.filterMassPart && !state.filterSetlistId && !!state.filterFlag;
  const currentFlagIdx = canSwipeFlags ? Math.max(0, flagKeys.indexOf(state.filterFlag)) : 0;
  const prevFlag = canSwipeFlags && currentFlagIdx > 0 ? flagKeys[currentFlagIdx - 1] : null;
  const nextFlag = canSwipeFlags && currentFlagIdx < flagKeys.length - 1 ? flagKeys[currentFlagIdx + 1] : null;
  const peekPrevHtml = prevArtist ? `<div class="list-peek is-prev" id="list-peek-prev">${buildSongListRowsHtml('artist:' + prevArtist)}</div>` : (prevCat ? `<div class="list-peek is-prev" id="list-peek-prev">${buildSongListRowsHtml(prevCat)}</div>` : (prevFlag ? `<div class="list-peek is-prev" id="list-peek-prev">${buildSongListRowsHtml('flag:' + prevFlag)}</div>` : ''));
  const peekNextHtml = nextArtist ? `<div class="list-peek is-next" id="list-peek-next">${buildSongListRowsHtml('artist:' + nextArtist)}</div>` : (nextCat ? `<div class="list-peek is-next" id="list-peek-next">${buildSongListRowsHtml(nextCat)}</div>` : (nextFlag ? `<div class="list-peek is-next" id="list-peek-next">${buildSongListRowsHtml('flag:' + nextFlag)}</div>` : ''));
  app.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" id="btn-open-sidebar">${iconMenu()}</button>
      ${isSearching ? `
        <div class="topbar-search-box">
          <span style="color:var(--text-dim);display:flex;align-items:center;margin-right:6px;flex-shrink:0;">${iconSearch()}</span>
          <input id="search-input" placeholder="Search title, artist or lyrics..." value="${escapeHtml(state.search)}" autocomplete="off" spellcheck="false"/>
          ${state.search ? `
            <button type="button" class="search-clear-btn" id="btn-clear-search" title="Clear search">${iconClose()}</button>
          ` : `
            <button type="button" class="search-clear-btn" id="btn-close-search" title="Close search">${iconClose()}</button>
          `}
        </div>
      ` : `
        <h1>${headerTitle}</h1>
      `}
      <div style="display:flex;align-items:center;gap:3px;position:relative;">
        ${state.listEditMode && state.checkedSongIds.length > 0 ? `
          <button class="icon-btn" id="btn-add-checked-to-folder" title="Add Selected Songs to Folder" style="color:var(--accent);">${iconFolder()}</button>
          <button class="icon-btn" id="btn-delete-checked" title="Delete Checked Songs" style="color:var(--danger);">${iconTrash()}</button>
        ` : ''}
        <!-- (2026-07-13) hide search icon when search bar visible; prev: icon shown -->
        ${(!state.listEditMode && !isSearching) ? `
          <button class="icon-btn" id="btn-search-toggle" title="Search Songs">${iconSearch()}</button>
        ` : ''}
        <!-- (2026-07-13) remove edit cue button from topbar header; prev: shown -->
        <button class="${state.listEditMode?'btn-done-edit':'icon-btn'}" id="btn-edit-list" title="${state.listEditMode?'Done Editing':'Edit & Reorder Songs'}" ${state.listEditMode ? 'style="background:var(--accent);color:#0f1115;border:none;font-weight:800;font-size:12px;padding:5px 12px;border-radius:16px;min-height:30px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;box-shadow:0 2px 8px var(--accent-dim);"' : ''}>
          ${state.listEditMode ? `${iconCheck()}<span>Done</span>` : iconEdit()}
        </button>
        <!-- (2026-07-13) remove btn-manage-cats from topbar; prev: icon-btn folder -->
        <button class="profile-btn" id="btn-profile-menu" title="Profile & Settings">${profileAvatarHtml()}</button>
        ${profileDropdownHtml()}
      </div>
    </div>
    <div class="chiprow">${chips}</div>
    ${colorBarHtml}
    <!-- (2026-07-13) list slider container with folder peek; prev: direct list-wrap -->
    <div class="list-slider-container" id="list-slider-container">
      <div class="ptr-indicator ${window._ptrSyncingActive ? 'is-syncing' : ''}" id="ptr-indicator" aria-hidden="true" style="${window._ptrSyncingActive ? 'transform:translateY(14px);opacity:1;' : ''}"><div class="ptr-badge"><span class="ptr-spinner"></span></div></div>
      <div class="list-slider-track" id="list-slider-track">
        <!-- (2026-07-13) render folder & flag peeks; prev: folder peek only -->
        ${peekPrevHtml}
        <div class="list-wrap ${state.listEditMode?'in-edit-mode':''} ${state._listEnterAnim==='left'?'anim-slide-in-left':(state._listEnterAnim==='right'?'anim-slide-in-right':'')}" id="list-wrap">${rows}</div>
        ${peekNextHtml}
      </div>
    </div>
    ${!state.modal && state.listEditMode && state.checkedSongIds.length > 0 ? `
      <!-- (2026-07-13) fix batch bar buttons sizing; prev: oversized btn classes -->
      <div class="batch-action-bar" id="batch-action-bar">
        <span class="batch-count-pill">${state.checkedSongIds.length} selected</span>
        <!-- (2026-07-13) batch setlist actions when setlist active; prev: folder only -->
        ${state.filterSetlistId ? `
          <button type="button" class="batch-btn batch-btn-folder" id="btn-batch-add-setlist" title="Add to Setlist">
            ${iconSetlist()}
            <span>Setlist</span>
          </button>
        ` : `
          <button type="button" class="batch-btn batch-btn-folder" id="btn-batch-add-folder" title="Add to Folder">
            ${iconFolder()}
            <span>Folder</span>
          </button>
        `}
        <button type="button" class="batch-btn batch-btn-export" id="btn-batch-export" title="Export Selected">
          ${iconExport()}
          <span>Export</span>
        </button>
        <button type="button" class="batch-btn batch-btn-delete" id="btn-batch-delete" title="${state.filterSetlistId ? 'Remove Selected from Setlist' : 'Delete Selected'}">
          ${iconTrash()}
          <span>${state.filterSetlistId ? 'Remove' : 'Delete'}</span>
        </button>
        <button type="button" class="batch-close-btn" id="btn-batch-cancel" title="Clear selection">
          ${iconClose()}
        </button>
      </div>
    ` : (state.listEditMode ? '' : '<button class="fab" id="fab-add">+</button>')}
    ${sidebarHtml()}
    ${modalHtml()}
  `;

  // (2026-07-13) sync persistent docked sidebar state; prev: drawer only
  if(isTabletOrDesktopHorizontal()){
    app.classList.add('has-docked-sidebar');
    if(state.sidebarCollapsed){
      app.classList.add('sidebar-collapsed');
    } else {
      app.classList.remove('sidebar-collapsed');
    }
  } else {
    app.classList.remove('has-docked-sidebar', 'sidebar-collapsed');
  }

  state._listEnterAnim = null;
  // (2026-07-13) restore scroll position & record live scroll offsets; prev: single check
  const initialLw = document.getElementById('list-wrap');
  if(initialLw){
    // (2026-07-13) force instant scroll restore on list return; prev: animated
    if(prevListScroll > 0){
      initialLw.style.scrollBehavior = 'auto';
      if(typeof initialLw.scrollTo === 'function'){
        initialLw.scrollTo({ top: prevListScroll, behavior: 'instant' });
      } else {
        initialLw.scrollTop = prevListScroll;
      }
      requestAnimationFrame(()=>{
        if(initialLw && initialLw.scrollTop !== prevListScroll){
          initialLw.scrollTop = prevListScroll;
        }
      });
    }
    // (2026-07-13) keep FAB always active & blur search only on user drag/wheel; prev: blurred on filter shrink
    const blurSearchOnUserScroll = () => {
      if(Date.now() < (window._suppressSearchBlurUntil || 0)) return;
      if(document.activeElement && document.activeElement.id === 'search-input'){
        document.activeElement.blur();
      }
    };
    initialLw.addEventListener('touchmove', blurSearchOnUserScroll, { passive: true });
    initialLw.addEventListener('wheel', blurSearchOnUserScroll, { passive: true });
    initialLw.addEventListener('scroll', ()=>{
      state.lastListScroll = initialLw.scrollTop;
    }, { passive: true });

    // (2026-07-13) hidden pull-to-refresh that verifies Firestore push & sync; prev: none
    const ptrEl = document.getElementById('ptr-indicator');
    const ptrLbl = ptrEl ? ptrEl.querySelector('.ptr-label') : null;
    const ptrSpin = ptrEl ? ptrEl.querySelector('.ptr-spinner') : null;
    let ptrStartX = 0, ptrStartY = 0, ptrPull = 0, ptrTracking = false, ptrSyncing = false;
    const resetPtr = ()=>{
      const livePtr = document.getElementById('ptr-indicator') || ptrEl;
      if(!livePtr) return;
      livePtr.classList.remove('is-dragging', 'is-ready', 'is-syncing');
      livePtr.style.transform = 'translateY(-48px)';
      livePtr.style.opacity = '0';
      const liveSpin = livePtr.querySelector('.ptr-spinner');
      if(liveSpin) liveSpin.style.transform = '';
    };
    initialLw.addEventListener('touchstart', (e)=>{
      if(ptrSyncing || !ptrEl || !e.touches || e.touches.length !== 1) return;
      if(initialLw.scrollTop > 1) return;
      ptrStartX = e.touches[0].clientX;
      ptrStartY = e.touches[0].clientY;
      ptrPull = 0;
      ptrTracking = true;
    }, { passive: true });
    initialLw.addEventListener('touchmove', (e)=>{
      if(!ptrTracking || ptrSyncing || !ptrEl || !e.touches || e.touches.length !== 1) return;
      if(initialLw.scrollTop > 1){ ptrTracking = false; ptrPull = 0; resetPtr(); return; }
      const dx = e.touches[0].clientX - ptrStartX;
      const dy = e.touches[0].clientY - ptrStartY;
      if(Math.abs(dx) > Math.abs(dy) * 1.1 && Math.abs(dx) > 10){
        ptrTracking = false; ptrPull = 0; resetPtr(); return;
      }
      if(dy > 14 && dy > Math.abs(dx) * 1.4){
        ptrPull = Math.min(84, (dy - 14) * 0.5);
        ptrEl.classList.add('is-dragging');
        ptrEl.classList.toggle('is-ready', ptrPull >= 44);
        const dropY = Math.round(-36 + Math.min(62, ptrPull * 0.92));
        ptrEl.style.transform = 'translateY(' + dropY + 'px)';
        ptrEl.style.opacity = String(Math.min(1, ptrPull / 34));
        if(ptrSpin) ptrSpin.style.transform = 'rotate(' + Math.round(ptrPull * 5) + 'deg)';
      }
    }, { passive: true });
    const finishPtr = async ()=>{
      if(!ptrTracking) return;
      ptrTracking = false;
      const shouldSync = ptrPull >= 44;
      ptrPull = 0;
      if(!shouldSync || !ptrEl){ resetPtr(); return; }
      ptrSyncing = true;
      window._ptrSyncingActive = true;
      ptrEl.classList.remove('is-dragging', 'is-ready');
      ptrEl.classList.add('is-syncing');
      ptrEl.style.transform = 'translateY(14px)';
      ptrEl.style.opacity = '1';
      if(ptrSpin) ptrSpin.style.transform = '';
      const spinStart = Date.now();
      try{
        if(Store.mode === 'firebase' && typeof firebase !== 'undefined' && firebase.firestore){
          if(typeof navigator !== 'undefined' && navigator.onLine === false){
            await new Promise(r => setTimeout(r, 650));
            showToast('Offline — changes saved locally, will sync when online');
          } else {
            // (2026-07-13) show slow spinner for 1.5s on pull-to-refresh; prev: 850ms
            await flushOfflineDirtyQueue().catch(()=>{});
            let timedOut = false;
            const waitP = firebase.firestore().waitForPendingWrites().catch(()=>{});
            const timeoutP = new Promise(r => setTimeout(()=>{ timedOut = true; r(); }, 6000));
            await Promise.race([waitP, timeoutP]);
            await loadAll().catch(()=>{});
            const elapsed = Date.now() - spinStart;
            if(elapsed < 1500) await new Promise(r => setTimeout(r, 1500 - elapsed));
            const remaining = Object.keys(getOfflineDirtyMap()).length;
            showToast(timedOut || remaining > 0 ? 'Some changes still pending — check connection' : 'All changes synced to cloud');
          }
        } else {
          await new Promise(r => setTimeout(r, 650));
          showToast('Local mode — sign in to sync to cloud');
        }
      }catch(err){
        showToast('Could not verify cloud sync');
      } finally {
        ptrSyncing = false;
        window._ptrSyncingActive = false;
        resetPtr();
      }
    };
    initialLw.addEventListener('touchend', finishPtr, { passive: true });
    initialLw.addEventListener('touchcancel', ()=>{ ptrTracking = false; ptrPull = 0; resetPtr(); }, { passive: true });
    // (2026-07-13) removed bottom FAB fade so + button stays always clickable; prev: updateFabNearBottom()
  }

  // (2026-07-13) save & restore previous folder when opening/clearing search; prev: stayed in folder
  const savePreSearchFilter = ()=>{
    if(!state._preSearchFilter){
      state._preSearchFilter = {
        filterCat: state.filterCat,
        filterSetlistId: state.filterSetlistId,
        filterMassPart: state.filterMassPart,
        filterFlag: state.filterFlag
      };
    }
  };
  const restorePreSearchFilter = ()=>{
    if(state._preSearchFilter){
      state.filterCat = state._preSearchFilter.filterCat;
      state.filterSetlistId = state._preSearchFilter.filterSetlistId;
      state.filterMassPart = state._preSearchFilter.filterMassPart;
      state.filterFlag = state._preSearchFilter.filterFlag;
      state._preSearchFilter = null;
      applyFolderTheme(state.filterCat);
    }
  };
  const searchToggleBtn = document.getElementById('btn-search-toggle');
  if(searchToggleBtn){
    searchToggleBtn.onclick = ()=>{
      state.searchActive = !state.searchActive;
      if(state.searchActive){
        savePreSearchFilter();
      } else {
        state.search = '';
        restorePreSearchFilter();
      }
      renderListView();
      if(state.searchActive){
        const inp = document.getElementById('search-input');
        if(inp) inp.focus();
      }
    };
  }

  const searchInp = document.getElementById('search-input');
  if(searchInp){
    // (2026-07-13) keep keyboard open during live search filtering; prev: list shrink blurred input
    searchInp.oninput = e=>{
      window._suppressSearchBlurUntil = Date.now() + 450;
      state.search = e.target.value;
      if(state.search.trim()){
        savePreSearchFilter();
      } else {
        restorePreSearchFilter();
      }
      const lw = document.getElementById('list-wrap');
      if(lw){
        lw.scrollTop = 0;
        lw.innerHTML = buildSongListRowsHtml();
        wireListWrapRows();
      }
      if(document.activeElement !== searchInp) searchInp.focus();
      const clearBtn = document.getElementById('btn-clear-search') || document.getElementById('btn-close-search');
      if(clearBtn){
        clearBtn.id = state.search ? 'btn-clear-search' : 'btn-close-search';
      }
    };
    searchInp.onkeydown = e=>{
      if(e.key === 'Escape'){
        state.search = '';
        state.searchActive = false;
        restorePreSearchFilter();
        renderListView();
      }
    };
  }

  const clearSearchBtn = document.getElementById('btn-clear-search');
  if(clearSearchBtn){
    clearSearchBtn.onclick = ()=>{
      state.search = '';
      restorePreSearchFilter();
      const inp = document.getElementById('search-input');
      if(inp){ inp.value = ''; inp.focus(); }
      renderListView();
    };
  }

  const closeSearchBtn = document.getElementById('btn-close-search');
  if(closeSearchBtn){
    closeSearchBtn.onclick = ()=>{
      state.search = '';
      state.searchActive = false;
      restorePreSearchFilter();
      renderListView();
    };
  }

  if(wasSearchFocused && searchInp){
    searchInp.focus();
    try{
      if(searchSelStart !== null) searchInp.setSelectionRange(searchSelStart, searchSelEnd);
    }catch(e){}
  }
  // (2026-07-13) wire fab-add to setlist picker when setlist active; prev: editor
  const fabAdd = document.getElementById('fab-add');
  if(fabAdd){
    fabAdd.onclick = ()=>{
      if(state.filterSetlistId){
        state.modal = { type: 'add-song-to-setlist', setlistId: state.filterSetlistId, search: '', folder: 'All' };
        render();
        return;
      }
      openEditor(null);
    };
  }
  const editListBtn = document.getElementById('btn-edit-list');
  if(editListBtn){
    editListBtn.onclick = ()=>{
      // (2026-07-13) open setlist editor when edit icon clicked; prev: openSetlist
      if(state.filterSetlistId){
        state.currentSetlistId = state.filterSetlistId;
        state.view = 'setlist-editor';
        render();
        return;
      }
      state.listEditMode = !state.listEditMode;
      if(!state.listEditMode) state.checkedSongIds = [];
      renderListView();
    };
  }
  const delCheckedBtn = document.getElementById('btn-delete-checked');
  // (2026-07-13) move checked songs to trash before delete; prev: hard delete
  if(delCheckedBtn){
    delCheckedBtn.onclick = ()=>{
      const count = state.checkedSongIds.length;
      if(!count) return;
      showConfirmModal({
        title: 'Delete Selected Songs',
        message: `Move ${count} selected song(s) to trash?`,
        confirmText: 'Move to Trash',
        danger: true,
        onConfirm: async ()=>{
          const toDel = new Set(state.checkedSongIds);
          for(const sid of toDel){
            const s = state.songs.find(item=>item.id===sid);
            if(s){
              await moveToTrash('song', s);
              await markSongAsDeleted(s);
              await Store.deleteSong(sid);
            }
          }
          state.songs = state.songs.filter(s=>!toDel.has(s.id));
          state.checkedSongIds = [];
          showToast(`Moved ${count} song(s) to trash`);
          renderListView();
        }
      });
    };
  }
  // (2026-07-13) wire batch add to folder modal for selected songs; prev: none
  const triggerBatchAddFolder = ()=>{
    if(!state.checkedSongIds.length) return;
    state.modal = { type: 'batch-add-folder', songIds: [...state.checkedSongIds] };
    render();
  };
  const addFolderBtn = document.getElementById('btn-add-checked-to-folder');
  if(addFolderBtn) addFolderBtn.onclick = triggerBatchAddFolder;
  const batchAddBtn = document.getElementById('btn-batch-add-folder');
  if(batchAddBtn) batchAddBtn.onclick = triggerBatchAddFolder;
  // (2026-07-13) wire batch add to setlist modal for checked songs; prev: none
  const batchAddSlBtn = document.getElementById('btn-batch-add-setlist');
  if(batchAddSlBtn){
    batchAddSlBtn.onclick = ()=>{
      if(!state.checkedSongIds.length) return;
      state.modal = { type: 'batch-add-setlist', songIds: [...state.checkedSongIds] };
      render();
    };
  }
  // (2026-07-13) wire batch delete & clear selection; prev: add/export only
  // (2026-07-13) export setlist songs in batch export; prev: folder only
  const batchExpBtn = document.getElementById('btn-batch-export');
  if(batchExpBtn){
    // (2026-07-13) block batch export for allseasonschoir members; prev: allowed
    batchExpBtn.onclick = ()=>{ if(isPptOnlyUser()) return;
      // (2026-07-13) string match setlist id in expScopeBtn; prev: s.id===filterId
      const activeSl = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
      const selected = state.songs.filter(s=>state.checkedSongIds.includes(s.id));
      const scope = activeSl ? activeSl.name : (state.filterCat && state.filterCat !== 'All' ? state.filterCat : 'Selected Songs');
      // (2026-07-13) scope exported folders to active folder/setlist; prev: leaked all folders
      const expOpts = activeSl
        ? { allowedFolders: [], allowedSetlists: [activeSl.name] }
        : (state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites' && state.filterCat !== 'Artists'
            ? { allowedFolders: [state.filterCat], allowedSetlists: [] }
            : null);
      const text = generateGSMA(selected, scope, expOpts);
      downloadGSMA(`${scope}.gsma`, text, `Exported ${selected.length} song(s)`);
    };
  }
  const batchDelBtn = document.getElementById('btn-batch-delete');
  if(batchDelBtn){
    batchDelBtn.onclick = ()=>{
      const count = state.checkedSongIds.length;
      if(!count) return;
      // (2026-07-13) remove from active setlist on batch delete; prev: permanent delete
      if(state.filterSetlistId){
        const activeSl = state.setlists.find(s=>String(s.id)===String(state.filterSetlistId));
        if(activeSl && Array.isArray(activeSl.items)){
          showConfirmModal({
            title: 'Remove from Setlist',
            message: `Remove ${count} selected song(s) from "${activeSl.name}"?`,
            confirmText: 'Remove',
            danger: true,
            onConfirm: async ()=>{
              const checkedSet = new Set(state.checkedSongIds);
              activeSl.items = activeSl.items.filter(it=>!(it.type==='song' && checkedSet.has(it.songId)));
              activeSl.dateModified = Date.now();
              state.checkedSongIds = [];
              LocalAdapter.save('setlist:' + activeSl.id, activeSl);
              await Store.saveSetlist(activeSl);
              showToast(`Removed from "${activeSl.name}"`);
              renderListView();
            }
          });
          return;
        }
      }
      showConfirmModal({
        title: 'Delete Selected Songs',
        message: `Delete ${count} selected song(s)? This cannot be undone.`,
        confirmText: 'Delete All',
        danger: true,
        onConfirm: async ()=>{
          // (2026-07-13) only protect built-in lit dialogues in batch delete; prev: all Misal Romano
          const toDel = [...state.checkedSongIds].filter(sid=>{
            const s = state.songs.find(item=>item.id===sid);
            return !isUndeletableDialogue(s);
          });
          if(!toDel.length){
            state.checkedSongIds = [];
            showToast('Liturgical dialogues cannot be deleted');
            renderListView();
            return;
          }
          for(const sid of toDel){
            const row = document.querySelector(`.song-row[data-id="${sid}"]`);
            if(row){
              row.style.transition = 'opacity 0.28s ease, transform 0.28s ease';
              row.style.opacity = '0';
              row.style.transform = 'translateX(-24px)';
            }
          }
          // (2026-07-13) move batch deleted songs to trash; prev: hard delete
          await new Promise(r => setTimeout(r, 260));
          for(const sid of toDel){
            const s = state.songs.find(item=>item.id===sid);
            if(s){
              await moveToTrash('song', s);
              await markSongAsDeleted(s);
            }
            await Store.deleteSong(sid);
          }
          state.songs = state.songs.filter(s=>!toDel.includes(s.id));
          state.checkedSongIds = [];
          showToast(`Moved ${count} song(s) to trash`);
          renderListView();
        }
      });
    };
  }
  const batchCancelBtn = document.getElementById('btn-batch-cancel');
  if(batchCancelBtn){
    batchCancelBtn.onclick = ()=>{
      state.checkedSongIds = [];
      renderListView();
    };
  }
  const paletteBtn = document.getElementById('btn-chip-palette');
  if(paletteBtn){
    paletteBtn.onclick = (e)=>{
      e.stopPropagation();
      state.showChipColorPicker = !state.showChipColorPicker;
      renderListView();
    };
  }
  // (2026-07-13) wire button navigating to folders page; prev: none
  // (2026-07-13) wire + New Personal Folder button on chip bar; prev: none
  const addPersonalChipBtn = document.getElementById('btn-add-personal-folder-chip');
  if(addPersonalChipBtn){
    addPersonalChipBtn.onclick = (e)=>{
      e.stopPropagation();
      if(typeof window.promptNewPersonalFolder === 'function') window.promptNewPersonalFolder();
    };
  }
  const btnGotoFolders = document.getElementById('btn-goto-folders');
  if(btnGotoFolders){
    btnGotoFolders.onclick = (e)=>{
      e.stopPropagation();
      state.view = 'folders';
      render();
    };
  }
  // (2026-07-13) save chosen color on active setlist; prev: folder colors only
  document.querySelectorAll('[data-pick-folder-color]').forEach(btn=>{
    btn.onclick = async (e)=>{
      e.stopPropagation();
      const colorKey = btn.dataset.pickFolderColor;
      // (2026-07-13) string match setlist id when picking color; prev: s.id===filterId
      if(state.filterSetlistId){
        const activeSl = state.setlists.find(s=>String(s.id)===String(state.filterSetlistId));
        if(activeSl){
          activeSl.color = colorKey;
          LocalAdapter.save('setlist:' + activeSl.id, activeSl);
          await Store.saveSetlist(activeSl);
          applyFolderTheme();
          renderListView();
          return;
        }
      }
      if(!state.folderColors) state.folderColors = {};
      state.folderColors[state.filterCat] = colorKey;
      applyFolderTheme(state.filterCat);
      await Store.saveFolderColors(state.folderColors);
      renderListView();
    };
  });
  // (2026-07-13) wire profile menu clicks and actions; prev: manage-cats only
  const profBtn = document.getElementById('btn-profile-menu');
  if(profBtn){
    profBtn.onclick = (e)=>{
      e.stopPropagation();
      state.profileMenuOpen = !state.profileMenuOpen;
      renderListView();
    };
    // (2026-07-13) close profile dropdown on document outside clicks; prev: none
    document.addEventListener('click', (e)=>{
  const ytBtn = e.target && e.target.closest ? e.target.closest('[data-open-yt-modal]') : null;
  if(ytBtn){
    e.preventDefault(); e.stopPropagation();
    openYouTubePracticeModal(ytBtn.getAttribute('data-open-yt-modal'), ytBtn.getAttribute('data-yt-title'));
    return;
  }
      if(state.profileMenuOpen && !e.target.closest('#btn-profile-menu, #profile-dropdown')){
        state.profileMenuOpen = false;
        renderListView();
      }
    });
  }
  // (2026-07-13) wire theme toggle & app settings menu items; prev: none
  const toggleThemeMenu = document.getElementById('menu-toggle-theme');
  if(toggleThemeMenu){
    toggleThemeMenu.onclick = ()=>{
      state.profileMenuOpen = false;
      setTheme(state.theme === 'light' ? 'dark' : 'light');
      renderListView();
    };
  }
  // (2026-07-13) wire sliding Bisaya/English pill toggle in profile dropdown; prev: none
  const ddLangRow = document.getElementById('menu-mass-lang-row');
  const ddLangToggle = document.getElementById('dropdown-mass-lang-toggle');
  if(ddLangRow && ddLangToggle){
    const applyDdLang = (nextLang)=>{
      if(getMassLang() === nextLang) return;
      setMassLang(nextLang);
      ddLangToggle.setAttribute('data-lang', nextLang);
      showToast('Mass responses: ' + (nextLang === 'english' ? 'English' : 'Bisaya'));
    };
    ddLangToggle.querySelectorAll('[data-lang-opt]').forEach(btn=>{
      btn.onclick = (e)=>{ e.stopPropagation(); applyDdLang(btn.dataset.langOpt); };
    });
    ddLangRow.onclick = (e)=>{
      e.stopPropagation();
      applyDdLang(getMassLang() === 'english' ? 'bisaya' : 'english');
    };
  }
  const openSettingsMenu = document.getElementById('menu-open-settings');
  if(openSettingsMenu){
    openSettingsMenu.onclick = ()=>{
      state.profileMenuOpen = false;
      state.view = 'settings';
      render();
    };
  }
  // (2026-07-13) open full Folders/Seasons page from menu-sort-folders; prev: old modal
  const sortFoldersMenu = document.getElementById('menu-sort-folders');
  if(sortFoldersMenu){
    sortFoldersMenu.onclick = ()=>{
      state.profileMenuOpen = false;
      state.view = 'folders';
      render();
    };
  }
  const sortMpMenu = document.getElementById('menu-sort-massparts');
  if(sortMpMenu){
    sortMpMenu.onclick = ()=>{
      state.profileMenuOpen = false;
      state.modal = { type: 'massparts' };
      render();
    };
  }
  // (2026-07-13) wire menu-open-trash in profile dropdown; prev: none
  const trashMenu = document.getElementById('menu-open-trash');
  if(trashMenu){
    trashMenu.onclick = ()=>{
      state.profileMenuOpen = false;
      state.modal = { type: 'trash-bin', filterType: 'all' };
      render();
    };
  }
  // (2026-07-13) wire profile signout to performUserSignOut; prev: auth signOut
  const soMenu = document.getElementById('menu-signout');
  if(soMenu){
    soMenu.onclick = async ()=>{
      state.profileMenuOpen = false;
      await performUserSignOut();
    };
  }
  const siMenu = document.getElementById('menu-signin');
  if(siMenu){
    siMenu.onclick = ()=>{
      state.profileMenuOpen = false;
      state.view = 'auth';
      render();
    };
  }
  // (2026-07-13) remove manageCatsBtn handler; prev: open categories modal
  // (2026-07-13) wire desktop drag on chiprow with drag threshold; prev: prevented click
  const chipRow = document.querySelector('.chiprow');
  let isDraggingChips = false;
  if(chipRow){
    let isChipDown = false, chipStartX = 0, chipScrollLeft = 0;
    chipRow.addEventListener('mousedown', (e)=>{
      if(e.button !== 0) return;
      isChipDown = true;
      isDraggingChips = false;
      chipStartX = e.pageX;
      chipScrollLeft = chipRow.scrollLeft;
    });
    window.addEventListener('mouseup', ()=>{
      isChipDown = false;
      setTimeout(()=>{ isDraggingChips = false; }, 80);
    });
    chipRow.addEventListener('mousemove', (e)=>{
      if(!isChipDown) return;
      const diff = e.pageX - chipStartX;
      if(Math.abs(diff) > 5){
        isDraggingChips = true;
        e.preventDefault();
        chipRow.scrollLeft = chipScrollLeft - diff * 1.3;
      }
    });
  }
  // (2026-07-13) toggle persistent sidebar in landscape; prev: drawer only
  const openSidebarBtn = document.getElementById('btn-open-sidebar');
  if(openSidebarBtn){
    openSidebarBtn.onclick = ()=>{
      if(isTabletOrDesktopHorizontal()){
        state.sidebarCollapsed = !state.sidebarCollapsed;
        try{ localStorage.setItem('cbp_sidebar_collapsed', String(state.sidebarCollapsed)); }catch(e){}
        if(state.sidebarCollapsed){
          app.classList.add('sidebar-collapsed');
        } else {
          app.classList.remove('sidebar-collapsed');
        }
        return;
      }
      state.sidebarOpen = true;
      renderListView();
    };
  }
  // (2026-07-13) persist selected filter category to cache; prev: state only
  // (2026-07-13) wire flag chip click filtering; prev: none
  document.querySelectorAll('.chip[data-flag-chip]').forEach(el=>{
    el.onclick = ()=>{
      if(isDraggingChips) return;
      state.filterFlag = el.dataset.flagChip;
      renderListView(true);
    };
  });
  document.querySelectorAll('.chip[data-cat]').forEach(el=>{
    el.onclick = ()=>{
      if(isDraggingChips) return;
      state.filterSetlistId = null;
      state.filterFlag = null;
      state.filterArtist = null;
      state.filterCat = el.dataset.cat;
      localStorage.setItem('ui:filterCat', state.filterCat);
      state.filterMassPart = null;
      applyFolderTheme(state.filterCat);
      renderListView(true);
    };
  });
  // (2026-07-13) apply setlist theme on setlist chip click; prev: no theme call
  document.querySelectorAll('.chip[data-setlist-chip]').forEach(el=>{
    el.onclick = ()=>{
      if(isDraggingChips) return;
      state.filterFlag = null;
      state.filterMassPart = null;
      state.filterCat = null;
      state.filterSetlistId = el.dataset.setlistChip;
      applyFolderTheme();
      renderListView(true);
    };
  });
  // (2026-07-13) open setlists view on chip setlists button; prev: toggle modal
  const toggleChipsSlBtn = document.getElementById('btn-toggle-chips-setlists');
  if(toggleChipsSlBtn){
    toggleChipsSlBtn.onclick = (e)=>{
      e.stopPropagation();
      state.view = 'setlists';
      render();
    };
  }
  // (2026-07-13) instant scroll restore + smooth rAF centering on mobile; prev: CSS smooth jumped from 0
  const newChipRow = document.querySelector('.chiprow');
  if(newChipRow){
    if(window._chipScrollRaf){ cancelAnimationFrame(window._chipScrollRaf); window._chipScrollRaf = null; }
    newChipRow.style.scrollBehavior = 'auto';
    newChipRow.scrollLeft = prevChipScroll;
    const activeChip = newChipRow.querySelector('.chip.active');
    if(activeChip){
      const viewW = newChipRow.clientWidth;
      const rowRect = newChipRow.getBoundingClientRect();
      const chipRect = activeChip.getBoundingClientRect();
      const chipLeft = (chipRect.left - rowRect.left) + newChipRow.scrollLeft;
      const chipRight = chipLeft + chipRect.width;
      const maxScroll = Math.max(0, newChipRow.scrollWidth - viewW);
      const targetLeft = Math.max(0, Math.min(maxScroll, chipLeft - (viewW / 2) + (chipRect.width / 2)));
      if(animateChipScroll){
        activeChip.classList.add('chip-just-selected');
        setTimeout(()=>{ activeChip.classList.remove('chip-just-selected'); }, 240);
        const startLeft = newChipRow.scrollLeft;
        const delta = targetLeft - startLeft;
        if(Math.abs(delta) > 4){
          const dur = 260;
          const t0 = performance.now();
          const cancelChipAnim = ()=>{ if(window._chipScrollRaf){ cancelAnimationFrame(window._chipScrollRaf); window._chipScrollRaf = null; } };
          newChipRow.addEventListener('touchstart', cancelChipAnim, { passive: true, once: true });
          newChipRow.addEventListener('wheel', cancelChipAnim, { passive: true, once: true });
          newChipRow.addEventListener('mousedown', cancelChipAnim, { passive: true, once: true });
          const stepChip = (now)=>{
            const p = Math.min(1, (now - t0) / dur);
            const ease = 1 - Math.pow(1 - p, 3);
            newChipRow.scrollLeft = startLeft + delta * ease;
            if(p < 1) window._chipScrollRaf = requestAnimationFrame(stepChip);
            else window._chipScrollRaf = null;
          };
          window._chipScrollRaf = requestAnimationFrame(stepChip);
        }
      } else {
        const isVisible = chipLeft >= prevChipScroll + 10 && chipRight <= prevChipScroll + viewW - 10;
        if(!isVisible) newChipRow.scrollLeft = targetLeft;
      }
    }
  }
  const backChip = document.querySelector('[data-back-to-folders]');
  if(backChip) backChip.onclick = ()=>{ state.filterFlag = null; state.filterMassPart = null; state.filterArtist = null; state.filterCat = 'All'; applyFolderTheme('All'); renderListView(); };
  // (2026-07-13) wire artist chips, artist rows & back-to-artists chip; prev: rows only
  const backArtistsChip = document.querySelector('[data-back-to-artists]');
  if(backArtistsChip) backArtistsChip.onclick = ()=>{ state.filterArtist = null; state.filterCat = 'Artists'; state._listEnterAnim = 'right'; renderListView(); };
  document.querySelectorAll('.chip[data-artist-chip]').forEach(el => {
    el.onclick = ()=>{
      if(isDraggingChips) return;
      state.filterArtist = el.dataset.artistChip;
      state.lastListScroll = 0;
      renderListView(true);
    };
  });
  document.querySelectorAll('[data-pick-artist]').forEach(el => {
    el.onclick = ()=>{
      state.filterArtist = el.dataset.pickArtist;
      state.lastListScroll = 0;
      renderListView();
    };
  });

  // (2026-07-13) wire horizontal swipe for artists, categories & flags; prev: categories & flags only
  const listSliderTrack = document.getElementById('list-slider-track');
  const listContainer = document.getElementById('list-slider-container');
  const canSwipeAny = canSwipeArtists || canSwipeCats || canSwipeFlags;
  const currentNext = canSwipeArtists ? nextArtist : (canSwipeFlags ? nextFlag : nextCat);
  const currentPrev = canSwipeArtists ? prevArtist : (canSwipeFlags ? prevFlag : prevCat);
  if(listSliderTrack && listContainer && canSwipeAny){
    let isSwipe = false;
    let startX = 0, startY = 0;
    let dx = 0;
    let startT = 0;

    const resetPeek = ()=>{
      if(listSliderTrack){
        listSliderTrack.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
        listSliderTrack.style.transform = 'translate3d(0, 0, 0)';
        setTimeout(()=>{ if(listSliderTrack) listSliderTrack.style.transition = ''; }, 240);
      }
    };

    const onStart = (clientX, clientY, target)=>{
      if(target.closest('.fav, .song-check-btn, .song-drag-handle, button, input, select, textarea, a, #batch-action-bar, .fab')) return false;
      isSwipe = true;
      startX = clientX;
      startY = clientY;
      dx = 0;
      startT = Date.now();
      if(listSliderTrack) listSliderTrack.style.transition = 'none';
      return true;
    };

    const onMove = (clientX, clientY)=>{
      if(!isSwipe) return;
      const curDx = clientX - startX;
      const curDy = clientY - startY;
      if(Math.abs(curDy) > Math.abs(curDx) * 1.5 && Math.abs(curDy) > 10){
        isSwipe = false;
        resetPeek();
        return;
      }
      dx = curDx;
      if(listSliderTrack){
        const resist = (dx < 0 && !currentNext) || (dx > 0 && !currentPrev) ? 0.2 : 0.85;
        listSliderTrack.style.transform = `translate3d(${(dx * resist).toFixed(1)}px, 0, 0)`;
      }
    };

    const onEnd = ()=>{
      if(!isSwipe) return;
      isSwipe = false;
      const dt = Date.now() - startT;
      if(dt < 800 && Math.abs(dx) > 40){
        if(dx < 0 && currentNext){
          if(listSliderTrack){
            listSliderTrack.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
            listSliderTrack.style.transform = 'translate3d(-100%, 0, 0)';
          }
          setTimeout(()=>{
            if(canSwipeArtists){
              state.filterArtist = currentNext;
              state.lastListScroll = 0;
              renderListView(true);
            } else if(canSwipeFlags){
              state.filterFlag = currentNext;
              renderListView(true);
            } else {
              state.filterFlag = null;
              state.filterMassPart = null;
              state.filterCat = currentNext;
              localStorage.setItem('ui:filterCat', currentNext);
              applyFolderTheme(currentNext);
              renderListView(true);
            }
          }, 180);
          return;
        } else if(dx > 0 && currentPrev){
          if(listSliderTrack){
            listSliderTrack.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
            listSliderTrack.style.transform = 'translate3d(100%, 0, 0)';
          }
          setTimeout(()=>{
            if(canSwipeArtists){
              state.filterArtist = currentPrev;
              state.lastListScroll = 0;
              renderListView(true);
            } else if(canSwipeFlags){
              state.filterFlag = currentPrev;
              renderListView(true);
            } else {
              state.filterFlag = null;
              state.filterMassPart = null;
              state.filterCat = currentPrev;
              localStorage.setItem('ui:filterCat', currentPrev);
              applyFolderTheme(currentPrev);
              renderListView(true);
            }
          }, 180);
          return;
        }
      }
      resetPeek();
    };

    listContainer.addEventListener('touchstart', (e)=>{
      if(e.touches && e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, {passive:true});
    listContainer.addEventListener('touchmove', (e)=>{
      if(e.touches && e.touches.length === 1) onMove(e.touches[0].clientX, e.touches[0].clientY);
    }, {passive:true});
    listContainer.addEventListener('touchend', onEnd, {passive:true});

    listContainer.addEventListener('mousedown', (e)=>{
      if(e.button !== 0) return;
      if(onStart(e.clientX, e.clientY, e.target)){
        const onMouseMove = (me)=> onMove(me.clientX, me.clientY);
        const onMouseUp = ()=>{
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
          onEnd();
        };
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
      }
    });
  }

  wireListWrapRows();
  wireSidebar();
  wireModal();
}

// (2026-07-13) wire edit mode checkmarks & 3-line hold-drag auto-scroll reorder; prev: fav only
function wireSongRowInteractions(el, id, sectionMassPart){
  let pressTimer = null, moved = false, longFired = false;

  const checkBtn = el.querySelector('.song-check-btn');
  if(checkBtn){
    const toggleCheck = (e)=>{
      e.stopPropagation();
      e.preventDefault();
      // (2026-07-13) toggle song checkmark for batch folder selection; prev: exclude
      toggleSongChecked(id);
    };
    checkBtn.addEventListener('click', toggleCheck);
  }

  const dragHandle = el.querySelector('[data-drag-handle]');
  if(dragHandle){
    const startDrag = (startEvent)=>{
      startEvent.stopPropagation();
      if(startEvent.cancelable) startEvent.preventDefault();
      const listWrap = document.getElementById('list-wrap');
      const sectionGroup = el.closest('.song-section-group') || listWrap;
      if(!listWrap || !sectionGroup) return;

      el.classList.add('is-dragging');
      if(navigator.vibrate) navigator.vibrate(12);

      let currentY = (startEvent.touches && startEvent.touches[0]) ? startEvent.touches[0].clientY : startEvent.clientY;
      let autoScrollRaf = null;
      let dragging = true;

      const updateDomOrder = (clientY)=>{
        const siblings = Array.from(sectionGroup.querySelectorAll('.song-row'));
        for(const sib of siblings){
          if(sib === el) continue;
          const r = sib.getBoundingClientRect();
          const mid = r.top + r.height / 2;
          if(clientY < mid){
            sectionGroup.insertBefore(el, sib);
            return;
          }
        }
        sectionGroup.appendChild(el);
      };

      const autoScrollTick = ()=>{
        if(!dragging) return;
        const wrapRect = listWrap.getBoundingClientRect();
        const edgeZone = 68;
        if(currentY < wrapRect.top + edgeZone){
          const delta = Math.max(2, Math.round((wrapRect.top + edgeZone - currentY) * 0.22));
          listWrap.scrollTop -= delta;
          updateDomOrder(currentY);
        } else if(currentY > wrapRect.bottom - edgeZone){
          const delta = Math.max(2, Math.round((currentY - (wrapRect.bottom - edgeZone)) * 0.22));
          listWrap.scrollTop += delta;
          updateDomOrder(currentY);
        }
        autoScrollRaf = requestAnimationFrame(autoScrollTick);
      };
      autoScrollRaf = requestAnimationFrame(autoScrollTick);

      const onMove = (moveEvent)=>{
        if(!dragging) return;
        if(moveEvent.cancelable) moveEvent.preventDefault();
        currentY = (moveEvent.touches && moveEvent.touches[0]) ? moveEvent.touches[0].clientY : moveEvent.clientY;
        updateDomOrder(currentY);
      };

      const onEnd = async ()=>{
        if(!dragging) return;
        dragging = false;
        if(autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
        el.classList.remove('is-dragging');
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', onEnd);
        window.removeEventListener('touchcancel', onEnd);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onEnd);

        const orderedRows = Array.from(sectionGroup.querySelectorAll('.song-row'));
        const mpKey = sectionMassPart || sectionGroup.dataset.groupMp || '';
        state.sortBy = 'massflow';
        const toSave = [];
        orderedRows.forEach((rowEl, idx)=>{
          const sid = rowEl.dataset.id;
          const song = state.songs.find(s=>s.id===sid);
          if(song){
            if(!song.partOrders) song.partOrders = {};
            if(mpKey) song.partOrders[mpKey] = idx + 1;
            song.sortOrder = idx + 1;
            toSave.push(song);
          }
        });
        for(const s of toSave){
          try{ await Store.saveSong(s); }catch(e){}
        }
      };

      window.addEventListener('touchmove', onMove, {passive:false});
      window.addEventListener('touchend', onEnd);
      window.addEventListener('touchcancel', onEnd);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onEnd);
    };

    dragHandle.addEventListener('touchstart', startDrag, {passive:false});
    dragHandle.addEventListener('mousedown', startDrag);
  }

  const favEl = el.querySelector('.fav');
  if(favEl){
    // (2026-07-13) instantaneous optimistic favorite toggle; prev: awaited Store.saveSong
    const handleFavToggle = (e)=>{
      e.stopPropagation();
      e.preventDefault();
      // (2026-07-13) block favorite toggle on PPT-only choir account; prev: allowed
      if(isPptOnlyUser()) return;
      const song = state.songs.find(s=>s.id===id);
      if(song){
        song.favorite = !song.favorite;
        favEl.innerHTML = song.favorite ? iconStar(true) : iconStar(false);
        Store.saveSong(song).catch(()=>{});
        LocalAdapter.set('song:' + song.id, JSON.stringify(song)).catch(()=>{});
        if(state.favOnly || state.filterCat === 'Favorites'){
          if(!song.favorite){
            el.style.transition = 'opacity 0.15s ease, transform 0.15s ease';
            el.style.opacity = '0';
            el.style.transform = 'scale(0.96)';
            setTimeout(()=>{ el.remove(); }, 150);
          }
        }
      }
    };
    favEl.onclick = handleFavToggle;
    // (2026-07-13) guard preventDefault on cancelable touchend; prev: unguarded
    favEl.ontouchend = (e)=>{
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
      handleFavToggle(e);
    };
    favEl.ontouchstart = (e)=>e.stopPropagation();
    favEl.onmousedown = (e)=>e.stopPropagation();
    favEl.onmouseup = (e)=>e.stopPropagation();
  }

  // (2026-07-13) tap row to check in edit mode with slop; prev: checkbox only
  let touchStartX = 0, touchStartY = 0, isTouch = false;
  const clearPressed = ()=> el.classList.remove('is-pressed');
  const start = (e)=>{
    if(e.target.closest('.fav, .song-check-btn, .song-drag-handle')) return;
    el.classList.add('is-pressed');
    moved = false; longFired = false;
    if(e.touches && e.touches[0]){
      isTouch = true;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    } else {
      isTouch = false;
      touchStartX = e.clientX;
      touchStartY = e.clientY;
    }
    if(state.listEditMode) return;
    pressTimer = setTimeout(()=>{
      longFired = true;
      clearPressed();
      if(navigator.vibrate) navigator.vibrate(15);
      const swallowGhost = (ev)=>{
        ev.stopImmediatePropagation();
        if(ev.cancelable) ev.preventDefault();
      };
      window.addEventListener('click', swallowGhost, {capture:true, once:true});
      window.addEventListener('touchend', swallowGhost, {capture:true, once:true});
      setTimeout(()=>{
        window.removeEventListener('click', swallowGhost, {capture:true});
        window.removeEventListener('touchend', swallowGhost, {capture:true});
      }, 400);
      state.modal = {type:'song-context', id, openedAt: performance.now()};
      renderListView();
    }, 480);
  };
  const cancel = ()=>{ clearTimeout(pressTimer); clearPressed(); };
  el.addEventListener('touchstart', start, {passive:true});
  el.addEventListener('touchmove', (e)=>{
    if(e.touches && e.touches[0]){
      const dist = Math.hypot(e.touches[0].clientX - touchStartX, e.touches[0].clientY - touchStartY);
      if(dist > 10){
        moved = true;
        cancel();
      }
    }
  }, {passive:true});
  el.addEventListener('touchend', (e)=>{
    if(e.target.closest('.fav, .song-check-btn, .song-drag-handle')) return;
    cancel();
    if(longFired){
      if(e.cancelable) e.preventDefault();
      e.stopPropagation();
      return;
    }
    if(!moved){
      if(e.cancelable) e.preventDefault();
      if(state.listEditMode){
        toggleSongChecked(id);
      } else {
        // (2026-07-13) pass active setlist context into song viewer; prev: null
        openViewer(id, state.filterSetlistId || null, sectionMassPart);
      }
    }
  });
  el.addEventListener('mousedown', (e)=>{
    if(isTouch) return;
    start(e);
  });
  el.addEventListener('mouseup', (e)=>{
    if(isTouch) return;
    if(e.target.closest('.fav, .song-check-btn, .song-drag-handle')) return;
    cancel();
    if(longFired){
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if(!moved){
      if(state.listEditMode){
        toggleSongChecked(id);
      } else {
        // (2026-07-13) pass active setlist context into song viewer; prev: null
        openViewer(id, state.filterSetlistId || null, sectionMassPart);
      }
    }
  });
  el.addEventListener('touchcancel', cancel);
  el.addEventListener('mouseleave', cancel);
  el.addEventListener('contextmenu', e=>e.preventDefault());
}

// (2026-07-13) preserve song scroll positions on swipe; prev: reset to top
function openViewer(id, fromSetlistId, preferredMassPart){
  const existingChartWrap = document.getElementById('chart-wrap');
  if(existingChartWrap && state.currentId){
    if(!state.songScrollPositions) state.songScrollPositions = {};
    state.songScrollPositions[state.currentId] = existingChartWrap.scrollTop;
  }
  const wasInViewer = (state.view === 'viewer');
  if(!wasInViewer){
    state.songScrollPositions = {};
  }
  state.lastViewerSongId = null;
  const lw = document.getElementById('list-wrap');
  if(lw && !fromSetlistId) state.lastListScroll = lw.scrollTop;
  state.currentId = id;
  state.cameFromSetlistId = fromSetlistId || null;
  if(preferredMassPart) state.selectedViewerMassPart = preferredMassPart;
  state.view = 'viewer';
  state.hideCueCard = false;
  // (2026-07-13) open allseasonschoir in lyrics-only mode (PPT optional, no chords); prev: forced PPT
  if(isPptOnlyUser()){
    state.showStickyPiano = false;
    if(!(state.pptKeepOpenOnSwitch && state.viewerDisplayMode === 'ppt')){
      state.viewerDisplayMode = 'lyrics';
    }
  }
  stopMetronome();
  autoscrollFloatPos = (state.songScrollPositions && state.songScrollPositions[id]) ? state.songScrollPositions[id] : 0;
  lastUserScrollAt = 0;
  const song = state.songs.find(s=>s.id===id);
  // (2026-07-13) default autoscroll ON for unset/new songs; prev: defaulted OFF when unset
  const savedAuto = getSongAutoscrollEnabled(song);
  if(typeof savedAuto === 'boolean'){
    if(savedAuto) startAutoscroll(song, false);
    else stopAutoscroll();
  } else if(isPsalmSong(song)){
    state.autoscroll = false;
    stopAutoscroll();
  } else {
    startAutoscroll(song, false);
  }
  render();
}
// (2026-07-13) resolve virtual PPT Mass response items alongside real songs; prev: state.songs only
function currentSong(){
  const real = state.songs.find(s=>s.id===state.currentId);
  if(real) return real;
  if(state.currentId && String(state.currentId).startsWith('vcue-') && typeof getPptSongList === 'function'){
    return getPptSongList().find(s=>s.id===state.currentId) || null;
  }
  return null;
}

// (2026-07-13) include misal romano responses in setlist viewer; prev: raw songs
function getViewerSongList(){
  if(state.cameFromSetlistId){
    const sl = state.setlists.find(s=>s.id===state.cameFromSetlistId);
    if(sl && Array.isArray(sl.items)){
      const expanded = getExpandedSetlistItemsWithLit(sl);
      const ids = expanded.filter(it=>it.type==='song'&&it.songId).map(it=>it.songId);
      const res = ids.map(id=>state.songs.find(s=>s.id===id)).filter(Boolean);
      if(res.length > 0) return res;
    }
  }
  const songs = getFilteredSongsForCurrentView();
  const sections = getOrderedSongSections(songs);
  // (2026-07-13) keep multi-mass-part songs in each section for swipe; prev: deduped by id
  const ordered = [];
  const seen = new Set();
  sections.forEach(sec=>{
    if(sec.optionalLit && state.hideOptionalCommunionLit) return;
    const secMp = sec.massPart || '';
    sec.songs.forEach(s=>{
      if(isSongExcluded(s) && s.id !== state.currentId) return;
      const slotKey = s.id + '::' + secMp;
      if(!seen.has(slotKey)){
        seen.add(slotKey);
        ordered.push({ ...s, _viewerMassPart: secMp || null });
      }
    });
  });
  return ordered;
}

// (2026-07-13) build ordered PPT song list with virtual Mass response items for missing parts & first-song tagging; prev: viewer list only
const PPT_LIT_RESPONSE_PARTS = [
  { key: 'kyrie', label: 'Kyrie', orderIdx: 1, title: 'Introductory Rites (Kyrie)' },
  { key: 'responsorial psalm', label: 'Responsorial Psalm', orderIdx: 3, title: 'Collect & First Reading' },
  { key: 'gospel', label: 'Gospel', orderIdx: 4.5, title: 'Gospel, Homily & Creed' },
  { key: 'lamb of god', label: 'Lamb of God', orderIdx: 10, title: 'Sign of Peace' },
  { key: 'communion', label: 'Communion', orderIdx: 11, title: 'Before Communion' },
  { key: 'recessional', label: 'Recessional', orderIdx: 12, title: 'Concluding Rites' }
];
function getPptItemPartKey(item){
  if(!item) return '';
  if(isPrayersOfFaithfulSong(item)) return 'gospel';
  const raw = item._viewerMassPart || (Array.isArray(item.massParts) && item.massParts[0]) || '';
  return getMassPartCueKey(raw) || String(raw).toLowerCase().trim();
}
function getPptSongList(){
  const base = getViewerSongList().map(item => ({ ...item }));
  const isMassFlow = state.libraryMode !== 'personal' && !state.filterMassPart && !state.filterFlag && !state.filterArtist && !(state.search && state.search.trim());
  if(!isMassFlow){
    const seenParts = new Set();
    base.forEach(item => {
      const pk = getPptItemPartKey(item);
      if(pk && !seenParts.has(pk)){
        seenParts.add(pk);
        if(['kyrie','responsorial psalm','lamb of god','communion','recessional'].includes(pk)){
          item._pptPreCuePart = pk;
        }
      }
    });
    return base;
  }

  const rankOfItem = (item)=>{
    if(isPrayersOfFaithfulSong(item)) return 4.5;
    const raw = item._viewerMassPart || (Array.isArray(item.massParts) && item.massParts[0]) || '';
    const idx = DEFAULT_MASS_PARTS.findIndex(p => p.toLowerCase() === String(raw).toLowerCase());
    if(item.id === 'lit-preface') return 5.5;
    return idx >= 0 ? idx : 99;
  };

  const existingKeys = new Set(base.map(getPptItemPartKey));
  const result = base.slice();
  PPT_LIT_RESPONSE_PARTS.forEach(spec => {
    if(!existingKeys.has(spec.key)){
      if(spec.key === 'gospel'){
        const realGospel = state.songs.find(x => x.id === 'lit-gospel');
        if(realGospel){
          result.push({ ...realGospel, _viewerMassPart: 'Gospel' });
          return;
        }
      }
      result.push({
        id: 'vcue-' + spec.key.replace(/\s+/g, '-'),
        title: spec.title,
        massParts: [spec.label],
        _viewerMassPart: spec.label,
        isVirtualMassCue: true,
        _pptPreCuePart: spec.key,
        body: ''
      });
    }
  });

  const indexed = result.map((it, origIdx) => ({ it, origIdx, rank: rankOfItem(it) }));
  indexed.sort((a, b) => (a.rank - b.rank) || (a.origIdx - b.origIdx));
  const finalList = indexed.map(x => x.it);

  const tagged = new Set();
  finalList.forEach(item => {
    const pk = getPptItemPartKey(item);
    if(pk && !tagged.has(pk)){
      tagged.add(pk);
      if(['kyrie','responsorial psalm','lamb of god','communion','recessional'].includes(pk)){
        item._pptPreCuePart = pk;
      }
    } else if(!item.isVirtualMassCue){
      delete item._pptPreCuePart;
    }
  });
  return finalList;
}

// (2026-07-13) generate Bisaya/English PPT liturgical response slides per Mass part; prev: none
function getPptMassPreSlides(partKey){
  const en = getMassLang() === 'english';
  const blank = () => ({ section: 'Blank', lines: [], voices: [], isMidBlankSlide: true });
  const priest = (sec, txt) => ({ section: sec, lines: [txt], voices: [null], isPriestSlide: true, isMassResponseSlide: true });
  const resp = (sec, txt) => ({ section: sec, lines: [txt], voices: [null], isMassResponseSlide: true });

  if(partKey === 'kyrie'){
    return [
      priest('Introductory Rites', en ? 'In the name of the Father, and of the Son, and of the Holy Spirit.' : 'Sa Ngalan sa Amahan, sa Anak, ug sa Espiritu Santo.'),
      resp('Introductory Rites', 'Amen.'),
      priest('Greeting', en ? 'The grace of our Lord Jesus Christ, and the love of God, and the communion of the Holy Spirit be with you all.' : 'Ang grasya sa atong Ginoong Jesu Cristo... maanaa kaninyo.'),
      resp('Greeting', en ? 'And with your spirit.' : 'Maanaa usab kanimo.'),
      blank()
    ];
  }
  if(partKey === 'responsorial psalm'){
    return [
      blank(),
      resp('Opening Prayer', 'Amen.'),
      blank(),
      priest('First Reading', en ? 'The Word of the Lord.' : 'Ang Pulong sa Ginoo.'),
      resp('First Reading', en ? 'Thanks be to God.' : 'Salamat sa Dios.'),
      blank()
    ];
  }
  if(partKey === 'lamb of god'){
    return [
      resp('Sign of Peace', 'Amen.'),
      priest('Sign of Peace', en ? 'The peace of the Lord be with you always.' : 'Ang kalinaw sa Ginoo maanaa kaninyo.'),
      resp('Sign of Peace', en ? 'And with your spirit.' : 'Maanaa usab kanimo.'),
      blank()
    ];
  }
  if(partKey === 'communion'){
    // (2026-07-13) read customized Communion response from Edit Cue when available; prev: hardcoded string
    const liveCommCue = findMassPartCue('communion');
    const customCommResp = liveCommCue && liveCommCue.cues && liveCommCue.cues[0] && liveCommCue.cues[0].response
      ? String(liveCommCue.cues[0].response).replace(/\s*\(bell\)\s*/gi, '').trim()
      : '';
    return [
      resp('Before Communion', customCommResp || (en
        ? 'Lord, I am not worthy that you should enter under my roof, but only say the word and my soul shall be healed.'
        : 'Ginoo, dili ako angay nga mokalawat kanimo, apan ipamulong lamang ug mamaayo ako.')),
      blank()
    ];
  }
  if(partKey === 'recessional'){
    return [
      resp('Concluding Rites', 'Amen.'),
      priest('Concluding Rites', en ? 'The Lord be with you.' : 'Ang Ginoo maanaa kaninyo.'),
      resp('Concluding Rites', en ? 'And with your spirit.' : 'Maanaa usab kanimo.'),
      priest('Final Blessing', en ? 'May almighty God bless you, the Father, and the Son, and the Holy Spirit.' : 'Manalangin kaninyo ang Dios nga makagagahum sa tanan, ang Amahan, ug ang Anak, ug ang Espiritu Santo.'),
      resp('Final Blessing', 'Amen.'),
      priest('Dismissal', en ? 'Go in peace.' : 'Tapos na ang Misa. Lakaw kamo diha sa kalinaw ni Cristo.'),
      resp('Dismissal', en ? 'Thanks be to God.' : 'Salamat sa Dios.'),
      blank()
    ];
  }
  return [];
}

// (2026-07-13) build complete Gospel, Homily, Creed & Prayers of the Faithful PPT flow (Bisaya/English); prev: raw body
function buildGospelPptSlides(song, maxLines){
  const en = getMassLang() === 'english';
  const blank = () => ({ section: 'Blank', lines: [], voices: [], isMidBlankSlide: true });
  const priest = (sec, txt) => ({ section: sec, lines: [txt], voices: [null], isPriestSlide: true, isMassResponseSlide: true });
  const resp = (sec, txt) => ({ section: sec, lines: [txt], voices: [null], isMassResponseSlide: true });

  const out = [
    priest('Gospel', en ? 'The Lord be with you.' : 'Ang Ginoo maanaa kaninyo.'),
    resp('Gospel', en ? 'And with your spirit.' : 'Maanaa usab kanimo.'),
    priest('Gospel', en ? 'A reading from the holy Gospel according to ...' : 'Pagbasa gikan sa Santos nga Ebanghelyo sumala ni San ...'),
    resp('Gospel', en ? 'Glory to you, O Lord.' : 'Himayaon ikaw, O Ginoo.'),
    blank(),
    priest('Gospel', en ? 'The Gospel of the Lord.' : 'Ang Ebanghelyo sa Ginoo.'),
    resp('Gospel', en ? 'Praise to you, Lord Jesus Christ.' : 'Daygon ikaw, O Cristo.'),
    blank(),
    { section: 'Homily', lines: ['HOMILY'], voices: [null], isHomilySlide: true, homilySub: getHomilyPresider() },
    blank()
  ];

  const bisayaCreedLines = [
    'Nagatoo ako sa Dios Amahan Makagagahum sa tanan,',
    'Magbubuhat sa langit ug sa yuta.',
    'Ug kang Jesu-Cristo, Iyang Bugtong Anak, atong Ginoo;',
    'gipanamkon Siya sa lalang sa Espiritu Santo,',
    'gianak ni Maria nga Birhen,',
    'gisakit sa sugo ni Poncio Pilato,',
    'gilansang sa krus, namatay ug gilubong;',
    'mikunsad sa mga minatay, sa ikatulo ka adlaw nabanhaw;',
    'misaka sa langit, nagalingkod sa tuo sa Dios Amahan Makagagahum sa tanan;',
    'gikan didto mobalik Siya aron paghukom sa mga buhi ug sa mga minatay.',
    'Nagatoo ako sa Espiritu Santo, sa Santa Iglesia Katolika,',
    'sa kaambitan sa mga Santos, sa kapasayloan sa mga sala,',
    'sa pagkabanhaw sa lawas, ug sa kinabuhing dayon. Amen.'
  ];
  const englishCreedLines = [
    'I believe in God, the Father almighty,',
    'Creator of heaven and earth,',
    'and in Jesus Christ, his only Son, our Lord,',
    'who was conceived by the Holy Spirit,',
    'born of the Virgin Mary,',
    'suffered under Pontius Pilate,',
    'was crucified, died and was buried;',
    'he descended into hell; on the third day he rose again from the dead;',
    'he ascended into heaven, and is seated at the right hand of God the Father almighty;',
    'from there he will come to judge the living and the dead.',
    'I believe in the Holy Spirit, the holy catholic Church,',
    'the communion of saints, the forgiveness of sins,',
    'the resurrection of the body, and life everlasting. Amen.'
  ];
  // (2026-07-13) read user-edited Bisaya Creed lines directly from song.body; prev: hardcoded array
  let customBisayaCreed = [];
  if(!en && song && song.body){
    const rawBodyLines = String(song.body).split(/\r?\n/);
    let inCreed = false;
    for(const rawLn of rawBodyLines){
      const tr = rawLn.trim();
      if(!inCreed){
        if(/nagatoo\s+ako/i.test(tr)){
          inCreed = true;
          const cleaned = tr.replace(/^(?:[\u2669\u211fR]\s*)?(?:Response|People|All)\s*[:\-]\s*/i, '').trim();
          if(cleaned) customBisayaCreed.push(cleaned);
        }
      } else {
        if(/^[\-=_]{3,}$/.test(tr) || /pag-?ampo\s+sa\s+katilingban|prayers\s+of\s+the\s+faithful/i.test(tr)) break;
        if(!tr) continue;
        if(/^\(.*\)$/.test(tr) || /^\[.*\]$/.test(tr)) continue;
        const cleaned = tr.replace(/^(?:[\u2669\u211fR]\s*)?(?:Response|People|All)\s*[:\-]\s*/i, '').trim();
        if(cleaned) customBisayaCreed.push(cleaned);
      }
    }
  }
  const creedSrc = en ? englishCreedLines : (customBisayaCreed.length > 0 ? customBisayaCreed : bisayaCreedLines);
  const creedChunk = Math.max(1, Math.min(4, maxLines || 2));
  for(let i = 0; i < creedSrc.length; i += creedChunk){
    const slice = creedSrc.slice(i, i + creedChunk);
    out.push({ section: 'Creed', lines: slice, voices: slice.map(()=>null), isCreedSlide: true });
  }
  out.push(blank());

  const slots = getPsalmSlots(song);
  const activeSlot = (state.psalmActiveSlot >= 0 && state.psalmActiveSlot < slots.length) ? state.psalmActiveSlot : 0;
  let prayerResp = (slots[activeSlot] || '').trim();
  if(!prayerResp || (en && /^dungga ang among pag-?ampo/i.test(prayerResp))){
    prayerResp = en ? 'Lord, hear our prayer.' : 'Dungga ang among pag-ampo.';
  }
  const prLines = prayerResp.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  for(let i = 0; i < prLines.length; i += creedChunk){
    const slice = prLines.slice(i, i + creedChunk);
    out.push({ section: 'Prayers of the Faithful', lines: slice, voices: slice.map(()=>null), isPrayerResponseSlide: true });
  }
  out.push({ section: '', lines: [], voices: [], isEndBlankSlide: true });
  return out;
}

// (2026-07-13) interactive piano pitch finder & auto-transposing cue chords; prev: static chords
function getCueKeyIdx(){
  return typeof state.cueKeyIdx === 'number' ? state.cueKeyIdx : 2;
}
function getCueNoteMode(){
  return state.cueNoteMode === '1st' ? '1st' : '2nd';
}
function getCueSemis(){
  return (getCueKeyIdx() - 2 + 12) % 12;
}
// (2026-07-13) sticky bottom piano A3-G5 html renderer; prev: none
// (2026-07-13) sort unique song chords chromatically C-B grouped by root; prev: song order
function getUniqueSongChordsInOrder(song){
  if(!song || !song.body) return [];
  const offset = song.transposeOffset || 0;
  const effKey = getEffectiveSongKey(song);
  const preferFlat = FLAT_KEYS.has(transposeKeyLabel(effKey, offset));
  const body = offset ? transposeBody(song.body, offset, preferFlat) : song.body;
  const parsedList = extractChordsFromBody(body);
  const seen = new Set();
  const items = [];
  for(const c of parsedList){
    const label = c.root + (c.acc || '') + (c.quality || '') + (c.bassRoot ? ('/' + c.bassRoot + (c.bassAcc || '')) : '');
    if(!seen.has(label)){
      seen.add(label);
      const pc = noteIndex(c.root, c.acc || '');
      const q = c.quality || '';
      const qRank = q === '' ? 0 : (q === 'm' ? 1 : (q === '7' ? 2 : (q === 'm7' ? 3 : (q === 'maj7' ? 4 : 5))));
      const hasSlash = c.bassRoot ? 1 : 0;
      items.push({ label, pc, qRank, hasSlash, q });
    }
  }
  items.sort((a, b) => (a.pc - b.pc) || (a.hasSlash - b.hasSlash) || (a.qRank - b.qRank) || a.q.localeCompare(b.q) || a.label.localeCompare(b.label));
  return items.map(it => it.label);
}
function renderChordPlayerPadsHtml(song){
  const chords = getUniqueSongChordsInOrder(song);
  if(chords.length === 0){
    return '<div class="chord-player-empty">No chords detected in this song.</div>';
  }
  return chords.map(ch => `<button type="button" class="chord-player-pad" data-chord-pad="${escapeHtml(ch)}">${escapeHtml(ch)}</button>`).join('');
}
function renderStickyPianoHtml(song){
  // (2026-07-13) block chord/piano tray completely for allseasonschoir members; prev: rendered
  if(isPptOnlyUser()) return '';
  const preferFlat = getCueAccidentalsPref() === 'flats';
  const whiteKeys = [
    { idx: -3, label: 'A3', name: 'A' },
    { idx: -1, label: 'B3', name: 'B' },
    { idx: 0, label: 'C4', name: 'C' },
    { idx: 2, label: 'D4', name: 'D' },
    { idx: 4, label: 'E4', name: 'E' },
    { idx: 5, label: 'F4', name: 'F' },
    { idx: 7, label: 'G4', name: 'G' },
    { idx: 9, label: 'A4', name: 'A' },
    { idx: 11, label: 'B4', name: 'B' },
    { idx: 12, label: 'C5', name: 'C' },
    { idx: 14, label: 'D5', name: 'D' },
    { idx: 16, label: 'E5', name: 'E' },
    { idx: 17, label: 'F5', name: 'F' },
    { idx: 19, label: 'G5', name: 'G' }
  ];
  // (2026-07-13) sticky keys sharps by default with Bb always; prev: A#
  const blackKeys = [
    { idx: -2, label: 'Bb3', name: 'Bb', left: '4.84%' },
    { idx: 1, label: preferFlat ? 'Db4' : 'C#4', name: preferFlat ? 'Db' : 'C#', left: '19.13%' },
    { idx: 3, label: preferFlat ? 'Eb4' : 'D#4', name: preferFlat ? 'Eb' : 'D#', left: '26.27%' },
    { idx: 6, label: preferFlat ? 'Gb4' : 'F#4', name: preferFlat ? 'Gb' : 'F#', left: '40.56%' },
    { idx: 8, label: preferFlat ? 'Ab4' : 'G#4', name: preferFlat ? 'Ab' : 'G#', left: '47.70%' },
    { idx: 10, label: 'Bb4', name: 'Bb', left: '54.84%' },
    { idx: 13, label: preferFlat ? 'Db5' : 'C#5', name: preferFlat ? 'Db' : 'C#', left: '69.13%' },
    { idx: 15, label: preferFlat ? 'Eb5' : 'D#5', name: preferFlat ? 'Eb' : 'D#', left: '76.27%' },
    { idx: 18, label: preferFlat ? 'Gb5' : 'F#5', name: preferFlat ? 'Gb' : 'F#', left: '90.56%' }
  ];
  return `
    <div class="sticky-piano-tray ${state.showStickyPiano ? 'is-visible' : ''}" id="sticky-piano-tray">
      <div class="sticky-piano-header">
        <div class="sticky-piano-title-wrap" style="flex-wrap:wrap;">
          <!-- (2026-07-13) swap toggle so Chord Player is left & Piano is right; prev: Piano left -->
          <div class="sticky-tray-mode-group" id="sticky-tray-mode-group">
            <button type="button" class="sticky-tray-mode-btn ${state.stickyTrayMode==='chords'?'is-active':''}" data-tray-mode="chords">Chord Player</button>
            <button type="button" class="sticky-tray-mode-btn ${state.stickyTrayMode!=='chords'?'is-active':''}" data-tray-mode="piano">Piano (A3&ndash;G5)</button>
          </div>
          <!-- Chord player sub-controls -->
          <div class="chord-sub-controls" id="chord-sub-controls" style="display:${state.stickyTrayMode==='chords'?'inline-flex':'none'};">
            <div class="sticky-tray-mode-group" id="chord-view-mode-group">
              <button type="button" class="sticky-tray-mode-btn ${state.chordPlayerView!=='pads'?'is-active':''}" data-cp-view="follow">Follow</button>
              <button type="button" class="sticky-tray-mode-btn ${state.chordPlayerView==='pads'?'is-active':''}" data-cp-view="pads">All Chords</button>
            </div>
            <button type="button" class="chord-tap-mode-btn ${state.chordTapAction==='diagram'?'is-diagram':''}" id="btn-chord-tap-mode" title="Toggle tapping chords on lyrics between Play Audio and Show Diagram">${state.chordTapAction==='diagram'?'Tap: Diagram':'Tap: Play'}</button>
          </div>
          <span class="sticky-piano-badge" id="sticky-piano-readout">${state.stickyTrayMode==='chords'?'Ready':'Tap key'}</span>
        </div>
        <button type="button" class="icon-btn sticky-piano-close-btn" id="btn-close-sticky-piano" title="Close">&times;</button>
      </div>
      <!-- (2026-07-13) desktop side-by-side chord player + piano split; prev: stacked single -->
      <div class="sticky-tray-split ${state.stickyTrayMode==='chords'?'is-chords-mode':''}" id="sticky-tray-split">
        <div class="sticky-tray-split-left" id="sticky-tray-split-left">
          <!-- Follow-song step player bar -->
          <div class="chord-follow-bar" id="chord-follow-bar" style="display:${(state.stickyTrayMode==='chords' && state.chordPlayerView!=='pads')?'flex':'none'};">
            <button type="button" class="chord-follow-util-btn" id="chord-follow-prev" title="Previous chord">&#8592;</button>
            <button type="button" class="chord-follow-cur-btn" id="chord-follow-current" title="Play current chord (tap as many beats as needed)">
              <span class="chord-follow-next-lbl">CURRENT</span>
              <span class="chord-follow-next-chord" id="chord-follow-cur-label">&mdash;</span>
            </button>
            <button type="button" class="chord-follow-next-btn" id="chord-follow-next" title="Advance and play next chord">
              <span class="chord-follow-next-lbl">NEXT &#8594;</span>
              <span class="chord-follow-next-chord" id="chord-follow-next-label">&mdash;</span>
            </button>
            <div class="chord-follow-queue" id="chord-follow-queue"></div>
          </div>
          <div class="chord-player-pads" id="chord-player-pads" style="display:${(state.stickyTrayMode==='chords' && state.chordPlayerView==='pads')?'flex':'none'};">
            ${renderChordPlayerPadsHtml(song)}
          </div>
        </div>
        <div class="sticky-tray-split-right" id="sticky-tray-split-right">
          <div class="sticky-piano-keyboard" id="sticky-piano-keyboard" style="display:flex;">
            ${whiteKeys.map(k=>`<button type="button" class="sticky-piano-key white-key" data-sticky-note="${k.idx}" data-note-label="${k.label}"><span>${k.name}</span></button>`).join('')}
            ${blackKeys.map(k=>`<button type="button" class="sticky-piano-key black-key" data-sticky-note="${k.idx}" data-note-label="${k.label}" style="left:${k.left};"><span>${k.name}</span></button>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

function renderCuePianoFinder(){
  const mode = getCueNoteMode();
  const keyIdx = getCueKeyIdx();
  const activeNoteIdx = mode === '1st' ? (keyIdx + 4) % 12 : keyIdx;
  // (2026-07-13) spell cue key with flats (Bb) by default; prev: sharps (A#)
  const preferFlat = getCueAccidentalsPref() === 'flats';
  const keyName = spellNote(keyIdx, preferFlat);
  const whiteNotes = [
    { idx: 0, label: 'C' },
    { idx: 2, label: 'D' },
    { idx: 4, label: 'E' },
    { idx: 5, label: 'F' },
    { idx: 7, label: 'G' },
    { idx: 9, label: 'A' },
    { idx: 11, label: 'B' },
    // (2026-07-13) include top C (C5) on cue piano; prev: C4 to B4 only
    { idx: 12, label: 'C' }
  ];
  // (2026-07-13) realign black keys for 8 white keys (C4-C5); prev: 7 white keys
  const blackNotes = [
    { idx: 1, label: preferFlat ? 'Db' : 'C#', left: '8.9%' },
    { idx: 3, label: preferFlat ? 'Eb' : 'D#', left: '21.4%' },
    { idx: 6, label: preferFlat ? 'Gb' : 'F#', left: '46.4%' },
    { idx: 8, label: preferFlat ? 'Ab' : 'G#', left: '58.9%' },
    { idx: 10, label: 'Bb', left: '71.4%' }
  ];
  // (2026-07-13) compact piano template without extra newlines; prev: spaced
  return `<div class="cue-piano-wrap"><div class="cue-piano-toolbar"><div class="cue-piano-mode-wrap"><span class="cue-piano-label">Find Priest Key:</span><div class="cue-note-radio-group"><button type="button" class="cue-note-circle-btn ${(mode||'2nd')==='1st'?'selected':''}" data-note-mode="1st" title="Find by 1st Note"><span class="circle-radio-dot"></span><span>1st Note</span></button><button type="button" class="cue-note-circle-btn ${(mode||'2nd')==='2nd'?'selected':''}" data-note-mode="2nd" title="Find by 2nd Note"><span class="circle-radio-dot"></span><span>2nd Note</span></button></div></div><div class="cue-piano-key-badge">Key: <b class="cue-key-readout">${escapeHtml(keyName)}</b></div></div><div class="cue-piano-keyboard">${whiteNotes.map(n=>`<button type="button" class="cue-piano-key white-key ${activeNoteIdx===(n.idx%12)?'is-active':''}" data-piano-note="${n.idx}"><span>${n.label}</span></button>`).join('')}${blackNotes.map(n=>`<button type="button" class="cue-piano-key black-key ${activeNoteIdx===(n.idx%12)?'is-active':''}" data-piano-note="${n.idx}" style="left:${n.left};"><span>${n.label}</span></button>`).join('')}</div></div>`;
}

// (2026-07-13) trim cue chord offset for direct syllable alignment; prev: untrimmed
function renderCueChordPills(chordStr, cueId){
  let raw = getCueChordText(cueId, chordStr);
  if(raw && !state.editingCueChords) raw = raw.trimStart();
  if(state.editingCueChords && (chordStr || raw)){
    return `<div class="cue-chord-row is-editing"><input type="text" class="cue-chord-input" data-cue-id="${escapeHtml(cueId||'')}" value="${escapeHtml(raw)}" spellcheck="false" autocomplete="off"/></div>`;
  }
  if(!raw) return '';
  const preferFlat = getCueAccidentalsPref() === 'flats';
  const transposed = transposeSpacedChordLine(raw, getCueSemis(), preferFlat);
  return `<div class="cue-chord-row" data-base-chords="${escapeHtml(raw)}">${renderChordLine('>' + transposed)}</div>`;
}

// (2026-07-13) custom dropdown component & cue card selector; prev: select
// (2026-07-13) custom dropdown with optional real-time search & custom typing; prev: basic
// (2026-07-13) typeable main dropdown combobox or trigger select; prev: button trigger
function renderCustomDropdown({ id, value, options, className = '', style = '', placeholder = 'Select…', searchable = false, editable = false }){
  const normalized = options.map(opt => typeof opt === 'object' ? opt : { value: opt, label: opt });
  const current = normalized.find(o => String(o.value) === String(value)) || (editable ? { value: value || '', label: value || placeholder } : (normalized[0] || { value: '', label: placeholder }));

  if(editable){
    const fullClass = `custom-select is-combobox ${className}`.trim();
    return `
      <div class="${fullClass}" data-custom-select="${id}" style="${style}">
        <div class="custom-combobox-wrap">
          <input type="text" id="${id}" class="custom-select-trigger custom-combobox-input" value="${escapeHtml(value || '')}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false"/>
          <button type="button" class="custom-combobox-toggle" aria-label="Toggle options" tabindex="-1">
            <svg class="custom-select-chevron" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
        </div>
        <div class="custom-select-menu" role="listbox">
          <div class="custom-select-options-wrap" style="overflow-y:auto;max-height:210px;width:100%;box-sizing:border-box;">
            ${normalized.map(opt => {
              const isSelected = String(opt.value) === String(value);
              return `<div class="custom-select-option ${isSelected ? 'selected' : ''}" role="option" data-value="${escapeHtml(opt.value)}" aria-selected="${isSelected}">
                <span>${escapeHtml(opt.label)}</span>
                ${isSelected ? `<span class="custom-select-check">${iconCheckSmall()}</span>` : ''}
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>`;
  }

  const fullClass = `custom-select ${className} ${searchable ? 'has-search' : ''}`.trim();
  const searchInputHtml = searchable ? `
    <div class="custom-select-search-wrap" style="padding:4px;border-bottom:1px solid var(--line);margin-bottom:4px;flex-shrink:0;">
      <input type="text" class="custom-select-search-input" placeholder="Type custom artist or search..." autocomplete="off" style="width:100%;box-sizing:border-box;padding:7px 10px;font-size:12px;font-family:inherit;background:var(--bg-elev2);border:1px solid var(--line);border-radius:7px;color:var(--text);outline:none;"/>
    </div>` : '';

  return `
    <div class="${fullClass}" data-custom-select="${id}" style="${style}">
      <input type="hidden" id="${id}" value="${escapeHtml(current.value)}"/>
      <button type="button" class="custom-select-trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="custom-select-label">${escapeHtml(current.label)}</span>
        <svg class="custom-select-chevron" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
      </button>
      <div class="custom-select-menu" role="listbox">
        ${searchInputHtml}
        <div class="custom-select-options-wrap" style="${searchable?'overflow-y:auto;max-height:180px;':''}">
          ${normalized.map(opt => {
            const isSelected = String(opt.value) === String(current.value);
            return `<div class="custom-select-option ${isSelected ? 'selected' : ''}" role="option" data-value="${escapeHtml(opt.value)}" aria-selected="${isSelected}">
              <span>${escapeHtml(opt.label)}</span>
              ${isSelected ? `<span class="custom-select-check">${iconCheckSmall()}</span>` : ''}
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>`;
}

function wireCustomDropdowns(root = document){
  root.querySelectorAll('[data-custom-select]').forEach(container => {
    const id = container.dataset.customSelect;
    const trigger = container.querySelector('.custom-select-trigger');
    const menu = container.querySelector('.custom-select-menu');
    const optionsWrap = container.querySelector('.custom-select-options-wrap') || menu;
    if(!trigger || !menu) return;

    const isInputTrigger = trigger.tagName === 'INPUT';
    const hiddenInput = isInputTrigger ? trigger : container.querySelector('input[type="hidden"]');
    const labelSpan = container.querySelector('.custom-select-label');
    const toggleBtn = container.querySelector('.custom-combobox-toggle');
    const searchInput = isInputTrigger ? trigger : container.querySelector('.custom-select-search-input');
    if(!hiddenInput) return;

    // (2026-07-13) prevent synthetic input event from reopening artist combobox; prev: reopened
    let suppressReopen = false;
    const closeMenu = ()=>{
      container.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      toggleBtn?.setAttribute('aria-expanded', 'false');
    };

    const openMenu = ()=>{
      document.querySelectorAll('[data-custom-select].open').forEach(c => {
        if(c !== container){
          c.classList.remove('open');
          c.querySelector('.custom-select-trigger')?.setAttribute('aria-expanded', 'false');
          c.querySelector('.custom-combobox-toggle')?.setAttribute('aria-expanded', 'false');
        }
      });
      container.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      toggleBtn?.setAttribute('aria-expanded', 'true');
      if(searchInput && !isInputTrigger){
        searchInput.value = '';
        searchInput.dispatchEvent(new Event('input'));
        setTimeout(()=> searchInput.focus(), 80);
      }
    };

    if(isInputTrigger){
      trigger.onfocus = ()=> openMenu();
      trigger.onclick = (e)=>{ e.stopPropagation(); openMenu(); };
      if(toggleBtn){
        toggleBtn.onclick = (e)=>{
          e.stopPropagation();
          if(container.classList.contains('open')) closeMenu();
          else { openMenu(); trigger.focus(); }
        };
      }
    } else {
      trigger.onclick = (e)=>{
        e.stopPropagation();
        if(container.classList.contains('open')) closeMenu();
        else openMenu();
      };
    }

    if(searchInput){
      if(!isInputTrigger) searchInput.onclick = (e)=> e.stopPropagation();
      searchInput.oninput = ()=>{
        if(suppressReopen) return;
        if(isInputTrigger && !container.classList.contains('open')) openMenu();
        const cleanPunct = s => (s || '').toLowerCase().replace(/[^a-z0-9\s]/gi, ' ').replace(/\s+/g, ' ').trim();
        const rawQ = searchInput.value.trim();
        const qNorm = cleanPunct(rawQ);
        const qTokens = qNorm.split(' ').filter(Boolean);

        optionsWrap.querySelectorAll('.custom-select-option:not(.dynamic-custom-opt)').forEach(opt => {
          const text = opt.querySelector('span')?.textContent || '';
          const optNorm = cleanPunct(text);
          const matches = qTokens.length === 0 || qTokens.every(tok => optNorm.includes(tok));
          opt.style.display = matches ? 'flex' : 'none';
        });
        const existingDynamic = optionsWrap.querySelector('.dynamic-custom-opt');
        if(existingDynamic) existingDynamic.remove();
        if(rawQ){
          const exact = Array.from(optionsWrap.querySelectorAll('.custom-select-option:not(.dynamic-custom-opt)')).some(o => cleanPunct(o.dataset.value) === qNorm);
          if(!exact){
            const dyn = document.createElement('div');
            dyn.className = 'custom-select-option dynamic-custom-opt';
            dyn.dataset.value = rawQ;
            dyn.innerHTML = `<span>+ Use "${escapeHtml(rawQ)}" (Custom)</span>`;
            dyn.onclick = (e)=>{
              e.stopPropagation();
              const val = dyn.dataset.value;
              suppressReopen = true;
              hiddenInput.value = val;
              if(labelSpan) labelSpan.textContent = val;
              closeMenu();
              if(isInputTrigger) trigger.blur();
              hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
              hiddenInput.dispatchEvent(new Event('change', { bubbles: true }));
              if(typeof hiddenInput.onchange === 'function'){
                hiddenInput.onchange({ target: hiddenInput });
              }
              suppressReopen = false;
            };
            optionsWrap.insertBefore(dyn, optionsWrap.firstChild);
          }
        }
      };
    }

    container.querySelectorAll('.custom-select-option').forEach(opt => {
      opt.onclick = (e)=>{
        e.stopPropagation();
        const val = opt.dataset.value;
        const text = opt.querySelector('span')?.textContent || val;
        hiddenInput.value = val;
        if(labelSpan) labelSpan.textContent = text;
        container.querySelectorAll('.custom-select-option').forEach(o => {
          o.classList.remove('selected');
          o.setAttribute('aria-selected', 'false');
          o.querySelector('.custom-select-check')?.remove();
        });
        opt.classList.add('selected');
        opt.setAttribute('aria-selected', 'true');
        opt.insertAdjacentHTML('beforeend', `<span class="custom-select-check">${iconCheckSmall()}</span>`);
        suppressReopen = true;
        closeMenu();
        if(isInputTrigger) trigger.blur();
        hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
        hiddenInput.dispatchEvent(new Event('change', { bubbles: true }));
        if(typeof hiddenInput.onchange === 'function'){
          hiddenInput.onchange({ target: hiddenInput });
        }
        suppressReopen = false;
      };
    });
  });
}

// (2026-07-13) canonical mass part sorting & inline title dropdown; prev: unsorted & squished
function renderMassPartCueCard(song, isPeek = false){
  if(isPersonalSong(song)) return '';
  // (2026-07-13) render piano pitch finder on liturgical dialogue songs; prev: omitted
  if(song.id && String(song.id).startsWith('lit-')){
    // (2026-07-13) only show piano on dialogue songs with chords; prev: all lit- songs
    const litHasChords = (song.body || '').split('\n').some(l => classifyLine(l) === 'chord' || l.trim().startsWith('>'));
    if(!litHasChords) return '';
    // (2026-07-13) translate lit cue header title & add BIS/ENG button; prev: Bisaya title only
    const rawCleanTitle = cleanSongTitleForDisplay(song.title) || 'Liturgical Dialogue';
    const cleanTitle = getMassLang() === 'english'
      ? (song.id === 'lit-ebanghelyo' ? 'Gospel Dialogue' : (song.id === 'lit-preface' ? 'Preface Dialogue' : rawCleanTitle))
      : rawCleanTitle;
    const canEditLit = !!(typeof firebaseUser !== 'undefined' && firebaseUser && firebaseUser.email && firebaseUser.email.toLowerCase().trim() === 'johnpaulinso123@gmail.com');
    const langLitBtn = !isPeek ? `<button type="button" class="cue-toggle-btn btn-cue-lang-toggle" data-toggle-mass-lang="1" title="Switch Mass responses between Bisaya and English">${getMassLang()==='english' ? 'ENG' : 'BIS'}</button>` : '';
    const editLitBtn = (!isPeek && canEditLit) ? `<button type="button" class="cue-toggle-btn" id="btn-edit-lit-dialogue" title="Edit Dialogue Page">${iconEdit()}<span>Edit</span></button>` : '';
    if(state.hideCueCard){
      return `<div class="masspart-cue-card collapsed" ${isPeek ? '' : 'id="masspart-cue-card"'}><div class="masspart-cue-header"><div class="masspart-cue-title"><span class="masspart-cue-star">&#10022;</span><span class="masspart-cue-title-text">${escapeHtml(cleanTitle)}</span></div><div class="masspart-cue-actions">${langLitBtn}${editLitBtn}${!isPeek ? `<button type="button" class="cue-toggle-btn" id="btn-toggle-cue" title="Show Pitch Finder">${iconCueShow()}<span>Show Piano</span></button>` : ''}</div></div></div>`;
    }
    return `<div class="masspart-cue-card" ${isPeek ? '' : 'id="masspart-cue-card"'}><div class="masspart-cue-header"><div class="masspart-cue-title"><span class="masspart-cue-star">&#10022;</span><span class="masspart-cue-title-text">${escapeHtml(cleanTitle)}</span></div><div class="masspart-cue-actions">${langLitBtn}${editLitBtn}${!isPeek ? `<button type="button" class="cue-toggle-btn" id="btn-toggle-cue" title="Hide Pitch Finder">${iconCueHide()}<span>Hide Piano</span></button>` : ''}</div></div>${renderCuePianoFinder()}</div>`;
  }
  const rawParts = song.massParts || [];
  if(!rawParts || rawParts.length === 0) return '';
  const order = (state.massParts && state.massParts.length > 0) ? state.massParts : DEFAULT_MASS_PARTS;
  const parts = [...rawParts].sort((a,b)=>{
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if(ia >= 0 && ib >= 0) return ia - ib;
    if(ia >= 0) return -1;
    if(ib >= 0) return 1;
    return a.localeCompare(b);
  });
  const currentPart = (state.selectedViewerMassPart && parts.includes(state.selectedViewerMassPart))
    ? state.selectedViewerMassPart
    : parts[0];
  const cue = findMassPartCue(currentPart);
  if(!cue) return '';

  const selectorHtml = parts.length > 1 ? renderCustomDropdown({
    id: isPeek ? 'viewer-masspart-select-peek' : 'viewer-masspart-select',
    value: currentPart,
    options: parts.map(p=>({ value: p, label: p })),
    className: 'compact',
    style: 'display:inline-block;width:auto;min-width:110px;'
  }) : '';

  const isCueHidden = song.hideCueCard !== undefined ? !!song.hideCueCard : !!state.hideCueCard;
  if(isCueHidden){
    return `
      <div class="masspart-cue-card collapsed" ${isPeek ? '' : 'id="masspart-cue-card"'}>
        <div class="masspart-cue-header">
          <div class="masspart-cue-title">
            <span class="masspart-cue-star">&#10022;</span>
            ${parts.length > 1 ? selectorHtml : `<span class="masspart-cue-title-text">${escapeHtml(currentPart.toUpperCase())}</span>`}
          </div>
          <div class="masspart-cue-actions">
            ${!isPeek ? `<button class="cue-toggle-btn" id="btn-toggle-cue" title="Show Liturgical Cues">${iconCueShow()}<span>Show</span></button>` : ''}
          </div>
        </div>
      </div>`;
  }

  const hasAnyChords = (cue.cues||[]).some(c=>!!c.chords) || !!(cue.postPrayer && cue.postPrayer.chords);
  const editCueBtnHtml = hasAnyChords
    ? `<button class="cue-toggle-btn ${state.editingCueChords?'is-active':''}" id="btn-edit-cue" title="Adjust chord spacing">${state.editingCueChords ? 'Done' : 'Spacing'}</button>`
    : '';

  const cueItemsHtml = (cue.cues||[]).map((c, idx)=>{
    const cid = c.id || `${currentPart.toLowerCase()}-${idx}`;
    return `
    <div class="cue-item">
      <div class="cue-line cue-priest"><span class="dialogue-badge priest-badge">${iconPriestCross()} Priest</span><span class="cue-text">${escapeHtml(c.priest)}</span></div>
      ${c.response ? `
        ${c.chords ? renderCueChordPills(c.chords, cid) : ''}
        <div class="cue-line cue-response">
          <span class="dialogue-badge response-badge">${iconPeopleGroup()} Response</span>
          <span class="cue-text">${escapeHtml(c.response)}</span>
        </div>
      ` : renderCueChordPills(c.chords, cid)}
    </div>`;
  }).join('');

  let postSongHtml = '';
  if(cue.postPrayer && currentPart.toLowerCase() !== 'communion'){
    const postCid = cue.postPrayer.id || `${currentPart.toLowerCase()}-post`;
    postSongHtml += `
      <div class="cue-item cue-sub-section">
        <div class="cue-sub-title">After Song &bull; Collect Prayer</div>
        <div class="cue-line cue-priest"><span class="dialogue-badge priest-badge">${iconPriestCross()} Priest</span><span class="cue-text">${escapeHtml(cue.postPrayer.priest)}</span></div>
        ${cue.postPrayer.chords ? renderCueChordPills(cue.postPrayer.chords, postCid) : ''}
        <div class="cue-line cue-response">
          <span class="dialogue-badge response-badge">${iconPeopleGroup()} Response</span>
          <span class="cue-text">${escapeHtml(cue.postPrayer.response)}</span>
        </div>
      </div>`;
  }

  return `
    <div class="masspart-cue-card" ${isPeek ? '' : 'id="masspart-cue-card"'}>
      <div class="masspart-cue-header">
        <div class="masspart-cue-title">
          <span class="masspart-cue-star">&#10022;</span>
          ${parts.length > 1 ? selectorHtml : `<span class="masspart-cue-title-text">${escapeHtml(currentPart.toUpperCase())}</span>`}
        </div>
        <div class="masspart-cue-actions">
          ${!isPeek ? `
          <!-- (2026-07-13) one-tap Bisaya/English language toggle in cue card header; prev: Bisaya only -->
          <button type="button" class="cue-toggle-btn btn-cue-lang-toggle" data-toggle-mass-lang="1" title="Switch Mass responses & cues between Bisaya and English">${getMassLang()==='english' ? 'ENG' : 'BIS'}</button>
          <button class="cue-toggle-btn btn-open-cue-editor" id="btn-open-cue-editor" title="Edit Liturgical Dialogue & Chords" data-mp="${escapeHtml(currentPart)}">
            <span style="display:inline-flex;align-items:center;width:11px;height:11px;">${iconEdit()}</span>
            <span>Edit Cue</span>
          </button>
          ${editCueBtnHtml}
          <button class="cue-toggle-btn" id="btn-toggle-cue" title="Hide Liturgical Cues">${iconCueHide()}<span>Hide</span></button>
          ` : ''}
        </div>
      </div>
      ${hasAnyChords ? renderCuePianoFinder() : ''}
      <div class="masspart-cue-body">
        ${cueItemsHtml}
        ${postSongHtml}
      </div>
    </div>`;
}

function renderMassPartFooterCue(song){
  if(song.id && String(song.id).startsWith('lit-')) return '';
  const parts = song.massParts || [];
  if(!parts || parts.length === 0) return '';
  const currentPart = (state.selectedViewerMassPart && parts.includes(state.selectedViewerMassPart))
    ? state.selectedViewerMassPart
    : parts[0];
  const cue = findMassPartCue(currentPart);
  if(!cue || !cue.doxology) return '';

  if(state.hideDoxology){
    return `
      <div class="masspart-cue-card collapsed" style="margin:20px -16px 8px -16px;border-top:1px solid var(--line);">
        <div class="masspart-cue-header">
          <div class="masspart-cue-title">
            <span class="masspart-cue-star">&#10022;</span>
            <span class="masspart-cue-title-text">Doxology Cue (Human sa Amahan Namo)</span>
          </div>
          <div class="masspart-cue-actions">
            <button class="cue-toggle-btn" id="btn-toggle-doxology" title="Show Doxology Cue">${iconCueShow()}<span>Show</span></button>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="masspart-cue-card" style="margin:20px -16px 8px -16px;border-top:1px solid var(--line);">
      <div class="masspart-cue-header">
        <div class="masspart-cue-title">
          <span class="masspart-cue-star">&#10022;</span>
          <span class="masspart-cue-title-text">Doxology Cue (Human sa Amahan Namo)</span>
        </div>
        <div class="masspart-cue-actions">
          <button class="cue-toggle-btn" id="btn-toggle-doxology" title="Hide Doxology Cue">${iconCueHide()}<span>Hide</span></button>
        </div>
      </div>
      <div class="masspart-cue-body">
        <div class="cue-item">
          <div class="cue-line cue-priest"><span class="dialogue-badge priest-badge">${iconPriestCross()} Priest</span><span class="cue-text">${escapeHtml(cue.doxology.priest)}</span></div>
        </div>
      </div>
    </div>`;
}

// (2026-07-13) intro melody with top right play button; prev: no play button
let activeMelodyPlayback = null;
function stopActiveMelodyPlayback(){
  if(!activeMelodyPlayback) return;
  if(activeMelodyPlayback.timers){
    activeMelodyPlayback.timers.forEach(t=>clearTimeout(t));
  }
  if(activeMelodyPlayback.activeNotes){
    activeMelodyPlayback.activeNotes.forEach(el=>el.classList.remove('playing'));
  }
  if(activeMelodyPlayback.btn){
    activeMelodyPlayback.btn.classList.remove('is-playing');
    activeMelodyPlayback.btn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> <span>Play</span>`;
  }
  activeMelodyPlayback = null;
}

// (2026-07-13) single play button melody player working in viewer & edit mode; prev: multi-button
function handleStaffPlayClick(btn){
  try{
    if(!pianoAudioCtx) pianoAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(pianoAudioCtx.state === 'suspended') pianoAudioCtx.resume();
  }catch(e){}

  if(activeMelodyPlayback && activeMelodyPlayback.btn === btn){
    stopActiveMelodyPlayback();
    return;
  }
  stopActiveMelodyPlayback();

  const container = btn.closest('.intro-melody-box') || btn.closest('#f-intro-melody-preview') || document.getElementById('f-intro-melody-preview') || document;
  const noteEls = Array.from(container.querySelectorAll('.staff-note-group[data-staff-note]'));
  if(!noteEls.length) return;

  const tempoVal = document.getElementById('f-tempo')?.value;
  const curSong = currentSong();
  const bpm = tempoVal ? (parseInt(tempoVal, 10) || 90) : (curSong?.tempo ? (parseInt(curSong.tempo, 10) || 90) : 90);
  const intervalMs = Math.max(280, Math.min(500, Math.round(36000 / bpm)));

  btn.classList.add('is-playing');
  btn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h12v12H6z"/></svg> <span>Stop</span>`;

  // (2026-07-13) space-gap pause timing & simultaneous chord audio; prev: linear
  const timers = [];
  activeMelodyPlayback = { btn, timers, activeNotes: noteEls };

  let currentTimeMs = 0;
  let prevCol = null;
  let prevLen = 0;

  noteEls.forEach((el)=>{
    const rawSemis = el.dataset.staffNote || '';
    const semis = rawSemis.split(',').map(s=>parseInt(s.trim(), 10)).filter(n=>!isNaN(n));
    const col = el.dataset.col !== undefined ? parseInt(el.dataset.col, 10) : null;
    const len = el.dataset.len !== undefined ? parseInt(el.dataset.len, 10) : 1;

    if(prevCol !== null && col !== null){
      const gap = Math.max(0, col - (prevCol + prevLen));
      if(gap > 1){
        // (2026-07-13) gentle musical pause for long spaces; prev: up to 3.5x beat pause
        const extraPause = Math.min(intervalMs * 0.75, (gap - 1) * (intervalMs * 0.12));
        currentTimeMs += extraPause;
      }
    }
    prevCol = col;
    prevLen = len;

    const playAt = currentTimeMs;
    const t = setTimeout(()=>{
      semis.forEach(semi => playPianoNote(semi));
      el.classList.add('playing');
      const offT = setTimeout(()=>el.classList.remove('playing'), intervalMs * 0.75);
      timers.push(offT);
    }, playAt);
    timers.push(t);

    currentTimeMs += intervalMs;
  });

  const endT = setTimeout(()=>{
    stopActiveMelodyPlayback();
  }, currentTimeMs + 100);
  timers.push(endT);
}
window.handleStaffPlayClick = handleStaffPlayClick;
window.playPianoNote = playPianoNote;

// (2026-07-13) render accordion dropdown for intro melody; prev: static box
function renderIntroMelodySection(introMelody, isCollapsed, songId, transposeOffset = 0, preferFlat = false){
  if(!introMelody || !introMelody.trim()) return '';
  const lines = introMelody.split(/\r?\n/).map(l=>l.trimEnd()).filter(l=>l.trim().length > 0);
  const parsedStaffs = [];
  lines.forEach(line=>{
    if(/^(?:>|\s)*(?:intro\s*:)/i.test(line)) return;
    const staff = renderMelodyStaffLine(line, transposeOffset, preferFlat);
    if(staff) parsedStaffs.push(staff);
  });
  if(!parsedStaffs.length) return '';
  // (2026-07-13) compact bottom padding and balanced staff spacing; prev: 12px 14px + 4px
  const staffsHtml = parsedStaffs.map((staffHtml, idx)=>`
    <div class="intro-staff-block" data-staff-block="${idx}" style="margin-bottom:${idx < parsedStaffs.length - 1 ? '14px' : '0px'};">
      ${staffHtml}
    </div>
  `).join('');
  const collapsed = !!isCollapsed;
  return `
    <div class="intro-melody-box ${collapsed ? 'is-collapsed' : ''}" data-song-id="${escapeHtml(songId||'')}" style="margin:4px 0 16px 0;padding:${collapsed ? '8px 14px' : '10px 14px 10px'};border-radius:12px;transition:padding 0.2s ease;">
      <div class="intro-melody-header" data-toggle-intro-melody="true" style="font-size:11px;font-weight:800;color:var(--accent);letter-spacing:0.8px;text-transform:uppercase;margin-bottom:${collapsed ? '0' : '10px'};display:flex;align-items:center;justify-content:space-between;cursor:pointer;user-select:none;">
        <div class="intro-melody-toggle" style="display:flex;align-items:center;gap:7px;flex:1;cursor:pointer;">
          <svg class="intro-chevron-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;transform:${collapsed ? 'rotate(-90deg)' : 'rotate(0deg)'};color:var(--text-dim);"><polyline points="6 9 12 15 18 9"></polyline></svg>
          <span style="display:flex;align-items:center;gap:6px;">&#9835; Intro Melody</span>
          ${collapsed ? '<span class="intro-collapsed-hint" style="font-size:10px;font-weight:600;color:var(--text-dim);letter-spacing:0.4px;text-transform:none;opacity:0.75;">(Tap to view)</span>' : ''}
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="staff-play-btn" data-play-staff-all="true" onclick="event.stopPropagation(); handleStaffPlayClick(this);" title="Play Intro Melody" style="touch-action:manipulation;">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> <span>Play</span>
          </button>
        </div>
      </div>
      <div class="intro-melody-content" style="display:${collapsed ? 'none' : 'block'};">
        ${staffsHtml}
      </div>
    </div>`;
}

// (2026-07-13) reusable full-fidelity song sheet renderer for carousel slides; prev: custom peek panel
// (2026-07-13) YouTube practice link + auto lyrics-video fallback helpers; prev: plain link only
function getSongLyricsSearchUrl(song){
  const title = cleanSongTitleForDisplay((song && song.title) || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const artist = String(getEffectiveSongArtist(song) || (song && song.artist) || '').trim();
  const q = [title, (artist && artist.toLowerCase() !== 'unknown' && !/misal/i.test(artist)) ? artist : '', 'lyrics video'].filter(Boolean).join(' ');
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
}
function extractYouTubeVideoId(url){
  if(!url) return null;
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}
function renderSongPracticePillsHtml(song){
  if(!song) return '';
  const searchUrl = getSongLyricsSearchUrl(song);
  if(song.referenceUrl){
    const ytId = extractYouTubeVideoId(song.referenceUrl);
    const refBtn = ytId
      ? `<button type="button" class="yt-practice-pill" data-open-yt-modal="${escapeHtml(song.referenceUrl)}" data-yt-title="${escapeHtml(cleanSongTitleForDisplay(song.title))}">&#9654; Practice Video</button>`
      : `<a class="yt-practice-pill" href="${escapeHtml(song.referenceUrl)}" target="_blank" rel="noopener">&#9654; Reference</a>`;
    return `<span>${refBtn}</span><span><a class="yt-practice-pill is-lyrics-search" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener">&#9835; Lyrics Video</a></span>`;
  }
  return `<span><a class="yt-practice-pill is-lyrics-search" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener">&#9654; Lyrics Video</a></span>`;
}
function openYouTubePracticeModal(url, title){
  const existing = document.getElementById('yt-practice-modal');
  if(existing) existing.remove();
  const vid = extractYouTubeVideoId(url);
  if(!vid){ window.open(url, '_blank', 'noopener'); return; }
  const modal = document.createElement('div');
  modal.id = 'yt-practice-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(5,8,16,0.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="width:min(94vw,680px);background:var(--bg-elev);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.65);">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid var(--line);gap:10px;">
        <div style="font-weight:800;font-size:14px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">&#9654; ${escapeHtml(title || 'Practice Video')}</div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
          <a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:700;color:var(--accent);text-decoration:none;">Open YouTube &nearr;</a>
          <button type="button" class="icon-btn" id="btn-close-yt-modal" style="width:30px;height:30px;">${iconClose()}</button>
        </div>
      </div>
      <div style="position:relative;padding-top:56.25%;background:#000;">
        <iframe src="https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0" style="position:absolute;inset:0;width:100%;height:100%;border:0;" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e)=>{ if(e.target === modal) modal.remove(); });
  const cBtn = modal.querySelector('#btn-close-yt-modal');
  if(cBtn) cBtn.onclick = ()=> modal.remove();
}
function renderSongSheetContent(s, isPeek){
  if(!s) return '';
  const offset = s.transposeOffset||0;
  // (2026-07-13) use getEffectiveSongKey for viewer transpose; prev: s.key
  const effKey = getEffectiveSongKey(s);
  const preferFlat = FLAT_KEYS.has(transposeKeyLabel(effKey, offset));
  // (2026-07-13) translate built-in lit-ebanghelyo/lit-preface body in English mode; prev: Bisaya body only
  let effectiveRawBody = getLiturgicalDialogueBodyForLang(s);
  if(isPrayersOfFaithfulSong(s)){
    const pSlots = getPsalmSlots(s);
    const pIdx = (state.psalmActiveSlot >= 0 && state.psalmActiveSlot < pSlots.length) ? state.psalmActiveSlot : 0;
    const pTxt = (pSlots[pIdx] || '').trim();
    if(pTxt) effectiveRawBody = applyPrayerResponseToBody(effectiveRawBody, pTxt);
  }
  const body = offset ? transposeBody(effectiveRawBody, offset, preferFlat) : effectiveRawBody;
  const flag = getSongFlag(s);
  const flagPill = flag ? `<span class="song-flag-pill" style="background-color:${flag.color};"></span>` : '';
  const isLit = !!(s && s.id && String(s.id).startsWith('lit-'));
  const isMisalRomano = isLit || /misal\s*romano/i.test(s.artist || '') || /misal\s*romano/i.test(s.title || '') || (s.categories || []).some(c => /misal\s*romano/i.test(c));
  // (2026-07-13) force lyrics-only for allseasonschoir including peeks; prev: non-peek only
  const isMemberLyricsOnly = isPptOnlyUser();
  const isLyricsMode = isMemberLyricsOnly || (!isPeek && state.viewerDisplayMode === 'lyrics');
  // (2026-07-13) compact dialogue cue rendering; prev: pre-wrap newlines
  const rawLines = (body||'').split('\n');
  const renderedLines = [];
  let prefaceCueRendered = false;
  let activeVoicePart = null;
  for(let i = 0; i < rawLines.length; i++){
    const line = rawLines[i];
    const cls = classifyLine(line);
    if(cls === 'melody'){
      if(!isLyricsMode) renderedLines.push(renderMelodyStaffLine(line, offset, preferFlat));
    } else if(cls === 'bracket'){
      if(!isLyricsMode) renderedLines.push(`<div class="lyric-line">${renderBracketLine(line)}</div>`);
    } else if(cls === 'divider'){
      // (2026-07-13) suppress duplicate & cue-adjacent dividers; prev: double borders
      while(renderedLines.length > 0 && renderedLines[renderedLines.length - 1] === '<div>&nbsp;</div>'){
        renderedLines.pop();
      }
      if(renderedLines.length === 0){
        while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
        continue;
      }
      if(renderedLines[renderedLines.length - 1] === '<hr class="chart-hr"/>'){
        while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
        continue;
      }
      if(renderedLines.length > 0 && renderedLines[renderedLines.length - 1].includes('dialogue-cue-item')){
        renderedLines[renderedLines.length - 1] = renderedLines[renderedLines.length - 1].replace('dialogue-cue-item', 'dialogue-cue-item no-border');
      }
      renderedLines.push(`<hr class="chart-hr"/>`);
      while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
    } else if(cls === 'section'){
      // (2026-07-13) preface cue piano above pag-ampo ibabaw; prev: preface dialogue
      if(s.id === 'lit-preface' && !isPeek && !prefaceCueRendered && (/pag-?ampo\s+ibabaw|prayer\s+over\s+the\s+offerings/i.test(line) || /pasiuna\s+nga\s+pag-?ampo|preface\s+dialogue/i.test(line))){
        prefaceCueRendered = true;
        while(renderedLines.length > 0 && (renderedLines[renderedLines.length - 1] === '<hr class="chart-hr"/>' || renderedLines[renderedLines.length - 1] === '<div>&nbsp;</div>')){
          renderedLines.pop();
        }
        renderedLines.push(renderMassPartCueCard(s));
      }
      // (2026-07-13) track Men/Women/All voice sections in viewer; prev: plain section
      const vTag = detectVoiceBlockHeader(line);
      if(vTag === 'men'){
        activeVoicePart = 'men';
        renderedLines.push(`<div class="section-line"><span class="voice-part-badge is-men">${escapeHtml(line.replace(/^[\[\(]|[\]\):]+$/g, '').trim())}</span></div>`);
      } else if(vTag === 'women'){
        activeVoicePart = 'women';
        renderedLines.push(`<div class="section-line"><span class="voice-part-badge is-women">${escapeHtml(line.replace(/^[\[\(]|[\]\):]+$/g, '').trim())}</span></div>`);
      } else if(vTag === 'all'){
        activeVoicePart = null;
        renderedLines.push(`<div class="section-line">${escapeHtml(line.replace(/^[\[\(]|[\]\):]+$/g, '').trim())}</div>`);
      } else {
        activeVoicePart = null;
        if(!isMisalRomano || /homil|kredo|creed|nagatoo|katilingban|faithful/i.test(line)){
          renderedLines.push(`<div class="section-line" style="${isMisalRomano ? 'margin-top:14px;margin-bottom:8px;font-size:13px;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:0.6px;' : ''}">${escapeHtml(line.replace(/^[\[\(]|[\]\)]$/g, ''))}</div>`);
        }
      }
      while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
    } else if(cls === 'priest'){
      // (2026-07-13) fallback preface cue above pag-ampo ibabaw; prev: maanaa only
      if(s.id === 'lit-preface' && !isPeek && !prefaceCueRendered && (/pag-?ampo\s+ibabaw|prayer\s+over\s+the\s+offerings/i.test(line) || /maanaa\s+kaninyo|the\s+lord\s+be\s+with\s+you/i.test(line))){
        prefaceCueRendered = true;
        while(renderedLines.length > 0 && (renderedLines[renderedLines.length - 1] === '<hr class="chart-hr"/>' || renderedLines[renderedLines.length - 1] === '<div>&nbsp;</div>')){
          renderedLines.pop();
        }
        renderedLines.push(renderMassPartCueCard(s));
      }
      const pData = extractPriestData(line);
      let nextIdx = i + 1;
      while(nextIdx < rawLines.length && classifyLine(rawLines[nextIdx]) === 'blank') nextIdx++;
      let chordLine = null, respLine = null;
      if(nextIdx < rawLines.length && classifyLine(rawLines[nextIdx]) === 'chord'){
        let afterChordIdx = nextIdx + 1;
        while(afterChordIdx < rawLines.length && classifyLine(rawLines[afterChordIdx]) === 'blank') afterChordIdx++;
        if(afterChordIdx < rawLines.length && classifyLine(rawLines[afterChordIdx]) === 'response'){
          chordLine = rawLines[nextIdx];
          respLine = rawLines[afterChordIdx];
          i = afterChordIdx;
        }
      } else if(nextIdx < rawLines.length && classifyLine(rawLines[nextIdx]) === 'response'){
        respLine = rawLines[nextIdx];
        i = nextIdx;
      }

      if(respLine){
        const rData = extractResponseData(respLine);
        const mSpaces = chordLine ? chordLine.match(/^>\s*/) : null;
        const leadCount = mSpaces ? (mSpaces[0].length - 1) : 0;
        const alignedChordLine = chordLine ? (leadCount < 8 ? ('>' + ' '.repeat(8 - leadCount) + chordLine.replace(/^>\s*/, '')) : chordLine) : null;
        // (2026-07-13) omit dialogue chord row in lyrics mode; prev: always shown
        const chordHtml = (!isLyricsMode && alignedChordLine) ? `<div class="cue-chord-row" data-base-chords="${escapeHtml(alignedChordLine.replace(/^>/, ''))}">${renderChordLine(alignedChordLine)}</div>` : '';
        renderedLines.push(`<div class="cue-item dialogue-cue-item"><div class="cue-line cue-priest"><span class="dialogue-badge priest-badge">${iconPriestCross()} ${escapeHtml(pData.role)}</span><span class="cue-text">${escapeHtml(pData.text)}</span></div>${chordHtml}<div class="cue-line cue-response"><span class="dialogue-badge response-badge">${iconPeopleGroup()} ${escapeHtml(rData.role)}</span><span class="cue-text">${escapeHtml(rData.text)}</span></div></div>`);
        while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
      } else {
        renderedLines.push(`<div class="cue-item dialogue-cue-item"><div class="cue-line cue-priest"><span class="dialogue-badge priest-badge">${iconPriestCross()} ${escapeHtml(pData.role)}</span><span class="cue-text">${escapeHtml(pData.text)}</span></div></div>`);
        while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
      }
    } else if(cls === 'chord'){
      let nextIdx = i + 1;
      while(nextIdx < rawLines.length && classifyLine(rawLines[nextIdx]) === 'blank') nextIdx++;
      if(nextIdx < rawLines.length && classifyLine(rawLines[nextIdx]) === 'response'){
        const rData = extractResponseData(rawLines[nextIdx]);
        i = nextIdx;
        const mSpaces = line.match(/^>\s*/);
        const leadCount = mSpaces ? (mSpaces[0].length - 1) : 0;
        const alignedChordLine = leadCount < 8 ? ('>' + ' '.repeat(8 - leadCount) + line.replace(/^>\s*/, '')) : line;
        // (2026-07-13) hide chord row above response in lyrics mode; prev: always shown
        const chordRowHtml = isLyricsMode ? '' : `<div class="cue-chord-row">${renderChordLine(alignedChordLine)}</div>`;
        renderedLines.push(`<div class="cue-item dialogue-cue-item">${chordRowHtml}<div class="cue-line cue-response"><span class="dialogue-badge response-badge">${iconPeopleGroup()} ${escapeHtml(rData.role)}</span><span class="cue-text">${escapeHtml(rData.text)}</span></div></div>`);
        while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
      } else {
        // (2026-07-13) omit standalone chord lines in lyrics mode; prev: rendered line
        if(!isLyricsMode){
          renderedLines.push(`<div class="lyric-line">${renderChordLine(line)}</div>`);
        }
      }
    } else if(cls === 'response'){
      const rData = extractResponseData(line);
      renderedLines.push(`<div class="cue-item dialogue-cue-item"><div class="cue-line cue-response"><span class="dialogue-badge response-badge">${iconPeopleGroup()} ${escapeHtml(rData.role)}</span><span class="cue-text">${escapeHtml(rData.text)}</span></div></div>`);
      while(i + 1 < rawLines.length && rawLines[i + 1].trim() === ''){ i++; }
    } else if(cls === 'blank'){
      // (2026-07-13) collapse duplicate blanks in lyrics mode; prev: kept every blank
      if(!isLit && (!isLyricsMode || (renderedLines.length > 0 && renderedLines[renderedLines.length - 1] !== '<div>&nbsp;</div>'))){
        renderedLines.push(`<div>&nbsp;</div>`);
      }
    } else {
      // (2026-07-13) render start & mid-line Men/Women/All spans in viewer; prev: whole-line only
      const fmt = (txt)=> isLyricsMode ? escapeHtml(stripArrangementCues(txt.replace(/<[^>]+>/g, ''))) : renderLyricWithCues(txt);
      const lyricHtml = renderInlineVoiceHtml(line, activeVoicePart, fmt, false);
      renderedLines.push(`<div class="lyric-line">${lyricHtml}</div>`);
    }
  }
  const lines = renderedLines.join('');

  // (2026-07-13) hide cue card in lyrics mode; prev: always rendered
  return `
    ${(s.id === 'lit-preface' || isLyricsMode) ? '' : renderMassPartCueCard(s, isPeek)}
    ${isMisalRomano ? '' : `
      <div class="chart-title" style="display:flex;align-items:center;gap:6px;">
        ${flagPill}
        <span>${escapeHtml(cleanSongTitleForDisplay(s.title))}</span>
        <button type="button" class="song-fav-star-btn" data-viewer-fav-id="${s.id}" title="${s.favorite ? 'Remove from favorites' : 'Add to favorites'}">
          ${iconStar(!!s.favorite)}
        </button>
      </div>
      <div class="chart-artist">${escapeHtml(getEffectiveSongArtist(s)||s.artist||'')}</div>
      <div class="chart-meta-inline">
        ${isMemberLyricsOnly ? '' : `
        <span>Key <b>${escapeHtml(transposeKeyLabel(effKey, offset)||'—')}</b></span>
        <span>Capo <b>${s.capo||0}</b></span>
        <span>Tempo <b>${s.tempo||'—'}</b> BPM</span>
        <span>Time <b>${escapeHtml(s.timeSig||'4/4')}</b></span>
        <span>Style <b>${escapeHtml(s.style||'—')}</b></span>
        <span>Instr. <b>${escapeHtml(s.instrument||'—')}</b></span>`}
        ${renderSongPracticePillsHtml(s)}
      </div>
    `}
    ${isMemberLyricsOnly ? '' : renderIntroMelodySection(s.introMelody, s.introMelodyCollapsed, s.id, offset, preferFlat)}
    <div class="chart-body" ${isPeek ? '' : 'id="chart-body"'}>${lines}</div>
    ${renderMassPartFooterCue(s)}
  `;
}

// (2026-07-13) render identical full-fidelity adjacent song sheet slide; prev: text preview
function renderPeekSlide(s, isNext, fontSize){
  if(!s) return '';
  return `
    <div class="chart-wrap chart-slide ${isNext?'is-next':'is-prev'}" id="${isNext?'peek-slide-next':'peek-slide-prev'}" style="font-size:${fontSize}px">
      ${renderSongSheetContent(s, true)}
    </div>`;
}

// (2026-07-13) support split-screen response panel on SALMO BOGO & Prayers of the Faithful; prev: Salmo Bogo only
function isPsalmSong(song){
  if(!song) return false;
  return /salmo\s+bogo/i.test(song.title || '');
}
function isPrayersOfFaithfulSong(song){
  if(!song) return false;
  return song.id === 'lit-gospel' || /ebanghelyo|prayers\s+of\s+the\s+faithful|pag-?ampo\s+sa\s+katilingban/i.test(song.title || '');
}
function hasSplitResponsePanel(song){
  return isPsalmSong(song) || isPrayersOfFaithfulSong(song);
}
// (2026-07-13) seed Prayer R1 from Pag-ampo sa Katilingban Response in body; prev: generic fallback
// (2026-07-13) mirror active R1-R10 prayer response into Pag-ampo sa Katilingban body; prev: static body
function applyPrayerResponseToBody(body, respText){
  const cleanResp = String(respText || '').trim();
  if(!body || !cleanResp) return body;
  const idx = body.search(/pag-?ampo\s+sa\s+katilingban|prayers\s+of\s+the\s+faithful/i);
  if(idx < 0) return body;
  const head = body.slice(0, idx);
  const lines = body.slice(idx).split(/\r?\n/);
  for(let i = 0; i < lines.length; i++){
    const m = /^((?:[\u2669\u211fR]\s*)?(?:Response|People|All)\s*[:\-]\s*)(.*)$/i.exec(lines[i].trim());
    if(m){
      let endIdx = i + 1;
      while(endIdx < lines.length){
        const nxt = lines[endIdx].trim();
        if(!nxt || /^[-=_]{3,}$/.test(nxt) || /^(?:[\u27a4>]\s*)?(?:Priest|Presider|Celebrant)/i.test(nxt)) break;
        endIdx++;
      }
      const respLines = cleanResp.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const replaced = [m[1] + respLines[0], ...respLines.slice(1)];
      lines.splice(i, endIdx - i, ...replaced);
      return head + lines.join('\n');
    }
  }
  return body;
}
function extractDefaultPrayerResponse(song){
  const body = (song && song.body) ? String(song.body) : '';
  const idx = body.search(/pag-?ampo\s+sa\s+katilingban|prayers\s+of\s+the\s+faithful/i);
  if(idx >= 0){
    const tail = body.slice(idx).split(/\r?\n/);
    for(let i = 0; i < tail.length; i++){
      const ln = tail[i].trim();
      const m = /^(?:[\u2669\u211fR]\s*)?(?:Response|People|All)\s*[:\-]\s*(.+)$/i.exec(ln);
      if(m && m[1].trim()){
        const linesOut = [m[1].trim()];
        for(let j = i + 1; j < tail.length; j++){
          const nxt = tail[j].trim();
          if(!nxt || /^[-=_]{3,}$/.test(nxt) || /^(?:[\u27a4>]\s*)?(?:Priest|Presider|Celebrant)/i.test(nxt)) break;
          linesOut.push(nxt);
        }
        return linesOut.join('\n');
      }
    }
  }
  return 'Dungga ang among pag-ampo.';
}
function getPsalmSlots(song){
  let slots = Array.isArray(song && song.psalmSlots) ? song.psalmSlots.slice(0, 10) : [];
  if(slots.length === 0){
    slots = isPrayersOfFaithfulSong(song) ? [extractDefaultPrayerResponse(song), '', ''] : ['', '', ''];
  }
  if(!slots[0] && song && song.psalmLyrics) slots[0] = song.psalmLyrics;
  return slots;
}
// (2026-07-13) render split-screen Psalm / Prayers of the Faithful response panel; prev: Psalm only
function renderPsalmSplitPanelHtml(song){
  if(!hasSplitResponsePanel(song)) return '';
  const isPrayerPanel = isPrayersOfFaithfulSong(song);
  const slotPrefix = isPrayerPanel ? 'R' : 'P';
  const slotNoun = isPrayerPanel ? 'Prayer Response' : 'Psalm';
  const slots = getPsalmSlots(song);
  const activeSlot = (state.psalmActiveSlot >= 0 && state.psalmActiveSlot < slots.length) ? state.psalmActiveSlot : 0;
  const lyrics = (slots[activeSlot] || '').trim();
  const isEditing = !!state.psalmEditing;
  const slides = lyrics ? buildPptSlides({ title: song.title, body: lyrics, _fromSplitPanel: true }, state.psalmMiniLines || 2) : [];
  const realCount = Math.max(0, slides.length - (slides.length > 0 && slides[slides.length - 1].isBlankEnd ? 1 : 0));
  if(!state.psalmMiniSlideIndex || state.psalmMiniSlideIndex < 0) state.psalmMiniSlideIndex = 0;
  if(slides.length > 0 && state.psalmMiniSlideIndex >= slides.length) state.psalmMiniSlideIndex = slides.length - 1;
  const curSlide = slides[state.psalmMiniSlideIndex];
  const bucket = getViewerDeviceBucket();
  let savedPct = 18;
  try{
    const rawPct = parseFloat(localStorage.getItem('ui:psalmSplitPct:' + bucket));
    if(!isNaN(rawPct) && rawPct >= 14 && rawPct <= 78) savedPct = rawPct;
  }catch(e){}
  let miniFs = (song.psalmMiniFontSizes && song.psalmMiniFontSizes[bucket]) || 22;
  try{
    if(!(song.psalmMiniFontSizes && song.psalmMiniFontSizes[bucket])){
      const locFs = parseInt(localStorage.getItem('ui:psalmMiniFont:' + bucket), 10);
      if(!isNaN(locFs) && locFs >= 14 && locFs <= 56) miniFs = locFs;
    }
  }catch(e){}
  return `
    <!-- Split-screen Psalm lyrics PPT panel -->
    <div class="psalm-split-panel" id="psalm-split-panel" style="flex:0 0 ${savedPct}%;">
      <!-- Draggable split resize bar -->
      <div class="psalm-split-resizer" id="psalm-split-resizer" title="Drag to resize"></div>
      <div class="psalm-split-header">
        <div class="psalm-split-title">
          <!-- (2026-07-13) scrollable P1-P10 tabs (long-press to delete) + always-visible +; prev: clipped x -->
          <div class="psalm-slot-bar">
            <div class="psalm-slot-tabs" id="psalm-slot-tabs">
              ${slots.map((_, idx) => `<button type="button" class="psalm-slot-btn ${activeSlot===idx?'is-active':''}" data-psalm-slot="${idx}" title="Tap to open, hold to delete">${slotPrefix}${idx+1}</button>`).join('')}
            </div>
            ${slots.length < 10 ? `<button type="button" class="psalm-slot-add-btn" id="psalm-slot-add" title="Add ${slotNoun} slot">+</button>` : ''}
          </div>
          ${realCount > 0 ? `<span class="psalm-split-counter" id="psalm-mini-counter">${state.psalmMiniSlideIndex + 1}/${slides.length}</span>` : ''}
        </div>
        <div class="psalm-split-actions">
          <button type="button" class="psalm-mini-btn" id="psalm-btn-edit">${isEditing ? 'Done' : (lyrics ? 'Edit' : 'Paste')}</button>
        </div>
      </div>
      <div class="psalm-split-body">
        ${isEditing ? `
          <div class="psalm-editor-wrap">
            <textarea class="psalm-editor-textarea" id="psalm-lyrics-input" placeholder="Paste ${slotNoun} ${activeSlot+1} here...">${escapeHtml(slots[activeSlot] || '')}</textarea>
            <div class="psalm-editor-bar">
              <button type="button" class="psalm-mini-btn" id="psalm-btn-paste-clip">Paste</button>
              <button type="button" class="psalm-mini-btn is-primary" id="psalm-btn-save">Save</button>
            </div>
          </div>
        ` : `
          <div class="psalm-mini-stage" id="psalm-mini-stage" style="font-size:${miniFs}px;">
            ${curSlide && curSlide.lines && curSlide.lines.length > 0
              ? curSlide.lines.map(l => `<div class="psalm-mini-lyric">${escapeHtml(String(l).toUpperCase())}</div>`).join('')
              : (lyrics
                  ? `<div class="psalm-mini-empty"></div>`
                  : `<div class="psalm-mini-empty">Tap Paste to add ${slotNoun} ${activeSlot+1}</div>`)}
          </div>
        `}
      </div>
    </div>`;
}

// (2026-07-13) use active visible Psalm slot for Psalm PPT; prev: body only
function buildPptSlides(song, linesPerSlide){
  const maxLines = Math.max(1, Math.min(4, parseInt(linesPerSlide || state.pptLinesPerSlide || 2, 10) || 2));
  // (2026-07-13) handle virtual Mass cue items & full Gospel/Homily/Creed/Prayers PPT flow; prev: song body only
  if(song && !song._fromSplitPanel && song.isVirtualMassCue){
    const pre = getPptMassPreSlides(song._pptPreCuePart || getPptItemPartKey(song));
    if(pre.length > 0 && pre[pre.length - 1].isMidBlankSlide){
      pre[pre.length - 1] = { section: '', lines: [], voices: [], isEndBlankSlide: true };
    } else {
      pre.push({ section: '', lines: [], voices: [], isEndBlankSlide: true });
    }
    return pre;
  }
  if(song && !song._fromSplitPanel && isPrayersOfFaithfulSong(song)){
    return buildGospelPptSlides(song, maxLines);
  }
  let srcBody = '';
  // (2026-07-13) use raw split text for mini preview & active slot for Psalm/Prayers PPT; prev: overrode preview
  if(song && song._fromSplitPanel){
    srcBody = song.body || '';
  } else if(hasSplitResponsePanel(song)){
    const slots = getPsalmSlots(song);
    const activeSlot = (state.psalmActiveSlot >= 0 && state.psalmActiveSlot < slots.length) ? state.psalmActiveSlot : 0;
    const psalmText = (slots[activeSlot] || '').trim() || (song && song.psalmLyrics ? String(song.psalmLyrics).trim() : '');
    srcBody = psalmText || ((song && song.body) || '');
  } else {
    srcBody = (state.pptSourceOverride === 'psalm' && song && song.psalmLyrics) ? song.psalmLyrics : getLiturgicalDialogueBodyForLang(song);
  }
  // (2026-07-13) skip Intro/Instrumental sections, note melodies & organist cues in PPT; prev: included all
  const isSkippedSecName = (sec)=> /^(?:intro|introduction|instrumental|interlude|outro|ad\s*-?\s*lib|solo|music\s*only|piano\s*solo|guitar\s*solo|organ\s*solo|ending\s*instrumental)(?:\s*\d*)?$/i.test(String(sec || '').trim());
  const isNoteMelodyLine = (txt)=>{
    const t = String(txt || '').replace(/[\(\)\[\]\|\-–—,\.\/]+/g, ' ').trim();
    if(!t) return false;
    const toks = t.split(/\s+/).filter(Boolean);
    if(toks.length < 2) return false;
    return toks.every(tok => /^(?:[a-gA-G](?:#|b|bb|##)?\d?'*|do|re|mi|fa|so|sol|la|ti|si)$/i.test(tok));
  };
  const isOrganistNoteLine = (txt)=>{
    const t = String(txt || '').trim();
    if(!t) return false;
    return /^(?:music\s+db|transpose\s+to\b|tempo\s*[:=]?\s*\d|acmp\s+(?:on|off)|style\s*[:=]|voice\s*[:=]|beat\s*[:=]|capo\s*[:=]?\s*\d)/i.test(t)
      || (/\b(?:tempo|acmp|bpm|transpose)\b/i.test(t) && t.length <= 48);
  };
  const isRomanVerseHdr = (txt)=> /^(?:I|II|III|IV|V|VI|VII|VIII)(?:\.|\s*:)?$/.test(String(txt || '').trim());
  const normAuthor = String((song && song.author) || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const rawLines = srcBody.split('\n');
  const slides = [];
  let currentSection = '';
  let pptVoice = null;
  let inSkippedSection = false;
  let sawBlankInSkipped = false;
  let group = [];
  let groupVoices = [];
  const flushGroup = ()=>{
    if(group.length > 0){
      slides.push({ section: currentSection, lines: group.slice(), voices: groupVoices.slice() });
      group = [];
      groupVoices = [];
    }
  };
  for(let i = 0; i < rawLines.length; i++){
    const line = rawLines[i];
    const trimmed = String(line || '').trim();
    const cls = classifyLine(line);
    if(cls === 'section' || isSkippedSecName(trimmed.replace(/:+\s*$/, '')) || isRomanVerseHdr(trimmed)){
      flushGroup();
      const vHdr = detectVoiceBlockHeader(line);
      if(vHdr === 'men'){ inSkippedSection = false; pptVoice = 'men'; currentSection = 'Men / Boys'; }
      else if(vHdr === 'women'){ inSkippedSection = false; pptVoice = 'women'; currentSection = 'Women / Girls'; }
      else if(vHdr === 'all'){ inSkippedSection = false; pptVoice = null; currentSection = 'All'; }
      else {
        const secClean = trimmed.replace(/^[\[\(]|[\]\)]$/g, '').replace(/:+\s*$/, '').trim();
        if(isSkippedSecName(secClean)){
          inSkippedSection = true;
          sawBlankInSkipped = false;
          pptVoice = null;
        } else if(isOrganistNoteLine(secClean)){
          continue;
        } else {
          inSkippedSection = false;
          pptVoice = null;
          currentSection = isRomanVerseHdr(secClean) ? ('Verse ' + secClean.replace(/[.:]+$/, '')) : secClean;
        }
      }
    } else if(cls === 'chord' || cls === 'bracket' || cls === 'melody'){
      continue;
    } else if(cls === 'divider' || cls === 'blank'){
      flushGroup();
      if(inSkippedSection) sawBlankInSkipped = true;
    } else if(cls === 'priest'){
      inSkippedSection = false;
      flushGroup();
      const p = extractPriestData(line);
      const t = (p.text || '').trim();
      // (2026-07-13) flag Priest slides for light-green PPT styling; prev: default text color
      if(t) slides.push({ section: currentSection || p.role, lines: [t], voices: [null], isPriestSlide: true });
    } else if(cls === 'response'){
      inSkippedSection = false;
      flushGroup();
      const r = extractResponseData(line);
      const t = (r.text || '').trim();
      if(t) slides.push({ section: currentSection || r.role, lines: [t], voices: [null] });
    } else {
      // (2026-07-13) preserve mid-line M:/W:/F: tags for multi-color PPT lines; prev: line-start only
      const clean = stripArrangementCues(line.replace(/<[^>]+>/g, '')).trim();
      if(!clean) continue;
      if(isNoteMelodyLine(clean) || isOrganistNoteLine(clean)) continue;
      if(slides.length <= 1 && group.length === 0 && normAuthor && clean.toLowerCase().replace(/[^a-z0-9]/g, '') === normAuthor) continue;
      if(inSkippedSection){
        if(!sawBlankInSkipped) continue;
        inSkippedSection = false;
      }
      group.push(clean);
      groupVoices.push(pptVoice);
      if(group.length >= maxLines) flushGroup();
    }
  }
  flushGroup();
  const isAnyPsalmSong = !!(song && (isPsalmSong(song) || (Array.isArray(song.massParts) && song.massParts.some(p => /psalm|salmo/i.test(p))) || /\b(salmo|psalm)\b/i.test(song.title || '')));
  if(slides.length === 0){
    slides.push({ section: '', lines: [cleanSongTitleForDisplay(song && song.title) || 'No lyrics'], voices: [null] });
  } else if(!(song && song._fromSplitPanel) && !hasSplitResponsePanel(song) && !isAnyPsalmSong && song && song.title){
    const rawTitle = cleanSongTitleForDisplay(song.title).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const normStr = (s)=> String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
    const normTitle = normStr(rawTitle);
    const firstLines = [];
    for(const sl of slides){
      for(const ln of (sl.lines || [])){
        firstLines.push(ln);
        if(firstLines.length >= 2) break;
      }
      if(firstLines.length >= 2) break;
    }
    const alreadyHasTitle = !normTitle || firstLines.some(ln => {
      const nl = normStr(ln);
      return nl.includes(normTitle) || (nl.length >= 4 && normTitle.includes(nl));
    });
    // (2026-07-13) style existing slide 1 title with theme accent too; prev: auto-prepended only
    if(!alreadyHasTitle){
      slides.unshift({ section: 'TITLE', lines: [rawTitle], voices: [null], isTitleSlide: true });
    } else if(slides[0]){
      slides[0].isTitleSlide = true;
      if(!slides[0].section) slides[0].section = 'TITLE';
    }
  }
  // (2026-07-13) prepend liturgical Mass response slides ONLY on the first song of Kyrie/Psalm/Lamb/Communion/Recessional; prev: none
  if(song && !song._fromSplitPanel && !song.isVirtualMassCue){
    let prePart = song._pptPreCuePart || '';
    if(!prePart && typeof getPptSongList === 'function'){
      const matched = getPptSongList().find(x => x.id === song.id && (!song._viewerMassPart || x._viewerMassPart === song._viewerMassPart));
      if(matched && matched._pptPreCuePart) prePart = matched._pptPreCuePart;
    }
    if(prePart){
      const preSlides = getPptMassPreSlides(prePart);
      if(preSlides.length > 0){
        slides.unshift(...preSlides);
      }
    }
  }
  // (2026-07-13) append pure-black end slide after last lyric slide; prev: ended on lyrics
  if(!(song && song._fromSplitPanel)){
    slides.push({ section: '', lines: [], voices: [], isEndBlankSlide: true });
  }
  return slides;
}

// (2026-07-13) 3-state PPT theme cycling (Dark/Navy/Light); prev: 2-state
function getNextPptTheme(theme){
  if(theme === 'dark') return 'navy';
  if(theme === 'navy') return 'light';
  return 'dark';
}
function getPptThemeLabel(theme){
  if(theme === 'navy') return 'Navy';
  if(theme === 'light') return 'Light';
  return 'Dark';
}
function pptThemeIcon(theme){
  if(theme === 'navy'){
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>`;
  }
  if(theme === 'light'){
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
}

// (2026-07-13) add PPT wake lock, section jump, blank, preview & clean mode; prev: basic PPT
function acquirePptWakeLock(){
  try{
    if(navigator.wakeLock && typeof navigator.wakeLock.request === 'function' && !window._pptWakeLock){
      navigator.wakeLock.request('screen').then(lock => {
        window._pptWakeLock = lock;
        lock.addEventListener('release', ()=>{ window._pptWakeLock = null; });
      }).catch(()=>{});
    }
  }catch(e){}
}
function releasePptWakeLock(){
  try{
    if(window._pptWakeLock){
      window._pptWakeLock.release().catch(()=>{});
      window._pptWakeLock = null;
    }
  }catch(e){}
}
function buildPptSectionAnchors(slides){
  const anchors = [];
  let lastSec = null;
  slides.forEach((sl, idx) => {
    const label = (sl.section || '').trim();
    if(label && label !== lastSec){
      anchors.push({ label, index: idx });
      lastSec = label;
    }
  });
  return anchors;
}
function pptBlankIcon(){
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
}
// (2026-07-13) rotate device icon for force rotate button; prev: fullscreen
function pptRotateIcon(){
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M1 8l3-3 3 3"/><path d="M4 5a6 6 0 0 1 6-3"/><path d="M23 16l-3 3-3-3"/><path d="M20 19a6 6 0 0 1-6 3"/></svg>`;
}

// (2026-07-13) 3-way mobile/tablet/desktop bucket for fonts, speed & autoscroll; prev: 2-way
function getViewerDeviceBucket(){
  if(typeof window === 'undefined') return 'mobile';
  const finePointer = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  if(finePointer) return 'desktop';
  return (Math.min(window.innerWidth, window.innerHeight) >= 600 || window.innerWidth >= 768) ? 'tablet' : 'mobile';
}
// (2026-07-13) per-song per-device scroll speed & autoscroll ON/OFF helpers; prev: shared
function getSongScrollSpeed(song){
  if(!song) return 30;
  const bucket = getViewerDeviceBucket();
  const map = song.viewerScrollSpeeds && typeof song.viewerScrollSpeeds === 'object' ? song.viewerScrollSpeeds : null;
  if(map){
    if(typeof map[bucket] === 'number' && map[bucket] >= 1 && map[bucket] <= 100) return map[bucket];
    if(bucket === 'desktop' && typeof map.tablet === 'number' && map.tablet >= 1 && map.tablet <= 100) return map.tablet;
  }
  const fallback = Number(song.viewerScrollSpeed);
  return (!isNaN(fallback) && fallback >= 1 && fallback <= 100) ? fallback : 30;
}
function getSongAutoscrollEnabled(song){
  if(!song) return null;
  const bucket = getViewerDeviceBucket();
  const map = song.viewerAutoscrollByDevice && typeof song.viewerAutoscrollByDevice === 'object' ? song.viewerAutoscrollByDevice : null;
  if(map && typeof map[bucket] === 'boolean') return map[bucket];
  return null;
}
function setSongAutoscrollEnabled(song, enabled){
  if(!song) return;
  const bucket = getViewerDeviceBucket();
  if(!song.viewerAutoscrollByDevice || typeof song.viewerAutoscrollByDevice !== 'object') song.viewerAutoscrollByDevice = {};
  song.viewerAutoscrollByDevice[bucket] = !!enabled;
  const idx = state.songs.findIndex(s => s.id === song.id);
  if(idx >= 0) state.songs[idx] = song;
  try{ LocalAdapter.set('song:' + song.id, JSON.stringify(song)); }catch(e){}
  Store.saveSong(song).catch(()=>{});
}
// (2026-07-13) PPT device bucket mobile/tablet/desktop; prev: mobile/tablet only
function getPptDeviceBucket(){
  if(typeof window === 'undefined') return 'mobile';
  const finePointer = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  if(finePointer) return 'desktop';
  return Math.min(window.innerWidth, window.innerHeight) >= 600 ? 'tablet' : 'mobile';
}
// (2026-07-13) per-song per-device saved PPT lines; prev: always 2L
// (2026-07-13) isolate allseasonschoir PPT lines/zoom locally under asc_ppt_*; prev: shared song fields
function readAscPptMap(key){
  try{ return JSON.parse(localStorage.getItem(key) || '{}') || {}; }catch(e){ return {}; }
}
function writeAscPptMap(key, map){
  try{ localStorage.setItem(key, JSON.stringify(map)); }catch(e){}
}
function getSongPptLines(song){
  if(isPptOnlyUser() && song && song.id){
    const m = readAscPptMap('asc_ppt_lines');
    const v = parseInt(m[song.id + ':' + getPptDeviceBucket()] ?? m['default:' + getPptDeviceBucket()], 10);
    if(v >= 1 && v <= 4) return v;
  }
  const map = song && song.pptLinesByDevice && typeof song.pptLinesByDevice === 'object' ? song.pptLinesByDevice : null;
  const v = parseInt(map ? map[getPptDeviceBucket()] : (song && song.pptLinesPerSlide), 10);
  return (v >= 1 && v <= 4) ? v : 2;
}
function setSongPptLines(song, n){
  if(!song) return;
  if(isPptOnlyUser()){
    const m = readAscPptMap('asc_ppt_lines');
    m[song.id + ':' + getPptDeviceBucket()] = n;
    m['default:' + getPptDeviceBucket()] = n;
    writeAscPptMap('asc_ppt_lines', m);
    return;
  }
  if(!song.pptLinesByDevice || typeof song.pptLinesByDevice !== 'object') song.pptLinesByDevice = {};
  song.pptLinesByDevice[getPptDeviceBucket()] = n;
  song.pptLinesPerSlide = n;
}
// (2026-07-13) per-song per-device PPT Auto-Next speed (phone/tablet/desktop); prev: global localStorage
function getSongPptAutoSpeed(song){
  const bucket = getPptDeviceBucket();
  if(isPptOnlyUser() && song && song.id){
    const m = readAscPptMap('asc_ppt_auto_speeds');
    const av = parseFloat(m[song.id + ':' + bucket] ?? m['default:' + bucket]);
    if(!isNaN(av) && av >= 1.5 && av <= 12) return Math.round(av * 2) / 2;
  }
  const sp = song && song.pptAutoSpeeds && typeof song.pptAutoSpeeds === 'object' ? song.pptAutoSpeeds : null;
  const raw = sp ? sp[bucket] : undefined;
  const v = parseFloat(raw);
  if(!isNaN(v) && v >= 1.5 && v <= 12) return Math.round(v * 2) / 2;
  try{
    const g = parseFloat(localStorage.getItem('ui:pptAutoSecPerLine'));
    if(!isNaN(g) && g >= 1.5 && g <= 12) return Math.round(g * 2) / 2;
  }catch(e){}
  return 4;
}
function setSongPptAutoSpeed(song, sec){
  const val = Math.max(1.5, Math.min(12, Math.round((Number(sec) || 4) * 2) / 2));
  const bucket = getPptDeviceBucket();
  if(isPptOnlyUser()){
    if(song && song.id){
      const m = readAscPptMap('asc_ppt_auto_speeds');
      m[song.id + ':' + bucket] = val;
      m['default:' + bucket] = val;
      writeAscPptMap('asc_ppt_auto_speeds', m);
    }
    return val;
  }
  if(song){
    if(!song.pptAutoSpeeds || typeof song.pptAutoSpeeds !== 'object') song.pptAutoSpeeds = {};
    song.pptAutoSpeeds[bucket] = val;
  }
  try{ localStorage.setItem('ui:pptAutoSecPerLine', String(val)); }catch(e){}
  return val;
}
function getDefaultPptZoom(linesCount){
  return String(linesCount) === '2' ? 80 : 100;
}
function getPptZoomPercent(song, linesCount){
  const key = String(Math.max(1, Math.min(4, parseInt(linesCount || state.pptLinesPerSlide || 2, 10) || 2)));
  const bucketKey = getPptDeviceBucket() + '_' + key;
  if(isPptOnlyUser() && song && song.id){
    const m = readAscPptMap('asc_ppt_zooms');
    const av = parseInt(m[song.id + ':' + bucketKey] ?? m['default:' + bucketKey], 10);
    if(!isNaN(av) && av >= 40 && av <= 150) return av;
  }
  const z = song && song.pptZooms;
  const raw = z && (z[bucketKey] !== undefined ? z[bucketKey] : (z[getViewerDeviceBucket() + '_' + key] !== undefined ? z[getViewerDeviceBucket() + '_' + key] : z[key]));
  const val = parseInt(raw, 10);
  return (!isNaN(val) && val >= 40 && val <= 150) ? val : getDefaultPptZoom(key);
}

// (2026-07-13) reset finished PPT songs after 10s & mid-song after 5m; prev: 5m for all
const PPT_SLIDE_STALE_MS = 5 * 60 * 1000;
const PPT_FINISHED_STALE_MS = 10 * 1000;
function isPptSlideFresh(ts, finished = false){
  if(typeof ts !== 'number' || ts <= 0) return false;
  const now = Date.now();
  const limit = finished ? PPT_FINISHED_STALE_MS : PPT_SLIDE_STALE_MS;
  if((now - ts) > limit) return false;
  return new Date(ts).toDateString() === new Date(now).toDateString();
}
function savePptSlidePosition(song, idx, finished = false){
  if(!song) return;
  const now = Date.now();
  const safeIdx = Math.max(0, Number(idx) || 0);
  song.pptSlideIndex = safeIdx;
  song.pptSlideUpdatedAt = now;
  song.pptSlideFinished = !!finished;
  try{
    const map = JSON.parse(localStorage.getItem('ui:pptSlidePositions') || '{}') || {};
    map[song.id] = { slide: safeIdx, ts: now, finished: !!finished };
    localStorage.setItem('ui:pptSlidePositions', JSON.stringify(map));
    localStorage.setItem('ui:pptLastUsedAt', String(now));
  }catch(e){}
}
function getFreshPptSlideIndex(song){
  if(!song) return 0;
  // (2026-07-13) treat both last lyric slide & black slide as finished (10s reset); prev: black slide only
  const slds = buildPptSlides(song, getSongPptLines(song));
  const isAtEnd = (idx)=> slds.length > 2 && idx >= slds.length - 2;
  const clampFromEndBlank = (idx)=>{
    const clamped = Math.max(0, Math.min(idx, slds.length - 1));
    if(slds[clamped] && slds[clamped].isEndBlankSlide) return Math.max(0, slds.length - 2);
    return clamped;
  };
  try{
    const map = JSON.parse(localStorage.getItem('ui:pptSlidePositions') || '{}') || {};
    const entry = map[song.id];
    if(entry && typeof entry === 'object' && typeof entry.slide === 'number'){
      const finished = !!entry.finished || isAtEnd(entry.slide);
      if(isPptSlideFresh(entry.ts, finished)) return clampFromEndBlank(entry.slide);
      song.pptSlideIndex = 0;
      song.pptSlideFinished = false;
      return 0;
    }
  }catch(e){}
  if(typeof song.pptSlideIndex === 'number' && song.pptSlideIndex >= 0){
    const finished = !!song.pptSlideFinished || isAtEnd(song.pptSlideIndex);
    if(isPptSlideFresh(song.pptSlideUpdatedAt, finished)) return clampFromEndBlank(song.pptSlideIndex);
  }
  song.pptSlideIndex = 0;
  song.pptSlideFinished = false;
  return 0;
}

// (2026-07-13) multi-parish & multi-choir PPT logo presets with cloud sync; prev: single hardcoded pair
const DEFAULT_PPT_PARISH = {
  id: 'default_shrine',
  name: 'Archdiocesan Shrine of San Vicente Ferrer',
  line1: 'Archdiocesan Shrine of',
  line2: 'San Vicente Ferrer',
  subtitle: 'Bungtod, Bogo City, Cebu, Philippines, 6010',
  logoData: 'data:image/webp;base64,UklGRmRAAABXRUJQVlA4WAoAAAAQAAAAuwAAvwAAQUxQSLkIAAABsIb/v2m70e+//quMk2lq27Zt27Zt27Z5a9sMxp6p01QTThsUd631/724J/eee87e/6cvI2ICUKkSNEZFL2qMGgQOFY2KhmHwohvuefB5l1xyd0dHR8cjHbdfeukFh+294aL90FijiidEYwCAmefZ6JhrX/zXhMKm5jH/ePHG4zecfzoAkKjiAlEFgCEbHtvx6VQ2Ljn1OBc2/vmTh47bZAgAqErNBVUAM65xxltj2LWklIsZm2pWckqFXce9f8ZqfQEElfoKAmDIFtd9TJIl5WJsQSspFZL88rZtBwHQUEuiAiy2zQNjSVrKxpa2nIzkd6/s1heASt2IAlj2hp9JllTYliVlkqOuXQGASp2IAn12fdvIko1tbLmQfH+nfoBKXYgCs5/xBclsbPuSSI46a3ZApQ5EgXmvGEPmzIrMmRx/1TyASuUpMOdVk8hcWKElkZOumQtQqTQVDLphHJmMFWuZnHjJQECrSxQ46EsyGSvYEjnq8OmhUlERWHcYmY0VbZn8y4aAVpEoht5emAsr3DJ5y1CoVI4C+35Jy6z4Yhy9D6DVIhFzPEIm1mAiH5kNKhUSArYazVxYiyVz1DaQUBmK6S4mE2szkVdGxIqIWOAdlsIaLZlvzQetAlFs/D8m1mzi95sjSNsFwVGZmbWbyROh0mYB4RZaYQ2XwrsVoa0U/Z5jMtZz4jP9oW2kmP0DdrK2OzlidmjbKOb/LztZ44kfzwdtE8VCXzCx1hM/XRixLSKW/Y6ZNZ/5zYqIbaBYZAwzaz/z++WhLaeY52NmOjDzqwWhLRZk9v8y04WZn86G0FJB+gxjohMThw0M0kKi8iwT3Zj4YlBpnYib2ElHdvJWxJaJOImddGXi8YgtotiY2XxhmZsgtETA3GOt0JnFxsyB0AKiMwxnpjsz350uSu9FXMREhyZejthrik0smUeYuCm0l0L43VdW6NJio4eE0DsRDzHTqZkd0F5R7MREtyZuB+2FEOaeYMUvxb4fGkLzFPcw07GJd0KbpljLMl2buRa0WSH8me4ZKUGao9iPmc7NPADaFAn9vrPinWKj+wdphuJsZro38XzEJogMHlvMP1YmDJXQM8V1zHRw4tXQHgWZ4yczD5lNnVdCj3AjM12ceD5iDwLmmGzmI7Pxs0vonuIkJjo58XTEbglm+sqKl4qNmkmkO4qtmenmzH0RuxPwqq9eR+hGwNLJ6GgryyNMK+JqJk8lXos4DUGf0SyeKvxiRpFGis1Y6OrCjaDTesiSr5I9PA3BwDE0XxnH9Yd0UWzGQmcXbgntEnGVJW8lu72ByIyfsHir8MsZIYBiDRrdbVwNCkScy+SvxLMQgYBXmf2V+ToCBAPH0PxlHD8QUGzIQocXrg9EHM/kscRjAcXDPst8HCIzfsbiscJPplOsVIweN05dSLEZi8to3CziaCafZZ4acYvfHlC8zOwz40Tg7yw+I4k+39O8Zlgk0e/YmMVxezM57kjXXei6S3+zu9N1j7nuEdc96rqO3+wec929rrvCdZe57hLXHe26fVy3KYvjFk90XP9xNK8Z5N8sXmPAG8w+K/x7xJ1MPst8MOIkv50fsRmLz4zbBSzYSfOY8ZfFBTOMYvFY4eczIuBZZo9lPgtEnGDJY4knAorNWDxWuCkgmGUizV/GH4YACHiT2V+ZH0GAiIst+SvxMiigWI/FX8XW7SLoO4rFW4Xj+0MARNxkyVvJHoECgMoOzN7K3KGRYOiPNF8Z/z8Y0gWKJyz5KtsLCGgYsQOzrwq3QWwkGPA/Fk8Vft8P0ggRNzB5KvEeKKapWJHmqcJ1ugORj5j9VPhHEXQzYl9PZR6J2B1B/7FWvFTsu36Q7kBxDZOXEi9HRLeDzDfVzEdmvyyC0D0obmHyUeYtUPQwyEKdZh4y+3UBCT2B4kEmDyXegYgeB5lvSjH/WPlpIYSeQXEtk38yb4GiiSJDJ5h5x8qE2SQ0A4oTmL2TeRIUTZUw/efMvin27xmDNAeKbb2TuAsUzVY8yeyZzOdV0fQQ5plQzC9WfpwfoXlQHMrkl8RDoehNlTeYvZL5pip6NWDBH4v5xMqE+RB6B4o9mXySuDsUvR1xP5NHEu+HotdF+/2d2R+Zf+sTpPcQsMykbN6wMmVJBLRixB5MzrDEXaFozYiL2emLTl6EiBYVxVNMnkh8BlFaBRL6fMjsh8SR/YKgdQNm/69lL2R+PDcCWlmxRGLxQeGYxaBo7YAtx7N4oHDcalC0uuLsxFJ/mVNWQkTrT4ctJ7PUXeHkzRDRjoqVxzLXW+bYVRDRnhErjGWqs8SxKyGiXSOW+ZipvhLHLoOI9o2YeyRTXXVyxLJQtLOi3/PMVkeW+fIAKNo7IFxK5vop5BUKRbuLYN+fmeomcer+EEH7S8RK/2KyOrHEf6+MKKjEiMEPkrk+Mvn4YERUpQKHTGKyerDEyZcIFNUpiqXfIXMdZPLdZSGCSo3AGVOZrepK5uSzBBFVGwTLvEQmqzJL5GuLQQIqWIF9R5PZqsoy+cUBgohqDgGDL/qBzNWUySlXDIQEVLYC8z/YSctWNZaNv965KKCoclFgmcdJZqsSSyQfXwZQQcUHBVbuSGQuVVEy+UvHqoAG1GAIwJL3TCJLtvaznMlJty4JhICaDAGY98TPSabSVpYzyU+Pnw8IATUaFJh5mwcmkSVnaw/LieQPHTv2AVRQs0EBzH/sX0kyp2KtZZYyyZ/fOWoOABpQw6IKDN7o0KcnkmRO2VrDSsokOenZIxcCoCqo6xABYM5dbvpbJ0laSrmYNc1KTslIsvO7O3aZG4BEQa2LxgBAFt73yuET2bikhnmaqWHObJj+cO2BCy8GIMQAD4pGdJ1l9QOuee7P//uVzbY/P3vt/qst1RcAVAP8KCFGQcMBC66//1mX3P9ox5sfDRs2bPiwVx/tuP+yM/feZfuV0DjGEOBP0RgVvaoxhiDwrASNMUbVEKRrUI0xRtWA3xQBAFZQOCCENwAAEJEAnQEqvADAAD5BGIlDoqGhGu1m3CgEBLYAZxsArO8yf1f5c+zHYf8H/ef0X+XvLg2J5mvOX/A/wn5RfOr/hf5n2XfrD/h+4L+of+m/v3rYesv9vf9z7Av6f/i/2L93f/W/sl7t/7h/q/YD/nH+D/+vtc/8v2Nf8F/0vYI/bH1dv+T+2XwS/1j/efuB8Bv9D/w3/g/cj////T6AP/n6gH/a9QDsN/6L+KPuB71/uf5Eeb/4z88/ev7z+zn95/9H+r+r/6C/0PDF0T/1/RH+Q/bn8L/b/2z/vf7s/Jf/A8Gfjn/R+oF+Kfy/+/flZ/cf3n+kj4P/md1ZrH+H/4/+h9gv1r+ff5H+7/5b/f/5X93vad/r/RH9F/vH+z+5b7AP5T/Rv8j/a/3O/xP//+lv8V/w/7h5N/17/Rf87/T/kl9gH8j/qH+u/wv+P/73+b///2qfxn/I/wX+Y/9H/B9pX5X/dP+L/jv81+0H2Cfx/+df6P+5/5b/wf47///+n7kvv/+gn7Kf9X3P/1o/4P53PQOAhM+0u1m59T/EdoP+xC55P+mOtpKncPPHtMBOHgsSlRWzlQYPdJZMkMcQA9rYfAs42up+m3hZchMg3lVWLNWaY3rxn39eQBiXPHIv7kMWdfwGJA57JxDOjrelZqArXTWtfegDef/HVaDD3dc3zD0vwqmXG0Q5223fU4LE9ccwuoJBks+J0fL0PK5Cgh8ISzAwmoO0DuBZUkVJeIykopbBLEbxeknTIVdsQP2XUf18Tnobm6csh3EsPfo6xbZNfvhNBCdwxJr9/R+dlOgZiB/EP+cPRlBiSlwGJ/ymuuL84F8rVoIoN40hcdweh7EAOQ5fLU3OdWHpMbdlfjmXV7W1/e9pqXFxMZjWOyBaRa/PpUlj+r1FRsxHk2UQlvE+aJNYzNTGmjEEg4eTB9n8gE9U1dHe1JaPq9OFxMYSYsrDQyGO2+d2Go2zgFOg4qtTH3Qs167W3ZrVv9xCY4u3vM+DQI1/xpZn9NmASaW9080m4F4WamzT4tx/dLXmzB0OQjeAqhtAN8697JMhZV39uVMBFqNS2nSKWgxCcHrFQpszRiLI1maF6WknUhxGFcIo87DX4eZYBRjlnFNtEyRaQjm78XpL1KKvvHw3t9z69goGLJzRxR6hwsAmWeM7+H79EUhmUtP+l1QICWeehT6wUUIHSY3JtOpdQBQqGBtPSEutHCg8jOdL+j2zyz0AaBDh3nn/hTiVF0N0baRHxyWhCNrJ8XB6QDirkyGAe2+qAT6mY2CySOva5Qj7+YCJYSbU42KDWpbYvBkckltiEnF6jJrVvG/nHWNzEtBWClE+sglPiZ6ZR0OsjEydm0KzQyK+n+D8iqFkc/4BWChJqDbO/E71eQkoEkGcuOvrXl4Y9M9Zls7PMreVDqIDrYRXYqfancPMC9LVnk8vGAlOvEjKOf/Y3C0vtr2M/n+QkkuHD/o9Lw1iqsc/qZhTjiIvEKldYEdj5y3BuVesv080FnW9cAHqAtOanGBCibh7GSJBuobpjmBxILTCEJfCuUNEwaQLUUAA/v9gGBP6EslYDACKXa8FqomoC+8KaVCnG/5wh1YklK+C7sCTp+aMMbJpMqtY62lYcSH2OnavAjfELXV27iPeJyoJAFnAuI6Ur9K1t2oar9b8+uQ1+OHim10ARMVgAJnl/gJ5fpxKoLAEUDRFI2NglurDO2hzut/MfNOJ4INWr8lzuxmrxsOIJPT3OR7I6Z3tZ1zPAymMAeJT3ZPQG3jTwZr3JLafgR5lKGgoUDjV373FZNapRtyNFP9BHv87XAbYfUL11zjDiEM1p+zv41MkDUlzuPsjmQH/qFkmSv41GXCSEuNpWOaFhF1+9480YpEarps576PEFr7b+kvtOj6ABh7vPXFXSEW97kRAnMJuv2UxQ4B3s6NOUjSRwUpORfnM7Zx14fIUDn9bhGdDUVwxu9ZoktYxz/CDGdGqQd42O3IaSlqm7aKzpxomLpkDYmpQUuYGAXruWwuNnpY/8O+Uvbs7vWnGRHMsbr2CtLJgcRnjWAFsRIpDaDiAj9PsGdWeGVxVXYizli5MaOOaQf/ERuTsJmSXV/LrOZHb6l3kuN1F+2nOLX/kb283cpbHq5gfVQ/5N6FzaL5rXgVHmRWvjnwRiIASYIJWs5PycuMRkYSqCfuXh89eKwQqwDSC9FkUFdi/d98ct1punj+yxcb2KYLExOIAnNZLuzYnfSXh33YYfxSgWlVtTTRKhuTksBVxALOg+xFpnoKS4nSmFMkRSN841Lwlktf1Gze5/iVqgJh87NQZiP3+4fp2xL2RLC0fL0MajcHFeaueG94yt6YQjTfHP5GluhWj6MPqg4OYZ88+dN87tyMDiqT8ila6GboiN5bnscoRygdLVZtbsh1PgxPnUcUMNdijSMSJPz4Q2Uo9gyTqQyQAX3Il1UL+IDJ1mkGoJTk8khreKtuFMR2LA9XnpzGUbFzVifVYtbT18EnNRLwzZ83kMsRLc6TALwRvj8jJkq2+46gu5fyIAEg5N4hF5HTKeWRGE4cEhXOd5PYfaUtkyWrA4SPHDH116SSOXzLSqb1FNFmPC+HFY+N6tF7mZV4LCe0peM0kyusXLCoMr4Q8kUBGPYE7A5vEdjWosEoOyVPtYJ/NoQiTaItlZNKIbefLArxDV0aV9/qt/s/59bhlF/DhDXRBYadmBQ2w09bng1hmXTupu+oaReuWRCgFzzZI1s7VJ4DIDjgHn8AALd6UqL/kOPrRwcU2NBWQd4hKKGcIYH4ITWYuDcfSGZwnVRR/VofQugRojLxyh5QxCgTmjp3LU70kNMy2W+5jHOeMokztICI95RtX3TJIofsFUK9sifQm0lr3g2/LP4GL67dTrad+n5DjmchOQtDmyqntzrJ3ffbjNY1oWeZYd/ZDzBGb5yOVF1wv/99tnX9IqDspgtiPWZTtNuT5poO9REJlQzORsTBaF0DiFaniJQNSjsq1y7vBENSCOBScILePcFAVHf57zg/tZLCeQ0v7k4A/6Oy4ZlJQlYSsn5q/YBRUm6HkKJJIe5lZYpgCi1fxF7taLrEvfHqhhw3Pd+5knPfkiftPdJipYqfR5DwUNzwgnHyVhmhY6uhmkXObq7cPPBxiMhFyVEqyrxKPNJJjhCqRu0lgRNX4ra5m6QB83SccBGCcRJcUOLwvRvl5yRps9A8faZL/i8yQwVm04rADI/fQ5ndkp9BGF4m/iTyi75uoWpuEi+4pC6pBHB84mOF+FougU/olVZoif4vMN7AB1Qt2xot35oVnY7u3gxl/4fP2F0INnNcwsVqhhjdSv86dbtCF+rTZ3y571jkVp7uV4TRgwgZIYQBELpfKBvzLmlMIG67yNu6wW2lWXzWtoeHnFQOGsZ51IVvd7sT7Uecm/zHn8yOhUAC0laIrpnrZhe6JRtBGbY0+lAg4V8wjJLgtQGLvSawyP0lkcvZ5JCsEZF5LFUR1uZMMIBwAqARjqGeWy8mEK4RP4xPffkixrsfSvwiCM/kkpqlZJBeSOCiRFg6ALPDngp/5/VM5Dz027S/j6IM+WXwzqVZwjGdAfIHkGvROTHrcwVxbo4QRcts4WZTHWfGcB6uJbNux5PrzmSmlvM8DbmcXw0gwaGgiJPzRQy+uJCqrAnbl+9MG8Y6VwRhJA0OkMGPBYMQYO0j4mLXJosvS5YTGY1jWoRHuCfbVTBowHXRnxclFO5yQRMyOOBXMSRKPPxjTCCi1KYRxv3lGqwSTpuP/BJWh2BfmQP72MlDzDB9kDLN+Tzi8QZfCgAe3XK1EXqvZg0D+DgcPLyiVnJIOABOIRJFkONpZwvnTbOH+TOA8ZsL3+inz5OqF4IzISStWJ1zBtXAlpBXwUOhsA7ukMLORpzhmjxNnoNKMIUGlEnqUzDISqsTWwwoPGuJ3dLMPx+o4CNdGm2o/ms7xEIRf8ZpSsi24Mqe+sINlKWMwVFf5+SGQ+orA2ORIH8Hy2GSrChkUgzhkn7Ruzg8wfdiWnz5vmq2UQdc6pQd5lo7HKtdxqxOsgKmUOrKIUAospBBMMOdsO54y/iNTmFroi3QMl7pZpN6TqGMgtvHmoAPdlob+IXs2gBmEc6mK9UF9SHE7LU7AM6XnQLd2Y4oi/M5PwGFE83U9yCLUd6/oHERxGx4k1/22VZYTH/Bo26xIXjorlVqgq3bBz5a3PiqFNQ5Ehtel6UktdWLmPHROFXUtc3KrECG8ylvi+lzDOTV7tE4lVzOfjlqofTW9+ecY0WMp66u4SfNCaQfrIaHXT1KPZWOOrSlwbkbVaYRhHvlqrY+k2zedOoeg7tJ4EPziD+lBNlbIUPZ7qOG+HrtJoHshR0cd7qhfDQif47itOo7QMaeKaPuFScZAINC+I6ZF2OCBs+voi0A/VX0xBfVAv5SuSbc+XlmxQ1yFxtyoks22ikO/tYVFpFt+X8aZcgW7x6MvZrB3dfm9ECRw5M6aOp5gSPmicCpgOFD7K64qbKxKUq6VfOBs8fZLsWxWKllsmCZV6n0o5QBF0Xljgt7VgSd/AhAYoCmqBXre2fzig5Uj8yb1jJjSxC3LcDKMbSNX7XP6grAX2Wo4uzRQNIbjhk4dZY34n5OOwQwZhFbyOcYECwZfh1Ufz7PN7/ZUPReu0ArTbSYLI38N44CkH/ZCoORGWfb9iidnIraC72PmSA3f3ii6VousuAOQfb5BjidefJ4/54q5Pa+AQv83RjVLb4OJ964oWJo6luc/amXJos8g8BrE0vLTxUSTnjwTTmBcDsoZvUzE8K9E532mi+qmjv95uWlN/jbw5ipor85fNt4OWD+B7p+D2Hh2YlK0v0jA75ahyi8bsO2LNGJna9ahe/NCRzLhylGd1LPOPAzSBaipj52R4EcphRmAyZ0lnAbpJS7Fi8hbhY+l/QmAaT2WCdmT1FC0ZVfQCUk5ZvQC/Sje4Xy0Z5OkIDJ0hbbVYcSypD+xdRqMAPvDQmYRwfjgVeZNZxePBMWj3y6fso0qVUQUKm+Ul2HeP53ucmqbCeb3QrdlquM9/UVZZP97qOlozVjWIBIH6uSVCG5f8wdV+Av8hc5bAjaNqWKJYG4GCoxnKLZXf380k1szDu1c1BVaIJX+Uqf5y2jpd9YB6nRU6pVJuUgEuhsQk3NtJapKwrr1vh/5N7a4G6l151veFEnDaBMq/pg8ZxNB3KYbG7IWRQp4/GeT5Av4baWU8ikVkDfIyf9Wx4tIUlCd1JBi1UhAiRa3PIuHi+vgX+5rN9zC0ng83UfzZvagK5YnjPmhrh+buqV07XKGOMMfxKmKOI7yPgY9H9KwAqrmBN6w9Onkfao8qhpLxyGCtoy9UkkXN5gAFR44VN/1GcgJpJbHqjI50+fxjDfYrZcGDF6N75VZ/xi8cmuMDbF7GqZOG9I0l3SRGFyOP16WbMZ0BLhk880KJZf/jDjEV9kIVTfbEQ/WdTwoKd9Zj2wuKdw+wTRi55w1WuX8aURHaIxP3TacUV11J0LsBHbZHNGKDK2EidZEtXTMzLLWL543yEv7Sbf4Y0ehgYT2ZuiiA6itpflaaazk3jGGN9kFr1IzSLWM4j2Lk5SnRtSiWvFQ4n3j1q+9GuTM4hYsNdhC8mGT7balV3bIdk/5LnOCWW3Mo2Ae4VdFxglM0apZhXHkth46pN1vAf+qPn43j800rYK2Llc36yG/FUmXENm4DMTb89x1yR48hgtXt5NSNrS1gO5LRK+I56JEHGvlWnuBTEwKyuWeFts5z3aatgIXglJCJdIdyiyoygV8SK0M4z3NG3vEGiP9I59jppFWNouZySPdJvrALETLAYJPwW6F699EF5xzSemSKaDZek18GKOpxMSFuzh/Gs+OfFu1cOlDjmPLi6YEuke0RGryavT0VeT8Jl3VsSRSTSXCi5xoiHq57xBojHmbJUmRWsgfJ5aKPavI7b0ZnMvXJbtaKd8ZfiDxBuRbqERaz5z5XoVsx4spoWYc7hlqGfRqRHqqV8t0ONxhNKdmf8kyducHsKfBzKw2kyMcAtGbqyAduiJeP1mcx2aAHUC2UbYpBXIQmLlGr83iN6SgvY9EiU7bjRkhiQEMWjDwtfeY6WDzaaow+BZC/mbHDT7AD4uetYf7kNu6BNtOefsFM49sOW/j9HSvHcXyonlAYG0JoVS96dwPulPyovqulz4mFYn0iUVF7YEu/JXf5zbyh2oLS5dPYCqDRA+sxq6nXPG6ZKAEYna4V05rO4K/OLMN2CYXkAUWLf2FRuoucOzf3cdnbn4DCm1Xjk4PMGHhD8uegzRVGaMnhGbyMQROz6mxnZgpWG/lSvoAixUA2bxlPiF9V3EC4LWUWEP1z35HHlNFRWoKZqWYACKs2drmVDJ+Eh+2qnoyfVIrGtUp/s9ma87uWguvizAHs7QNiglgIeWOFFJgD9lrvhT01ZfyahbMUB/R9hIEfwhxqjGJQVOhYGxO1X9klzzj6gW2dXUq8IX23SIsf7FEkcUxl3jpgBozEe4WCOhdJkfNHt10C8Zi4RcaVEHQPkfXpGK6v/AX+MnifeFU+tHttHzblYkot/w9pDE3WO8kkPBPAJQ8wSKuhcHEpbEq7H5otp8YkTuK8DI9YXawCHuSW7DPNL0dQHRDfKzQHfUVqfPiuZ86SXvcRJt64Y8jLc0u9t2MZ2R+CycjjI1+xx7XOk09YxdC0Qs3ZXptDKfWt5kn6HIjlJf6N5MwNrUL6UDvaGFls6EZz3gFF07M72IlwhAb3TMELTYrf0hvxFcYqX4GwyZHTE4ZT0KfzvEQceV6uTv0djemHAjenvywA0BG9AHD07mftFKmXqi9S5EC7XApFQfsd6FXIgNP6PYKv+dpA4KCW0KcYBEkgJC3j2XybCAxBZyTBgQr+im3f+ztykbOpAdPHLMGwLQ/GFxBT4l6uzFmceGhaFs95Zf+pilRWqKJ/Y84wc+8cz50/uwHo6yMp0a4KY0In2cXyd1rmoKaLRfFerj/NeETHVUtMO2PSePr4eWna12aUrzzLcUIWsX5MHYbW7fmcRwt7h6mlcbB6kypaTIspdp3gPTTqUzQt3lIYvfVNHqnhbbicBKbLbIiNsm9fl17rPHh7CnUm4UxqKHHpCPM+rk//ZMp70T/e25J9PziL0cyJnLEWesZxX4YI9/oOFBl6JDIDo1BdRWIvH6OyVPS54pTGalZGIM8/Gf6tpRGQzoascGgpbLUMUTSD7v5Wz1V8GnVeWsdKwPTc4lGeKVhq9vRpZuG2nEqoaOjuvmwyMjncXwyuDqnwZLv8uZ1eGAVXRrvEk9OTgVzPmnwdc/02ZgCldjlHTzHTq4qyem/4AEZpKvpw1urtuD/zcSZq0X2DbOwVx3jLNqC/5UG2w/u7/8jhLwU0AhnzjAWNZfDKFZhpY7wBSbAYDCLcbXvZQEcEyy/Y2kv+SxX1TkT1YAx8DWUzHaAenirVOCGT3PMC7z8rMvOGuLv0h1FYPKtqBqlF3IGCGV5qiqnK4M1HG8K2+j5uGr+AVDxZwQBGNiQAewEl3wZSk6/a8wpN6y2HUmxH0+obSzStzMWZNPmlhlEt63USU0fYU5gXNpdberyWTcrP+NbRcPlCx4Y0brQIfIMO1ji3sU/GLyhfU+agJlnvETHiB/TFNiJpj1iNXwypP/fG8fjxmwe0Tu2EpIWKJjoec8QO07vSZvnIV5RFX771HgnOiOr/UPjKmwQ421u4HglAMf9ewFAUoLs6ZqI0qPcilJuhXrWfE4yijwiDwAVzTA/8yRT/W5DQI6PWwkj2wrkrf1469l81LI+829sFVVAtvD2gNsY3dnCk9CI7BSTLDokdrv4U2wpOzDBQQxEzSH/361LO9PjzciVE9KrOAL/0DpM8k98mlldzykJm4yvH7DjbDgtltp3pKOqJzeYzwdk3wkXYdfbWCGb1hggAsclgu44FFUcf8XCBwLyithSdaypdeDhZiC1/RcvKUB6xZAHQjFt8Ddj6MrDN8I8UBsziOptu7iHlo3c7yy0TANqf9G0S1CCtzt/Ggtf9lz5seg8tFXQ061efrKzHCnx7Ub87qR9Id6nm+6rwy6OfoBPjNM2AiciZCi81zgYo/m1MOrPVFWj+SAjNzKXeXriPONA3/wSRpiEUQAc/2vvVsL554O/aNzYmkDN70QElKBFU/YLGc44mEr5e0Py+MrV9F6hGHaOCC+YbOXHPaUf/q/ipgTFpx7ohSmUYZlS0k9K9d0p81GT0VfAMLq+Dg7o269iXR5xN8wLUeQi5QkiSpV3xSqeePYu0z+qSjbhzZU4761W1xxrfWrHmvvy2Pz06TXvvdYe7RICordejKG1xvUsqBOvdb6DMzd7rXqC5QLHWRkl8ssNdh0w4AEpXFCBZyuE0vzfoSJJ2ULAQTKf8lkRtgBgjhYvazXyWVwIJP3oAJbVjc8SRCmCpO4BSYVL+9keLt3etYahYg+ZwSDVA0Rm5lfZBGCUbuQDvv71xLAwySz6lNOp0ToamVIYu3q0kH3B8smxWked3tjViVY52uRZEd+MHywjoq/0rrmS+PlrkDWGmweGDTyqS0HO/olBx4KkNNhpNuY2xwUC1wEiiyrHzkIagMId7xvBv6TEFv+ygqO+ZoUbFKSddVvWoF0nxsEptHrvXCNei6PcpvMvGUK7fkNOzgx5/tR59JTFQgXK0BzrQug6oNA5fD5jqnwjjdD9IrpdF51B+P2/61BRJzTPVnE1YEEkCS0a543JhkrBlbpg9ooAHYu2FNLhCJykUsskAc01w/ersimLbUKhpmFfRXyf3zv3npNdZMpErz8SmRi7UcGmwTwreNP1kfndA9W+JUtOk9CFCKYVK7f/IxYdMrGNQfyga5eVjIBu9V7w9/f680w9BRk7Cv1iTP7KEa8HjILXqKKeeWb20CvNMttplxUae7X5beg+ooWQfEqK/AT9ySDov1UJ3qmRQixlCEvGs7QbNjXvYcnMud+tJt6+ZC8nGbcKwtz/6Q606TjiLedvEg1468cuI0NR5u5+6HLjVgW0b/+RZNf8MiRyi9F/gnWcaJyzc+QRpcqDqm/kSy29tHsbngh0PzWyKRY4wRAtvMZqj/EDC2LAoiJ6Sg5eVpMkwNEidmae8Tre6kcST1+XJsqVR33Zc/ozlGfjVm5cK8156ZzQRgKoWiJuD0oYbUXQuKAT5EhUIuaKJdnaBJJLEiu8jJDsWQ3U6IncuaRpzUGYdVB8LksKk5/ZkQD1xwe0Z3CDeDpAEkWUIGrmdLB7CExamlmgQPRKHjLRUu8ayb8WSaWBKNEFFNFw2EvG7JVRY+fzWSX2iEXvSYjpRgAKi/BQ0kzybS5FM8VmvrOxzIWDuJcphp6MV4gZquxH3s+/Cu2O/FVF1VotCksfgb2k8RGVJL2maj3JQsHCCVl+vUdcP985grvQk68I+qY1sf3KkfYBV62/uyKVl/9sQX5Kk4FdV/tLUzZSb5nrGd2h6VytaM4NWsFvMTnDOgPAndq4SFPZkxUgxkalMG7O/X+7OomnIbySCGe35Is2CMOLZvrXJHw+jsfb5JHf7U8nQBi4ywo5fVbrDQ4CMJGy8wIfQMXsCuWIyLNdPtU7gCxL3zsRxWz/52V4z3pZtv3TVb+U8QaeJ+jk3Gnvl04tkh6iGIV2X4o/gm1MWdveHhsFM1ahasnKjpONxMOcScu8ybuPnevEslAJPlbfi0ThuHQpSaMseF/IZPomFwA3zMhU/tN3hrI9FxPLDE6xwTQ5titex2ES/kw5bo3+hYy476qiD0JZ0Y/ICPmSYwIKiDcpO8rHmU5ddoe4j8Fmf9cJ+zTYE2C8u8voP0TZNF0lndInpfT9sLbqntCDfRCcsS7W7+eeDBYiUF6UaQsb9ZsbvE8STQQeRe0HyRF7ptd17zqjurPR7PmMrE8q47cMcT+2LV4Udg6+5Nz3jVj5dWmg3mL8bBzsokNI0tQrAlbja1hGuVCyP38QM8+pPJ7qOVwVShugxX26BhJq+ESawqdxXmVyxsdUb+D57u0C5U6pTZ/wwvtegsmyynF9gFiV7kN6EHBR5Yq1WL5pnN2AKDqRjQVHkQ+iNcJG4OoUnFr/xd+2YWVtn33C2ERf3fP0TiSF9lm8UXNAajqgFML7vUPVXYGxUMbakMEopO7ZDJ4Grc6M5FXBiPuEOSYesegTLAkmQuNvwTnb2Cgc73wdkpXSsjH+pqHYP/l/lTrOErqI2N32GfR7xgO/92fjuyY3dUiRCGLZwGp9aS8ZwzOC4aT+aXbNJSlJZw1/YyVkZFXnz+hvtoEC1IDs0oJTEkPk0v9vrhwYTLo4kJeG8OGtldf+8sNTFz1zgqyI1btVCly3zANMNfWqnaFgf1GwOHtKFrsG6XVOFvm1D7i0si0h+g0uJ+kf6hv2v/ux2EyAt0OJAdCQ8WxQ/p4LUePqhm0qSWsAajb1Kh4M5HDKKowZwwobml+Jpi9mxZiUuxMfkrWD1k54OpjeMBwN1WZs4KMNIYr5IUgii20oIqEuZHgtWp8aHNXGX5JyTFwxp6dTY/z/4wU+pAeYtFz+Y8haNV8y1z+j8xs6b6z0no8OZrd4KgkMLDW+mLBICYfR1lnX3prJHhMoBS6jjBTymWdtaX9EP/f//ghBy8dxi1NJXEi4IQMmfaw9pJ3jzasn7iR0wQCyji2w2FjYR40Pvxqd+oIZnuHRn9+rkGPKhE7ILHLp1ife3FiIlorKJmdxJPCATHoTa+tGX+Q+PV6A/iB9G6cV2hcFEA6oIcGjMo2gpbdhtklGTX7LCpQmv3JN41Q287R3QkUuQtW1+D7oUxzvT/LGVXlE+GaPluwFz/YrxwcToiOafHR5K823Hp8gF39JXbmQfjv4v2cPP0ZGRdLE2p6Z9ImcJ6AlngxI/m2wCRmCFONbqmAiVWq3LeaYcWEqR1fuBHYxBFPUTh2NpkDp04mFkGJ3Es4rsuylizjq8qkr4CmGezfufkOd1kRDPd+pCshGwnTN2fHObTSfDCsmSaJNVrOkRBLK3X73PYGx/fX/UWupx9sWKQsl8Of1m5KGSxysNUaFEkqDlC6hQFz86uONgmXYdo5eI8Vi0vyn9bbnRzIVksvLWdgF/KgJs/5Guk0Ltmt3FGa77YuUcxeqXERLTPVfn6A15L5AEaQJ5eM3lZGAVFFMWLglF5UGfbBc7cDTFK/qIGE7d1r5nlIkrbb2RZiUFgwgA12HjD4mortEzDMImDltQZ3Mbif4TOy9hIkSL1TJweNUhiyUyqv5wc8cGSYmwa2s27AgxNr9VaURENrmjIifeA1m0FKI8IXTjEfv9TZtlYJqUva5We0k5HJRHve0WntddXjTKIVcAd9rvXG7JXBcdDhcUb/BwqVfAkHbNgYW/btqvD0hbH+CWvTz6a955tw8k/Ed+eakdxGIc4b0+abJ20GVjweKsdTEUDp070vtPKBY3VYbHdqNzLltZlW8C30YIXexu4pAtnadBf6BhpfVkQk1yiKIg5dvVrfQyfpK/puuvOd3/ZrnEwjYKpbvcLqf8CltNOhihQutAloNE+Y3I3QC8prmYkC/BggambfBtJ0Eik2UpV5MDBmJMiFc7ddn72SlJ307fBfDmqX/VF3UEiHT24K5BddH98k/zmrITUP2bndH5DarAY0e/gaqV4QcXe68UIfmOPuc/AUpPnHrb0NQutLqW/nKNZwxddc4r3REIosHMBBIdoZvIwAkQDSy/O5nk9CYDAGpE1MHCQZycvhE9viWb/8iKKtJ/K+57ZOMNJEotdaLcfmKsCM7LcC8HD10nokkHdlXSvPEeEh1vmoUToACuf+YtMcNjAoAUAlMNzO0tY7gTCJdlQIdHFpbxogbQEj8KPnQ51svCqsgAbjE3pk5Ce1RgDrTl7DJA2SrH0B80iLYUDxIbZ9FfnNdvSMs5k13YFpxnXjwzxw+BViuCDpr8yw+3Bi23iQRZDNyxBlmVTXkKi8EvShszp4qthFYczktLfBGm67nuxHWImc6JsGUoVmnzqnYktuSxji2/vwvAfuJfq46Czo5KTvQP4p8oE4/sEOsVbbBPWstytgYWAOHTQPIuUYLgQ2WSel5kaaOMQfn7DQzhcbAnv4odWKMNCu4cQ95UGC47IXDcCLbbmfDJNGdDrUyKwIu7s5iLvpgCIiISnJLdEJyQiYac0i4HJELCgOA1TyB4dZd7RvTq8ylptWLPZRv7zo9n0Mg3bPLwEzrWiCy13M8QVs8D1YWphgYS05GxaJd1IX7PS/Zzrl3qJp+WSm9QfyhvG+TrqpG9NjoZyZaQN/gaKrcb4zdMe75H9rwpxFYs0NURBIX/RcnXLmPDu9XrgU71Ajjr8qj8/V5RkQFGueRhW9bBkUJFLGdPkrakhcZdHUWvTYInLKm7RlYrZTinUw3OuQn5/XrE2jQIAGMO0rSRvfhvdV1M2zuua/6YE/IwzHpHkxzVS8gsWnmZD9nGhlnWBjGtWywPvwB+kxleFNFBnP2Cu8uu67EDc35yGQIhKYRVKQXIMmdI6Q2WuMkcZstva1c4S8iGcx/DTnNxZfYLC97lr37bIHZxOg/sMPLF0/H8Cq5ZM6Nz35bsrdzHSYUwFqfzlsIHEvcmVZEuetUupGBMRrO15x49bbKpKypL6G9qNbDSbfVo9OvjqioeWbIdyo+FPjrV1NMg6Y+f+YCV5DpgRHn0mhqiI1uMf4EBY0l4ejXRLS/SLt8VDFK1sv5lPGaXtxZy3pbgrvuVLamXS0HpKkRz4ify4PuNoETo7d18jhLkE6pc6N09kHFpoQUdmiFrdXSRv819z1liHYXX/2z2ef1Kslvh2uP/AGa/pk1MbQ3hzcMtxUa+coFqjMcXrm5fmmPuZ00FccZAmQjh2K6mfD8FxUdL9oH9x1eaNtcwHPyg31nefy91C9LakSPGfITfgptlquG6/A260dUmA5KHIBQowrIJqeTVBlSmWHOqAyYmG64W9SZdABaCJjNTGtdEM2LpvlhANENA8mHIXbG/m8ML2mmlN8Mt+psQ1+//sGhLXnvH2kRL1ijUij/1Bt4pO8KineUqFDfgsoXfNSPHUQGbjPKCvR/YPM0IRRmvNqMWJLZkHbPRjdlfb9JpJcDmSn/ujs2YTaW85gs0wl7XEvL+O1gZklTUh/GrQGkahbrVp/1oPoU7wHP15T+dfyyTnlRPHUBKRjSaPKxC26GC6tBhUtnJW+IHHmboFmjVEe0T5TKGknZuAGBCfVrbn/yAcA93K5/OOSbas3YV8I686sZdbzoYxdS++8+J3/SfGE6wbVRVAgqfJam3OtlH52f20ATIuXa5MEMER4HfvEhptVUiPQ/HsuYQiEvxLA857aVa67EFJH8D2LqFIVWRfM2Sa7p4SiM/BKSMU0mt/wgfztdrqFjEMRIrGwR8RKiysf0eJ4/oXUlq02ngBgRJCA7kkTdVLdEULgyObUAvoO9ewyOOxmdFCBurtOjy7oGhgue4Dm17oVV9v6vtuUla3C2BZ42smsyDSrVyasw6AOgyqaIfH1cO9zywIkWZe2Gx+evjSQ+HuhPC7hXCh5Vol0r8oy26sEXYfQF0saEj/1HLYhf308vuXcfEytJHGKcjdgiv6Gm2x7/FPCZXMSPNdR/J37UNSfbyzTx7f2KbGh38zYboNhtFaVlLUmie2qvfBpSQS7atLiTJGEep3CqdCYUdmgLzc5ClCa46rMfpELsAsuga3TmV8l577xahhW/wHMyYQ9ypOJITaMLyfYvOYB7pxjwLsmqeXho/5VAE8u3Zq++MbY7YCk4tH7r2UmvorjHV9oRWgwqzXhwx5JaJkFcUd6Fk2l0HocrzQFIr1KTJflbhtujJZDUcaWHMrmuytxUFOZGF9HV6HkD/uVoYq7/FRegPsjAnooGlOR8GJ23nKgPuNKfeHUVGnVSy0y6vRj9MOjAnC/DtqoDFklNPBmXxXgzZxASn4MdLvDJhFQNvz3BLkE3sVblu2iG38rwvMSXjMEntvtcVjWjlk3DGROqHHvyqapa5zRe40fkrkjzaRFdnRqfsDvmaij8u+UxymtXs1n69pDS4Nzas+L40AanTiiBPjRyenzJ4GZau9RvvYbxkqC2dLpNuXTo8eidRhlhBxjw1DzlCTtl6l3mEjLf3xwPQpMLg7UzyIVIskwqB5l5GQz4EZ9kt1GZ7Q2xU6y55ocEkx249oubSXvUm4nxeO0a4QxC7QD84RNIFbd+5lEWkz12/fJWAI+ZLbdDcUEGxeJruLuaYqQqS/6yzu1YUYK5kkcRCYrMRw1N8gBzf16EbSxgMOpgOUE727iEJzpx06FOFX1E2WYLBn+oOJhXqWyB0dT7sOoy6jSpcEAr1O8Hy0YrzFqPBQtk/RxGDBHfL86Qu7RRnKOs8am0bz9PM+Qy6Yoy0IvzPpghnB3M+YJrNRN9/bQSQL6MfjDxyzMaA+U5aAQ1qSRs+I8SCWzivonWTdkoS0OdT6iGe6RT8D4Uuv+VwatDrWZ1ugEEJEsWGxXWi7eIPERhV8+tQt3k5yEuhcy8hDwhdx3SzjLiEuX7GY4a/u9LPrAXJoQYdCqpPslrngR3m1d1RgdlPFa3wcF2rjn9p1p8FmJCF20xVlWbCtxkkETpZk1hUlTnlDffyoV9stC1pLghAs3dbrYj7tV08gVZRuWkN2NIkknzsGBGUh/1J3/fjkbMv//SqGbs/6jf/6WtiIC/FJF7tsNlD+MVo+gCytCApyNhiZ4P5TOv4pLXaAaTRcNcUWx6H7yVIDl5M2/0s5kkGnKXFtK8mv7RE501YXOf5jiC5Y2DPQAnPZVusr5b/88mURLmTZFWWloAnJ8hTRbzKfcwFB/kylTNZvjzhGuMq/9iJLEgvw1IXReqlOv1C1RAI/BFFUBTmMqctBx/+FPg2A+qBwuyNfmA4CZgWngQdUvHkYj+lhNqF59XRSID1DsEEoiFQFH36ACUgWWFA1vhLOaohUl+r+Fn42080vGmXVgx1GcoRraFDkzK42w6inAbZuB+9rX+CVIbhp5CJVkp1gO/v957POQoDgfY0D2mKKkmT4JZ/Nc9mPcp3S4vPY4pCjHiDmnnNlaqrEA7iyGkM1BNJ4zcddES2AIEisPfYkwe4PFxMmZveZhjNY8q7IAGBuFYzvjJWqJgWT0yHdyYmNC5Bi9aPoc6h8zMzv5u4zAZkrafXctb2zee9ZbJiMB7qI0YLbnT3eKK8s7TIWDWz1P8BkU1Y1J5plTWiFz62T8zTUOKOMmB6RE/aTdYzk6KIAuilxA3s4yJk3hQwz6a1dX44SOn7N8oiSNZd7lreCt4paCbNG3di6QysUJkfkLiLVaDb8SRSUb+PyDS/SodQWqunR8qOMk3/OPRjQjCx2w7d7/kNm0nJhK7LQQzYDE9ItJwhTjipPvRVjhTmKGLDydxO1AlivvFXHBvICFjnYnMRwFlzwR0YIhPgHFhbhc5ReaoKkRgiHTqUG2aMi/ude0X7NNsx8JHoJEeKHUBdkeEdEmsxPLN0+jdvPOy+S8DssG1s/UoXCHVHcxdH+e/wMwo44qCPqaS+SZmg2gQQTqNh/UNjHyPBcKT6CNgR31ARXHWQqLZNMNpY+X5A8N1pkRZ9z7U4mM2dr9KAbfOq4FKcshqX55stbCKHkuZbpSw0l9gGK+sygQ+zEbTcdLiurmoNlqHbC7V1ZRq5Os/3OB94jNQHakiO4fW5FkAOZupwY4eoHHQFxVaSKk1DIPl4XEWZ12qh0yjUkhpXLPZmguAaXBUgTPAaYteREf5HYrkGKyw8SAgFKKB9UQ4npb86wXGfC6g3eAWz8iintRwItkkQT6lYl2DZn1I4vg1TV3DIXrii8K1gIBeiMy7hLMgQy+MjQ8vOeMPc+mr6U1sF6SD6mzsIG7g5UJxvx9rA7TC6E4FX5vh4EQCPwqE99YfSDvMQLFe1Z8kOXuAveOX4GkeHYn3qs/9OWd5Os2m0N6RPfht8710hw3KLZjbBSJTOIvkZANrE6agpMpG9MqesyobvKe9K+ywngFkODG7RvOSjJzTZzMYHYBgG/IYgRZY+XrVnHtmhACO0zqsyMPwoP4UXXaCLAf4GxcWvu1tC0/O8UzvCgtYAebwj3CL5Mur3Pq7tEw8lCEkz1HXdcy3765qLFRvFPyCXs0pt/5mz/czXy+T28++y8i8t8EwH96Xrb7m6FwLGoCwk1Rp/HRuF3bbOAIXwKT6MQCAWZuKg2UTjmw9N/U8nNErw83Ke8wk6afKRoVMPNr5BYLbD0iUPWWi0bYh0uEBOXCnyIuAfVQIXrAKh3pFKw2H38F01yspzB26Sj55YBmPPJB1WYFP4kPu2+3j878PFpEuar9MptcfK9VYyKAXmldDmsg5Z5CGuL5qMSvb2KABQbFgjzXQz8VEhUsfT2FMsGv+D7E6cHZxd7ySfYSIRWu8EPPlH8LYv4A7ZfNhT/Dk3P5/MZzdAB6FqZJ3lEUgvIta1mlWzwpGTRbelQNixsuXmYxqf9DjlImFAFogBVXWwhProrJ7HRVbk8KnpArDIs6xDnOqvGjD2V8LWumXDDHSBpydHdh9vb0HnFk/sixa4CBU98RFr3ynUU2tmHe6cGeso4vxSzpfp0Q0IsYy1Wr6zQ8Ye3gRCYQZx/KGuyLYPuNosBG0C3BtriPrPMra+zDDIjuvHy0c5fcHSAfkRbXJRFHUpixK3xntAjS7VTf63enJrfOmoDSOIaGjix2KbT3bc0CnjUXJMb9xReeJwsX//4qbA44UDxE3a7mVyVjH7POA/G5F2BZr4WP8NCJng8fwZyAHTxR1XqSXYQNSID+oqL/B3Ac/471ZugFa01BfTRBKlKXe0tbhU2Lyz7lytMtuZcr8XEUDvZmcHixrnC6UFCkQLT7O95kLYeyCQERQ4p7iGIQG1AXeGHUaMO2RnhvVwewKNYkH+Hq07vXC80zIYRSPRvZ0Pm3ALMLY4kZRqTOg0oEMaZkxZ5YdM/nMH7aq5xyA8VB1VWv8YcIQgXupwgKfaf0ZLX1mYQ9P8FFk28IB2Dh77l52wSsc8Izpepuu3DfG4b3T4kPJ1aVul5+X+KvnkypVr1nIci95J14tK+MA6R61Z9k9zqxWzWjsSIB37sJCWZArA/Lt9p7UYhNTQ0Bnj4ID3zmGHWH6rmXJZU9bLcE81/RGCuVbuX2kfMNlLuXmnV9Bw0LvMU/mRj8/MZB29gyvt8h8rDt7rMgFLmg1eocyadj2jCphWQjnxiNtvnvgRuSvB4xl7859tsQmqWVBYJZY/BTcO4aoDmgbvLm3aHxk/Fts9TTJMLFxp9q8CGARaCPYF5QE1qIalmp8TyH0Djio/f9QQvBdlPRWs+AgsDMv4R32yssUQ11vrCqWp60uPwoqXxAIWilaYOaKsdzv2IuoTsXvm/FMw1S09kzUmVCrc8zkWIJFbvi+IeHJR2w908brK9u2U2YDhQNR8Vwy40bfIx7MtBHtJHCf/GHxlm/6QXKAly/WSiQXbGHLexbFtrP/lo12gdV3e/JhkI1Wd9y9nZBUWNIgboBxUBGzgPZrd1YYP5dmC0UvX6yVtDpjURyXmkKeNRq8iBcFppZ186tyjWGcEvCMrp1pl27BtdMdmUnabe6NiGfOSNPtDZTm6srtRkdWBcw6fUkCevDmXq3WjcyLC3laceIMnh2fEMl34/Ow9KY/K54LPRsPxV28cZCleZhIVM1S8ScA8siM/XFRKY9JKR5SaZanNcVTOAe6Rvt7zQlEzO4/P54X7AmrpwhG+WWJADYLgjRowOMfDBcwWKUJKa5CA62Pr1n98i1+HPy959p9YH6/QWxz5xvRZ8nM3Aw7BeKZlJxJDOikNb0aeXnGr9giyFmWZaijdon4WkPYhklm0PHaXD4TLn1vUFzfowdlwQvmnRBbTMu9prkgyOqfJtpPk61rAlU1HXWB7unYgAAFmFTQ8KlEJU6Fr857AfxX26/AmF+aQhnYrKUeura3JmMuLQMTjoAMIbjwJWkP944OwgRjecikdfURKsLMiJcEnQM1jIswy3+X+2JIEcglapgV4iU6vQar+N455jHcXFtWVTTv3pZ4nyOPo/vuQQRaPRdAJMWyL6KQ9ZI1l9HaSteCECxx2orVK07FtL0Z1zC+eNS2w5QpbP/nuxGOMZDBFEaU1bXuGDQ2ie4M0FqVhrYrgiJBF4rtXKeU9qwS6hW2Kx8QgKq+zI17ozf9h7j4xTxcG1Ja6UN5mRMxqSNvX8Y74l0d1sux2qozhz9zuVHBpux0pSvvX05/xSXeGtj9YoZNRAcd2FdtlBM5A955+Akti/C13QDMBtF9CfiIA2m0PU9Rcz6fty8Ta2cuPH7xUHddRWXk9ryG9u4K2fIBaLm7358U/GL0joVx+bSUGtnVYbTe2SQR6LaUc0an0dNZvNICzoO+fk2U0JFz+q+mOcbSOQQp7hTaztJStp7ZBaCyJwBTt4Dw4TWdgXwgFFxg+oFke/PdjZDtxFg42PUQ8tNiOp1Ism9Yp/DIxAhTD6NDuuaGIeyIDlwm/1oq5X+3Q1YpAXE5WmcHTbWpSL38LUbtxeCNpKbvZDUaqDPmZFyIWohMgKoHr2eeMFpG7PrMC5p0476NMf4UY4G23gW8h6iT7nTZIXyIhR6KCG26BoAAtLfwm70M1dPQNGpYTDbKXVPXnBjpqzCmSeb6lkk4YxRsxJyazbFlgxly39QqiTyTokZyweKgiSsQyafPclYSAvztZ780wIpn/2MmNetCjMglbExjB1UJJ4/MWwYy2Lr61mOA6d1AlpSx6SHSa9EM2hCx95HDsS80w5tPBJhS8sMOrsymPJArrbXDxgpdbd1Teq1libTd4xQfQenrd1aOL6SaoXC7iMMGaG+CtT+FVtF5SKGNqL4B2K4gXS6ENl9VyvAlqJ9yXUBE7dfENK789L6dq6H1uXugIGd+G8qUsK5z2ogCJqnawjDyhwAAAAAAAA==',
  isDefault: true
};
const DEFAULT_PPT_CHOIR = {
  id: 'default_choir',
  name: "All Seasons' Choir",
  logoData: 'data:image/webp;base64,UklGRiAeAABXRUJQVlA4WAoAAAAQAAAA7wAA7wAAQUxQSMgcAAAB/yckSPD/eGtEpO4DktxIciTJRaxM7/8/OCNbRM4Ac4zo/wTgB9Fq7N8X+NHYxnxJXwAMSPp2sgKsS5QkSHKHFG//boAEDOMeSUkkY3ZDiSSl2KPSHMu2B+UFDlurkULSxqw+UmIbV0aSvwTekI77BQ/v2KpqVgJgA4lrbLLGKVLwpIbthwCSJuEpzENVU4A9TafdSGYJVSTZ/fs3DQCJxrjhaGPyC3xcJGL4C9KwqpJt8op2U3tDTNwiadm+BKgV2/6DK6sA2L6F5D0gie+RAE/kS/xUgJzWWs+UqtaH1G5V4ikBpCrpUzkAWng6wsfAYK0O5FMAqvI+AiSJtXft9tjGdjCIlhO4bwCStRpJarh/TAKgbS0qWwaw+1NdFvYNBfBD5wJxJH4U4Q/b//VT4v+77vfH4/UaZoihVBhAUECkxFZEEVtcu3s7rbdrH925ynbYLbbsvtdWxHbpRjFA6Z5m5vV8PO5/vIKRnX2+Pv2JiAng/6lXpbwSB1JOORhQgZRPnsobG/+pTsoJ8dJ2ouw/y4L9EV9GKN+hwpWJ5WKr/QRXNigV1w5C20ao3sOZikLLzmh5oIFRx93UB2kTT49BBCFGje4j56Qc8DBuJElCmzo69ADBnCDRLsalP3EMPDgLXtrEMdxT8PNpgyBs6i2a9lxg9F4kqrSJ0RIRTJh5OrMsJPYXXMoTuh/enZAFrA1U19VimDBjE+yRCzE0DxRNdSrjRhPU0bbiNy0BkNalOPH80ZKc/QmX7phGEABDtszzCSBm9aglItusjyHW9kLSnNESHW3t2C9ixGwFICKe2yyXs//CpzlQpa1FK+b7KCY1oBoNL33qYy5OU0l3Rps7rjJD2B0k0H1ohgxPWC7G3dBU1/YqNbXBhAOqorDTPZOb5oxEjrYkZ9fiyxLH7yxnSTwwCAfXmZkt7S5TVjk4kliOKL3rYkzsMYShnYM1teRsAvVTgF37RE1zUkSw0jxXWS7Gun4OyNlzAw/Pxboa3oVQtQeS5tpaJLvYQs7ugYXApcALZj9iDs7YrTwwpCTHoRZibB4oI1scm/EZPc7i0yxtEGNnLM1ZkS11/DXmcvYi+r6nhowIPTfY5371GoQdiGmujYXMYguJncipxlhMQPjYNvdP1mN0FZMyQLBSlFExBltT7eeEPUcmCnh50qyGVoTOHSkHDSkp7k0ifMj34A94xPmsLYFuCNClPNjiXcB4kx9bfV9xHkBy0BkDzMqPyFBE+aDj3rxIFqqPuevN3v2Ca6UKSELZIUFrQOoWHgpPK31vXWpmEFnHNsCG2lQnbQLdPbCScaz6ml/+GPv8zz/+4vKjbVVXj1BH2SnW0TBZy3Cm+Ofg/RMqgSPYtGlXDPkWZ2UGdANYTz++fJnmq2ZAxlfXsJQDCI7FCGWn5DXTg5+x/IeIE8comCkHgTCLslCwkpI8T4aea2vxATwHwzvsj0ooE7Z0UzPQjdZMOIuC4o6jafIoTFiMpDorYkgJRi5B6MnyvjdS0DEOm8J5BJF38alOighWAtRuArajvu5RJ3nKO6Z3upNQ+DuW6tpYmlcCPTtd9X0cgOMo41W+R1Rd9gWx/FC+xaLf06mQr7wRm6/lAsz0JXyu/BAWQWQEGfLV9W+0F9inS/TYYxjl6GwE9sAX8JxgycPcQDD/HporQyKzhzthTw2AGEe/l6zO7GfBEjsWRxlqfGXAkIGmGBxuZlOZZkli051SlriWGVjIjEaBRnIbp+3yY0sssaNwKUm1zWIJqloMscmIcTCmTMhJ8yj6N4SY2Fs40v6HxWTvqZTca7NTDuoQGPSXIHuxfJ5GDa27SGrqOyJKm4g9iRQ5Z4aLpfAVxO3HEP8Kk7LJx5hY5mYcqVioXm7WNvlaQNjiIWjkJMZJuOtTZgHCUVkn6chxmAVla3egHM2+8ADf5MQ0DBuMko4998TWNpNSbAuE/LO2j0dT3+hMrMPeCClZdLYF/i0TefL9OcQcYOyKkJKVnXMx/nuYr7+Mao8BO2KpycsvLGf/HkQuq65EELpVGqnZMR7h39So60B+VVWU1CR0HYn+u+QLRpOSoh1HEJy1mZRgWyQFTEyoayJNe/6I499YPCtbSNXKy+sSb4BYCSJmgNCthLqWAoIhSFxVJDRciliqgqoKI3/LTNTeJBQwOWO6S4SC4nLZFy3mRXsCTzn5IcU3Eiix89MCWPDRVvYUSVvyHYh9VIIPLhRySc0rowzMIST2U3za+m6lBKOgmVFZiYFRP8kssemq5UTbZqoAjI1767oYgh2EK29yIACrVsFdlsvZS2WN0tiAASxZT4YBTTHGliGi5Ys0bgYMVjcScEy0JGd/xpUrpvUrKbgRZ+BkdAwxbuolWp6YsABDIEHIVybHJGdX4csUZiEAWYo6jrYkxGWdRcoRx9RGNaAXJYqfHUNiPyOjzgmGShlhX8zViLC9WAmeH1gS4nxPieKdlAMGuX9iCDt2i1KCSOUSC8GOrxx64NE9/PpNO1cDOE1/kmNki5iEvjuYUGpWfmFJjBu+CWYAYdX7dx/eEZymuyDvZmWCi2IVoxFKFAeHtmQEIJohogBLXnoQXKoTbuAEQDiSkh3s8VwSBcwEDASiqdLy1/6opLegb1JxjUWNB/QLWoKn8905MwOLpkrBYCoWva3/BWhqE+7kZIJYlzNMKW4csMAsMQs4oKWuKVZ06gJYVHJmE6txKS3otMn+QhPc4ruiFBEYtROJEtRs1YtTZi/duDlmq2qG7nfQcAjiEnbuRmq/3w4j+qBX4SixvzMRQ3jz9O6U7Pb7yelZTIwuDktj5ja+ZD8xwy98WKWETgQlOt6+DXBiZnmiJDDqRpwhWBNpPPD22r4j0KB34SloQiMmGGsem4w6oahgiBL470YMWLPRWfoSJsmRBOc29EQKORZTcN4UVCisagHEmaCOmesAY+5msbRlruFfHGlE9wCOgsoeiRrw9bdooKAqQDYEwIGyvpX8V0hdkTl0HonAEVJINDvbRaA1SqSwg52PGzOgQ7J+zptVoBiuExL98ndVUpYxk+GY6KpOSAHHpWYIPVCjsGPniU2VFF78Kwpu1yNIlKc3uZQF8xhBUPkEJV+k57pgwpAqE4qPOrIS1n9Vv+0Icgw6vi8g7J8FbfytaLpSFjMETD7BF/BcYzmJQwdFobivhlce+nAVft8bDyZhRweYngRB/4pPW2sZAMJcXJ5I5ZIYLHsaQmGT6S1sfPgFQCPyLNOWUbfWmUv23SuKW98VSVU05+gEzpaheY7xFoL9qEssEnXRS3RYg7do4EPlrpuequCDJgyuETM5G5+mjOZGBGhtoegpZti1eAoLvWrtXrIU9pxuE0623G44J+MQs5dxaQpECkQrIKHDfuDqa0SLeI6zlqHqioh03rCxw4f2MA5xC1RkQ3ckRQmdqjHAUYhhZsjLOIpm3S9sgadE4V3b8Whb1xPxPI9FG49LUZCpZj2QyRZQ9iTxnC2+gDiFO+NUSlX5ZxyTXW8n4B2v4WK8CZ+mAr35BqL0RsgfgbmWASggHhh+X5O9g5bCABp4O96MF+asFJM9iKlJwNiJxRAZXiAyCPjaIYiDqpMnNZut3F1KUEbE5U38yZ5SjzbOBAa5KGnJAHZhPg7GYICxLcYXOBR6X7vIzGrv2x6hqLixP+KPuNvsHyiehcC2PUjTyu46b7kIY6qCICaVwBK8o/LaVWY274bBoGghUXc/bIK77O1hkGEJ0KkTkqpad+YZs1hzgCigGaCBDuw70yy8enwFOAG0AHh+EOfKdetCiz3lPHWI+YGpisQukLNFIj8zMGILYMo5zWbvjAW8InQ9Bid5Dlzrl/eZBdtse0A9YmxLqhZ7l+7rVOOxu0SHWB1Gll+YNV8E6gTAucnX4hQvDBp9r222hY/ahMWN/SEASLrSmBvJ0xLN32KCsgKoGG22bhzqKOzYz64j/ycbzBL74rSGP15jG/tDR0xsebqSnP2enZtDhKfAh9sRDvwq1u5FhpLP4Ime7uefmm1OyM5bNmIqtfZ96AGSfIWlKWLc1Ic/Wg7ZNA2XnIljpNnxZChVqNzTvpxm1nTbX2H1+yPmr1kw1faDgRgbN6Usy9nv6LUmONMV68mNjEpi95NhC0PnV8023tPn5NDsJvcI7w56NrzvlBHA8lpJWTFs3oUzLYrR6OmwVIJb2V21FKfguNk+GcitNjk3Lal5oefni+wWpNNIYD5KuhareLcDf8OAztvzPolchqeoOEBUdmptGOA/tFtcpxfHdUcmESfC7kTHv5CUhTPbR7JDyO83bGLI1m2nmifqHDB+CB24xR7kko/2hZqBTNvpiboZdh4cRczwMTFtQdwfraoEhI63NMszgKqS3/Wc921+hsqv417SDZzAefcs+GzWxqUd8UeDfF2PpS8bQyZaAxol7t6R7gdu5wCqhp71yHKzVvvpXpPtHRRxIG40E7+dtf05yOFE5TV8LjVJMSAq2T/hIiCwcfXqRLv17O0goGw2W7eLqFC46u+zOFs8/xBjr8YopHSFKd/gA0QRCgdTEcw2PT4YoWgFn7Lvjip7JsDo5aR3cbz91Aa8JggGApjHJIl3g1LYeQ5r6TImZnnLsJ4aXHrLX/+HO2ayhet7EO2rzk4KiMJptYxAOMUSkV0XmKU6ccBuFz09c3VDxpLNqz/79O0+q2NI7Cf4PAdHvmTWjSgfrBVydgmOFC1tAOLJr+5TYa3NGw241nIhfpZVQTwdnjRrvI7oVs5S0/hZpVqaamtR7yjqBO2xLobEfkTGw4iPrfneoZiwANNg43GUiaKAYeC4znIhLu0ElZdttLWHgjfWkP8XHOWnSM/1MSZ2S99L5plNHU4mI+QLozuopCvbOvDcbDmLocGs4c5KvCfTDwH69ENJ17KVqGyzIUYz+/bPwyALIz/EgMruOMpTz22WsyQeC1nodkOjCQadEcpUld61MSb2OtDnrGsgApsaKGMdEyxn0X6QO+6wrgTF8dUK0rhsNSr9GmI0MyCI4FvfXYGlMdtqcDxoObMYDZzyyqQEo6x1MipxIAAt/zgEnJDKZetBeUMCUD/nlZ1BlbLXyylA4n/3X6COMlRkS4Qua5yJm7G3Kine2ki8V1DvSsLxFkEZNThHuSEOwAsgWoqXVxEJbj80zXW0uGUOen3/vnc/n/fq7WNAS1A+bHVm7EWKF3tLMmFLHP1+t86KvjIELQbffIUJQ4jpDfhkJRhYCYw7sweh1RzRMrp+H7SYCwvzekuUNMcH7+FiScN7koirIN+SzJoa0SKexXnbdCXVC8tfWQuxmJA4HHOfmba530nH02p/wZWwHKCqY7ojOqZ8hAtWYDomxoY/3JUDOOdh4obuSLG6vGwVkurAw0/X21icynbrnAnr3s/hDZHcH85Puu2JFgLLKwdV2fHRwajjDxawjk1kggHOhs0SG4gUc3mtjVjaAweg9G2MYr12ACNfrOtiL54Se+c1N1EOqhM8v7acuR9gFBbr+TnUltIXjNWbyoJ8ZUpMpPUe0SLKqGh8jhWKDEaMZaZWHgjb1VtOJ6MU9VxsrJpPLCCx4zDUWIBSHjrGWMzxT5Ei4tz8KK/VOyugjOptIkylXPScabnAXIpn+KnluJ+iwuEEc5s/JJYJ0A2EOqwI79Ua12BFQuZUNDJriZQPBTMqeQJ1qzLJ2EGmhRwHDY1qvIijbKyDwOjoc4jkqIHYcS8TitqlmLmWZ4nlgrEUp3ZJ/xaAruP7o/SnuAuHHBZdkElLXdmg9GmyKMJJ77UOPORAIrm1SJHopszVqLA3jrJR5NOYCPTBBNCP51HcNPk7uMS9jKN89FxjOYcFJ9D08SNfYcXgY8Og9UTRMkIZ2BIdwNSJyxYARombGgQJ/oZJjnLS8YQFIcpXY+9FnFDYBSqiGjDeIWWFysCm4ABp2BbnVEDUK4yqAoSBNVEoLx0XVUYBqD6KEscek0GA6j4mlJuefTDAsDfOHdgBKof94m0jgGHVCGWnaEVnNIKI0Lqyjq41DkMMNtVSlkpMvsFHg4AjPxG14FmwknJVwgff4CMiGCAWxbPmv5di5QrK6w9+CxANVIBv73sGMcpWA6pPPXp0/wzA5iUf/7MLOMpacUBm+37dJKxeuSyAE8pdcQSKOoSyWETyzIz/xVG8l/bKbXXivHfa/qVIx39Ex5iHz9lGpH0a7bcuoWKvk08c07e9U/rX23+j7ZCT3ewYcYXU+zwpID7P6xaIcsG3ZmYNZ+DUe18kKSIqpTgvIs4VUe9ExHktIipFnID3BcQ7EfWC44HWR3HtEX+zV9BCW6PjTlt+8s5jJtlP8HzXSsniKK5SAJBCpSrFnTxr49ojYZuNoXU4Cihjb720VTpW7YCiDL61oZGKW8egpSi7WXI4IEt+iu56z81XRHMW6XsbAqgMeaUrUkgYe/+8pdOfOgYFgb6/mrRg6dwXrhwFCo4jn82igPDDQetz11/iQelx8btLFr9+d1eBFR+jtL+e863ZJuDzZNQVzV2Ye08fBKHfBdcPY+NFI0vzXGFhp2ymggk/Rgeet8AobOR7/mDn4Quo/t4aHv3jHJuIR8je2mRzHn98jlnumb6AMOiUKqHAytw9fHxaBmWfJfbB75432wkOs2HSHombbYmt6oJQ8Jmj+BPF7Ve8zBZ6bop2JxmVLpUI/CBnk35cyaF31OYJ26xPFmREAM8vbfF2wBtP4kWr3rAVYwD2m222TyX5ATUB7DXe3/d7eJHqpXYpcGBDf7jp5zjaX8f+NunNaD/A52X8CyCWKZDxHqLPbsmZlrOLQQEy/pdGqIOJv08w8FxqLXY0HhA+CY9TVcGJv8Urj1nzaLz3yrZftLBhqQoZt5lIvifnj3fOc5KFAb7S8fIOCCjt0uM29jSLH6F5jhfAgi/gcYLhSxPptjrk7L5KPOD5haHeB+4GEMl+ETbH11EQdJEt64fXbCWOcRZeIwOQZbzBhFaHhwoKxpjjKJznF8FuAq8dBVDaYaV30+qKbeot7okj3yjZaEPH6ZYzdtuOCGDw5NkUdRxn974XcyNFwfFWtC+PAgX4hbk3JeahMjdrp2N4XrUIBpAjB8ZBlrPfd0dptz2/tjvgCbP7ikQIJUSIW4TjCnORbT35EZtyYybuMPxiMSJTbLvzzP6KyzvWWsyeGYCTpGI3WEJhz++RIT5BGP+8RExwtJJA0Mw022xLv49KeyWZha37dep0QmIbeiB5W6Pjxy0CtSvUABIP8AYaXNzNPmCHZtu4DQLKjWYttuYQfOgJNJdwIXSsijh+8loNgEXJ5aEM/so2mz3sVdonx5FWOGe/wm8lTjzzlgMPN2mevX11p8z5dQjYQ8l4eCzapXhAOXuFbbaGYQKYVNdKkZ9ArlXw/PJhAhCdxQIovZ8322x/QNurF+25eydMuPftEGeq5Elp0iaAp+/nIXyEgiBr/gXjrsEpfRts7rSpqywuzoog4uj9qLXYRKTiG7Nb8UUuxpbh8FxIBxLgJeoLicLpy6zVhqPtkTJgc21HgIFJtAPFAQquBAXdskOqIMPYYF9mEBQyzjtF8FxrM994+61X1gY7AQ/g4MIYl1YIz0ebjivyJ+TtApeT8QQ46iFHwADE0XdesF/i2yPPNfYYFd5nZUq0p8kDRADLA0RFRIoJmc8HqYq6z+N8pXAMCIhUfZMMArjc4jt4xp2nTh2f2LIqOMJabTxZQLzMj61PE/Fch0eI5H54LgbCLb1EKjjBwsXtkvfZL+1IdeD5sYXGvi6j3kHWIvT5I+o8VMTEjL9VI4Wym04jm8F9bY/gzWUgMRx7XunkDHtNMi7j+jRZ2E3d+R+R8RleCx+JKC9Zy9c1iPOe0wM34MxnuNVnwWjNJJ4EMZbuQ7ZCDgx2JK4dgjPDQhAQun7bkvwZ4J+H26Rf1pL92RQ8Lomj+q2J7uxlmWJdahcNAK6z5hGocmEuLjpsDdm/CXzcegAeHA/mcs/CT5sPAfats9Nxot0+MVtwKMDRTfZXnMAfcr+ncAsuMcCtnFQBTLSpWZX2R075jVnDhTsgiHT5wsye+vluF7ZkAUG4ix4/Pccz8pumxNsUlCLrLbw+8XNbczSOTj+YY8CKUN3linNeN7trhChefm1mE08+3+y9v04yuxEFodNfms0+e/bpRbb6PFQZ+Ov11njVXihAU5RWILvalj9+32KbPxClHbrwzssuuvyOEShCjwsuufyqu68de/vlTn2Hrtqytj89bn4oOO2QxW7aswjC/r+b8vWSyZfVoEL1ww/dkPNdelXKxnuuuvXCi27bH0U45JJLr7jr4t5Xv/LF8kWPHowCCAy94uVFyxa+8P3uKMqoO6+86Io7j0AjQOP73YnCEQ9MXfbt+5dXI/xnTdgala1WKSiO4o7S8yJ/B6NEpV12Pk8KiC8QtUC+IL6EGEtwXkG9kO+9LxI1L8Y81bzgoiDOUVw9IM4L+erzlcIq5DsvoF74X2JFNM8JICoiKnmKgZgVEhUwi4VERUQFEBURFSQ9iWdrVEdhcQXa1GlKUsjuemaNb1y+Vy+FHXbq3avXjgMROm3fkLOaoV0REKg+cGiXhm92AhGg3+DevXoN7gduyMDevXr3IqlrRVOR0vmaL80ArPY2/C2fNtTWfX6vU/a4fs8ucdMb41Bg8H3Nlogj9+FZICqXzKivrZt1iUjnhxY01DUbfPnprkgKUobOs81XDFsVuu7+lv2BDB2Wmx2NA7jkN8yg4KiN9tw+i8IOZweziRUqyvatZkNRhOHRVp1VceL3qBslLvWo9v7W1u9B4Vn3kFHmV7NBI2TCSmOdaIC6avs9BQ+vb7EnUdGmRmuqVxDd1GyrnoT7f2B/J/04nrF4BRUqoh245g9kkIVAULCIIGYinyxjZWf1AfGcZ5ttPD6qiBCB6EQyzuWGzolfCJJylJ2T2Ly9KoDIgMEoLAQlX4V8V3c72z2BBxDnF8f4dzxGcQMLwnaLwkco//Gd975NYiHPBWafOSSv+HyljgAJDRCR+Jc3OesKKYBngtmySgiGGQaEiHhNBs+27+OLqfe+TWL7990PhQ0IhUXzID4zUAyx7lENYnawsNEoOhvr5taTbxRNksh5PIryn1645IH7HmiDqA+hhbIgJZRYISYYGQChQwfIUNhYj4AVKCr0/93aITzonBRRTnvgvgfaIOqbaPumzDWzNoCL8IXWGjUVSBEppMd/Qf6xkwCjsR76SyHwUBvYko7n9idm8RT1PG5mbQBP4Nu7N5rqm9oguF8VMqZL0ndPdUVAQKFzowv4pCMo5sL842R/iwVEemPzcaggigAKi3smE4865zYyJUxoqmtqg8T/rb2Dbato2zUU7frX4J8iKwVcJ4pG8hUEhDMsl+yKz/M8Gu37ZBCKCwjUrAkspsSuXWnbTfynd/ygR2LfR7z3FYx9AkUFfDBABEQlSHaOhcmQcS5Dj9U2q0IUFVDJU1B1jLeQLCcrhf5zi7SRFQH2ILRemiX/jUdRokZcBDCNaARl13qzRzoCyDO2bgSqBImamAGmMZMjw3VIYwNFRdrI2r+t0Fi62eyzO84589Ip9lPI7rYjjF2wqRW6DYXhg1fXo4xebPbllQft97O5NmtXFK3cu7NWjO3hoWrfCt1hTFfnqcF3uqBvpkCaNYb/ZmYUwP41QDjj41nTZs16+2Ck8/NzZ0yf+8l9HhzVV06NAsz+VQcUx2VTZ06bNfPNoXDt9BnT50x/ooMoP3lr4dIPRqNpR0H69OxEY18Q1AFkBMgAaAZAgX69K5uXAgrgFCAr4AWQDCAAGSH9qqeokC+UKBQVT0HxQlGhuFDYKWlZFAHlO1YB4zuXlPT/Uw1WUDggMgEAALAYAJ0BKvAA8AA+SSCORKKiIRTvDAAoBIS0t3C21wx/APRr0B+AH6AfwBHb1u4Rkc+OvcH1/4eCra1vKOfVxRklQGDNJpUgs4dC5bCXRLSCzhfiDXQMCKxehfHt2yktSguHCWcOhfJD80t2pnr+LnDoXyQ/0vJsJ+OfI6/U8YJxRosHcgKj4+VOpGrijRXyVrz/mhc1nxaQWRiVWYpWfMF9LihvUlnw+S6qElQOCFZrF5bZdGSCpdEVGrPq4oSGkNli1AHcqktkkb8xmGgAAP623zf//1N07BGDp///2/ql5KmL//9v6AV/JyKaf/97RP//erCNV+gxDZ//T5wAGjdzZ///b/wdTPyBf/3o8//95oA6blNLy42AzIkzaf//9v6dX/6d/Vu781cTn//+qcgAAA==',
  isDefault: true
};
function normalizePptLogosState(raw){
  const obj = (raw && typeof raw === 'object') ? raw : {};
  const customParishes = Array.isArray(obj.parishes) ? obj.parishes.filter(p => p && p.id && p.id !== 'default_shrine') : [];
  const customChoirs = Array.isArray(obj.choirs) ? obj.choirs.filter(c => c && c.id && c.id !== 'default_choir') : [];
  const parishes = [DEFAULT_PPT_PARISH, ...customParishes];
  const choirs = [DEFAULT_PPT_CHOIR, ...customChoirs];
  const activeParishId = parishes.some(p => p.id === obj.activeParishId) ? obj.activeParishId : 'default_shrine';
  const activeChoirId = choirs.some(c => c.id === obj.activeChoirId) ? obj.activeChoirId : 'default_choir';
  return { activeParishId, activeChoirId, parishes, choirs };
}
function getPptLogosState(){
  if(!state.pptLogos){
    let cached = null;
    try{ const r = localStorage.getItem('meta:pptLogos'); if(r) cached = JSON.parse(r); }catch(e){}
    state.pptLogos = normalizePptLogosState(cached);
  }
  return state.pptLogos;
}
function getActivePptParish(){
  const st = getPptLogosState();
  return st.parishes.find(p => p.id === st.activeParishId) || DEFAULT_PPT_PARISH;
}
function getActivePptChoir(){
  const st = getPptLogosState();
  return st.choirs.find(c => c.id === st.activeChoirId) || DEFAULT_PPT_CHOIR;
}
function compressLogoFileToDataUrl(file, maxDim = 200){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onerror = ()=> reject(new Error('Could not read file'));
    reader.onload = ()=>{
      const img = new Image();
      img.onerror = ()=> reject(new Error('Invalid image file'));
      img.onload = ()=>{
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || maxDim) * scale));
        const h = Math.max(1, Math.round((img.height || maxDim) * scale));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let out = cv.toDataURL('image/webp', 0.86);
        if(!out || !out.startsWith('data:image/webp')) out = cv.toDataURL('image/png');
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function openUploadPptLogoModal(kind){
  const isParish = kind === 'parish';
  const old = document.getElementById('ppt-logo-upload-modal');
  if(old) old.remove();
  let compressedData = '';
  const modal = document.createElement('div');
  modal.id = 'ppt-logo-upload-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(5,8,16,0.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="width:min(94vw,440px);background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:18px;box-shadow:0 22px 60px rgba(0,0,0,0.65);">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
        <div style="font-weight:800;font-size:15px;color:var(--text);">${isParish ? 'Add Parish / Church Logo (Top-Left)' : 'Add Choir Logo (Top-Right Bookmark)'}</div>
        <button type="button" class="icon-btn" id="btn-close-logo-up" style="width:30px;height:30px;">${iconClose()}</button>
      </div>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
        <div id="logo-up-preview" style="width:62px;height:62px;border-radius:12px;background:var(--bg-elev2);border:1px dashed var(--line);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:11px;color:var(--text-dim);">Preview</div>
        <div style="flex:1;">
          <input type="file" id="logo-up-file" accept="image/png,image/webp,image/jpeg,image/svg+xml" style="width:100%;font-size:12px;color:var(--text);" />
          <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">Transparent PNG or WebP recommended. Auto-compressed for fast offline &amp; cloud sync.</div>
        </div>
      </div>
      ${isParish ? `
        <div class="field" style="margin-bottom:9px;">
          <label>Parish Title (Line 1)</label>
          <input id="logo-up-l1" placeholder="e.g. Archdiocesan Shrine of" />
        </div>
        <div class="field" style="margin-bottom:9px;">
          <label>Parish Name (Line 2, optional)</label>
          <input id="logo-up-l2" placeholder="e.g. San Vicente Ferrer" />
        </div>
        <div class="field" style="margin-bottom:14px;">
          <label>Address / Subtitle (optional)</label>
          <input id="logo-up-sub" placeholder="e.g. Bungtod, Bogo City, Cebu" />
        </div>
      ` : `
        <div class="field" style="margin-bottom:14px;">
          <label>Choir / Group Name</label>
          <input id="logo-up-name" placeholder="e.g. All Seasons' Choir" />
        </div>
      `}
      <button type="button" class="btn btn-primary" id="btn-save-uploaded-logo" style="width:100%;">Save &amp; Sync to Cloud</button>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e)=>{ if(e.target === modal) modal.remove(); });
  modal.querySelector('#btn-close-logo-up').onclick = ()=> modal.remove();
  const fileIn = modal.querySelector('#logo-up-file');
  const prevBox = modal.querySelector('#logo-up-preview');
  fileIn.onchange = async ()=>{
    const f = fileIn.files && fileIn.files[0];
    if(!f) return;
    try{
      compressedData = await compressLogoFileToDataUrl(f, isParish ? 192 : 220);
      prevBox.innerHTML = `<img src="${compressedData}" style="width:100%;height:100%;object-fit:contain;padding:4px;" />`;
    }catch(err){ showToast('Could not process image'); }
  };
  modal.querySelector('#btn-save-uploaded-logo').onclick = async ()=>{
    if(!compressedData){ showToast('Please choose a logo image first'); return; }
    const st = getPptLogosState();
    const newId = (isParish ? 'parish_' : 'choir_') + Date.now();
    if(isParish){
      const l1 = (modal.querySelector('#logo-up-l1').value || '').trim();
      const l2 = (modal.querySelector('#logo-up-l2').value || '').trim();
      const sub = (modal.querySelector('#logo-up-sub').value || '').trim();
      if(!l1 && !l2){ showToast('Please enter a Parish name'); return; }
      st.parishes.push({ id: newId, name: [l1, l2].filter(Boolean).join(' '), line1: l1, line2: l2, subtitle: sub, logoData: compressedData });
      st.activeParishId = newId;
    } else {
      const nm = (modal.querySelector('#logo-up-name').value || '').trim() || 'Custom Choir';
      st.choirs.push({ id: newId, name: nm, logoData: compressedData });
      st.activeChoirId = newId;
    }
    state.pptLogos = normalizePptLogosState(st);
    await Store.savePptLogos(state.pptLogos).catch(()=>{});
    modal.remove();
    showToast((isParish ? 'Parish' : 'Choir') + ' logo saved to cloud');
    renderSettingsView();
  };
}
function renderPptOverlayHtml(song){
  // (2026-07-13) guard PPT mode before clearing state.modal; prev: wiped viewer modals
  if(state.viewerDisplayMode !== 'ppt' || !song) return '';
  state.modal = null;
  if(_activeToastTimer){ clearTimeout(_activeToastTimer); _activeToastTimer = null; }
  if(_activeToastEl){ _activeToastEl.remove(); _activeToastEl = null; }
  document.querySelectorAll('.toast, .modal-backdrop, .modal-bg, #ppt-mouse-guide-modal').forEach(el => el.remove());
  // (2026-07-13) collect saved Psalm slots for PPT switcher (works for allseasonschoir too); prev: viewer only
  const pptPsalmSlots = hasSplitResponsePanel(song) ? getPsalmSlots(song) : [];
  const pptSavedPsalms = pptPsalmSlots.map((txt, idx) => ({ idx, text: String(txt || '').trim() })).filter(x => x.text.length > 0);
  if(pptSavedPsalms.length > 0 && !pptSavedPsalms.some(x => x.idx === state.psalmActiveSlot)){
    state.psalmActiveSlot = pptSavedPsalms[0].idx;
  }
  const linesCount = Math.max(1, Math.min(4, parseInt(state.pptLinesPerSlide || 2, 10) || 2));
  const zoomPct = getPptZoomPercent(song, linesCount);
  const slides = buildPptSlides(song, linesCount);
  if(state.pptSlideIndex < 0) state.pptSlideIndex = 0;
  if(state.pptSlideIndex >= slides.length) state.pptSlideIndex = slides.length - 1;
  const slide = slides[state.pptSlideIndex];
  const nextSlide = state.pptSlideIndex < slides.length - 1 ? slides[state.pptSlideIndex + 1] : null;
  const nextPreviewText = nextSlide && nextSlide.lines && nextSlide.lines[0] ? String(nextSlide.lines[0]).replace(/[​‌‍]/g, '').replace(INLINE_VOICE_TAG_RE, '$1').trim().toUpperCase() : '';
  const anchors = buildPptSectionAnchors(slides);
  // (2026-07-13) support Navy PPT theme; prev: light/dark only
  const theme = (state.pptTheme === 'light' || state.pptTheme === 'navy') ? state.pptTheme : 'dark';
  const nextTheme = getNextPptTheme(theme);
  const songTitle = cleanSongTitleForDisplay(song.title);
  const sectionText = slide.section || '';
  const pct = slides.length > 1 ? ((state.pptSlideIndex + 1) / slides.length) * 100 : 100;
  const songList = getPptSongList();
  const currentIndex = songList.findIndex(s => s.id === song.id);
  const prevSong = currentIndex > 0 ? songList[currentIndex - 1] : null;
  const nextSong = currentIndex >= 0 && currentIndex < songList.length - 1 ? songList[currentIndex + 1] : null;
  const canFullscreen = !!(document.documentElement && (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen));
  const blankCls = state.pptBlanked ? 'is-blanked' : '';
  // (2026-07-13) default PPT mode to clean no-buttons view; prev: controls visible
  if(typeof state.pptChromeHidden !== 'boolean') state.pptChromeHidden = true;
  const cleanCls = state.pptChromeHidden ? 'is-clean-mode' : '';
  // (2026-07-13) default PPT logos OFF & auto-reset to OFF after 5m away from PPT; prev: default ON
  const brandStorageKey = isPptOnlyUser() ? 'asc_ppt_branding' : 'ui:pptBranding';
  const brandActiveTsKey = brandStorageKey + '_ts';
  const lastPptTs = parseInt(localStorage.getItem(brandActiveTsKey) || '0', 10);
  const pptStale5m = !lastPptTs || (Date.now() - lastPptTs) > (5 * 60 * 1000);
  if(pptStale5m){
    state.pptBranding = false;
    try{ localStorage.setItem(brandStorageKey, '0'); }catch(e){}
  } else if(typeof state.pptBranding !== 'boolean'){
    try{ state.pptBranding = localStorage.getItem(brandStorageKey) === '1'; }catch(e){ state.pptBranding = false; }
  }
  try{ localStorage.setItem(brandActiveTsKey, String(Date.now())); }catch(e){}
  // (2026-07-13) read active folder from state.filterCat so all songs in folder share its color; prev: state.category
  const activeSlObj = state.cameFromSetlistId ? (state.setlists || []).find(x => x.id === state.cameFromSetlistId) : null;
  const brandFolderName = (state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites')
    ? state.filterCat
    : ((song.categories && song.categories[0]) || '');
  const brandColorKey = (activeSlObj && activeSlObj.color)
    || (state.folderColors && state.folderColors[brandFolderName])
    || '';
  const brandThemeObj = (activeSlObj && activeSlObj.color && FOLDER_THEMES[activeSlObj.color])
    ? FOLDER_THEMES[activeSlObj.color]
    : getFolderTheme(brandFolderName);
  const PPT_DEEP_PALETTE = {
    blue:    { deep: '#0a2b8f', accent: '#2563eb' },
    indigo:  { deep: '#1e1b84', accent: '#4f46e5' },
    purple:  { deep: '#4c1285', accent: '#9333ea' },
    violet:  { deep: '#4c1285', accent: '#9333ea' },
    red:     { deep: '#8a0f1f', accent: '#dc2626' },
    crimson: { deep: '#8a0f1f', accent: '#dc2626' },
    rose:    { deep: '#92144d', accent: '#e11d48' },
    pink:    { deep: '#92144d', accent: '#db2777' },
    green:   { deep: '#0a5c30', accent: '#16a34a' },
    emerald: { deep: '#0a5c30', accent: '#10b981' },
    teal:    { deep: '#085668', accent: '#0d9488' },
    cyan:    { deep: '#085668', accent: '#0891b2' },
    amber:   { deep: '#8c4a04', accent: '#d97706' },
    gold:    { deep: '#8c4a04', accent: '#d97706' },
    orange:  { deep: '#923407', accent: '#ea580c' }
  };
  const fallbackAccent = (brandThemeObj && (brandThemeObj.swatch || brandThemeObj.accent)) || '#2563eb';
  const matchedDeep = PPT_DEEP_PALETTE[String(brandColorKey || '').toLowerCase()]
    || Object.entries(FOLDER_THEMES).reduce((acc, [k, v]) => (!acc && v === brandThemeObj && PPT_DEEP_PALETTE[k]) ? PPT_DEEP_PALETTE[k] : acc, null)
    || { deep: '#0a2b8f', accent: fallbackAccent };
  // (2026-07-13) only use selectedViewerMassPart if current song belongs to it; prev: stale part on switch
  const songParts = Array.isArray(song.massParts) ? song.massParts : [];
  const validSelectedPart = (state.selectedViewerMassPart && songParts.includes(state.selectedViewerMassPart))
    ? state.selectedViewerMassPart
    : (songParts[0] || '');
  const brandMassPart = (!isPersonalSong(song) ? validSelectedPart : '').toUpperCase();
  const brandCls = state.pptBranding ? 'has-ppt-branding' : '';
  return `
    <!-- Full-screen PPT lyric overlay -->
    <div class="ppt-presentation-overlay ${blankCls} ${cleanCls} ${brandCls} ${slide && (slide.isEndBlankSlide || slide.isMidBlankSlide) ? 'is-end-blank-slide' : ''}" id="ppt-presentation-overlay" data-ppt-theme="${theme}" data-ppt-lines="${linesCount}" style="--ppt-brand-deep:${matchedDeep.deep};--ppt-brand-accent:${matchedDeep.accent};">
      <div class="ppt-inner-container" id="ppt-inner-container">
        <!-- (2026-07-13) place brand layer inside inner container so swipe-down moves everything together; prev: sibling -->
        <div class="ppt-brand-layer" aria-hidden="true">
          <div class="ppt-brand-glow"></div>
          ${(function(){
            const p = getActivePptParish();
            const c = getActivePptChoir();
            return `
            <div class="ppt-brand-header">
              <div class="ppt-brand-left">
                <img class="ppt-brand-shrine-img" src="${escapeHtml(p.logoData)}" alt="" />
                <div class="ppt-brand-shrine-text">
                  ${(p.line1 || p.line2 || p.name) ? `<span class="ppt-brand-shrine-title">${escapeHtml([p.line1, p.line2].filter(Boolean).join(' ') || p.name)}</span>` : ''}
                  ${p.subtitle ? `<span class="ppt-brand-shrine-sub">${escapeHtml(p.subtitle)}</span>` : ''}
                </div>
              </div>
              <div class="ppt-brand-right">
                ${brandMassPart ? `<div class="ppt-brand-part-wrap"><span class="ppt-brand-part-bar"></span><span class="ppt-brand-part-label">${escapeHtml(brandMassPart)}</span></div>` : ''}
                <div class="ppt-brand-bookmark">
                  <img class="ppt-brand-bookmark-img" src="${escapeHtml(c.logoData)}" alt="" />
                </div>
              </div>
            </div>
            `;
          })()}
        </div>
        <!-- PPT top controls bar -->
      <div class="ppt-topbar">
        <!-- Top-left song switcher -->
        <div class="ppt-song-nav">
          <button type="button" class="ppt-song-nav-btn" id="ppt-prev-song" ${prevSong ? '' : 'disabled'} title="${prevSong ? 'Previous: ' + escapeHtml(cleanSongTitleForDisplay(prevSong.title)) : 'No previous song'}">${iconChevronLeft()}</button>
          <button type="button" class="ppt-song-meta ${anchors.length > 0 ? 'has-sections' : ''}" id="ppt-song-meta-btn" title="${anchors.length > 0 ? 'Tap to jump to section' : escapeHtml(songTitle)}">
            <span class="ppt-song-title">${escapeHtml(songTitle)}</span>
            <span class="ppt-section-badge" id="ppt-section-badge">${escapeHtml(sectionText)}${anchors.length > 0 ? ' ▾' : ''}</span>
          </button>
          <button type="button" class="ppt-song-nav-btn" id="ppt-next-song" ${nextSong ? '' : 'disabled'} title="${nextSong ? 'Next: ' + escapeHtml(cleanSongTitleForDisplay(nextSong.title)) : 'No next song'}">${iconChevronRight()}</button>
        </div>
        <div class="ppt-top-controls">
          <!-- (2026-07-13) saved Psalm slot switcher pills inside PPT topbar; prev: missing in PPT -->
          ${pptSavedPsalms.length > 1 ? `
          <div class="ppt-lines-picker" id="ppt-psalm-picker" title="Switch saved Psalm">
            ${pptSavedPsalms.map(p => `<button type="button" class="ppt-lines-btn ${state.psalmActiveSlot===p.idx?'is-active':''}" data-ppt-psalm-slot="${p.idx}">P${p.idx + 1}</button>`).join('')}
          </div>` : ''}
          <!-- Fine-grain PPT zoom controls -->
          <div class="ppt-zoom-picker" id="ppt-zoom-picker" title="Scale text zoom">
            <button type="button" class="ppt-zoom-btn" id="ppt-zoom-down" title="Zoom out (-5%)">&minus;</button>
            <button type="button" class="ppt-zoom-val" id="ppt-zoom-reset" title="Reset zoom to default">${zoomPct}%</button>
            <button type="button" class="ppt-zoom-btn" id="ppt-zoom-up" title="Zoom in (+5%)">+</button>
          </div>
          <!-- Slide line count selector -->
          <div class="ppt-lines-picker" id="ppt-lines-picker" title="Lines per slide">
            ${[1, 2, 3, 4].map(n => `<button type="button" class="ppt-lines-btn ${linesCount===n?'is-active':''}" data-ppt-lines="${n}">${n}L</button>`).join('')}
          </div>
          <!-- (2026-07-13) compact thick Material-style icon controls in PPT topbar; prev: verbose text pills -->
          <div class="ppt-auto-group ${state.pptAutoNext ? 'is-running' : ''}" id="ppt-auto-group" title="Auto-advance slides">
            <button type="button" class="ppt-ctrl-btn ppt-icon-only-btn ${state.pptAutoNext ? 'is-active' : ''}" id="ppt-auto-toggle" title="${state.pptAutoNext ? 'Stop Auto-Next' : 'Start Auto-Next'}" style="border:none;background:transparent;width:30px;height:30px;padding:0;">
              ${state.pptAutoNext
                ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>'
                : '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>'}
            </button>
            <button type="button" class="ppt-auto-sec-btn" id="ppt-auto-minus" title="Faster (-0.5s)">&minus;</button>
            <span class="ppt-auto-sec-val" id="ppt-auto-sec-val">${(function(){ const v = getSongPptAutoSpeed(song); return (v % 1 === 0 ? String(v) : v.toFixed(1)) + 's'; })()}</span>
            <button type="button" class="ppt-auto-sec-btn" id="ppt-auto-plus" title="Slower (+0.5s)">+</button>
          </div>
          <button type="button" class="ppt-ctrl-btn ppt-icon-only-btn ${state.pptFloatNav ? 'is-active' : ''}" id="ppt-float-toggle" title="Floating Prev/Next Pill">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><rect x="11" y="12" width="7" height="5" rx="1.5" fill="currentColor" stroke="none"/></svg>
          </button>
          <button type="button" class="ppt-ctrl-btn ppt-icon-only-btn ${state.pptBlanked ? 'is-active' : ''}" id="ppt-blank-btn" title="Blank / Blackout screen (B)">
            ${pptBlankIcon()}
          </button>
          <!-- (2026-07-13) one-tap Bisaya/English Mass response switcher in PPT topbar; prev: none -->
          <button type="button" class="ppt-ctrl-btn ppt-lang-btn" id="ppt-lang-toggle" title="Switch Mass Responses Language (Bisaya / English)">${getMassLang()==='english' ? 'ENG' : 'BIS'}</button>
          <button type="button" class="ppt-ctrl-btn ppt-icon-only-btn ${state.pptBranding ? 'is-active' : ''}" id="ppt-brand-toggle" title="Church Logos & Bookmark (Rear Thumb + Wheel Click)">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          </button>
          <button type="button" class="ppt-ctrl-btn ppt-icon-only-btn" id="ppt-theme-toggle" title="Theme: ${getPptThemeLabel(theme)} (Tap for ${getPptThemeLabel(nextTheme)})">
            ${pptThemeIcon(nextTheme)}
          </button>
          <!-- (2026-07-13) force rotate & orientation lock button; prev: fullscreen -->
          <button type="button" class="ppt-ctrl-btn ppt-icon-only-btn ${state.pptOrientationLock ? 'is-active' : ''}" id="ppt-rotate-btn" title="${state.pptOrientationLock ? 'Orientation: Locked ' + state.pptOrientationLock + ' (Tap to switch)' : 'Orientation: Auto-rotate (Tap to lock)'}">
            ${pptRotateIcon()}
          </button>
          <button type="button" class="ppt-ctrl-btn ppt-exit-btn" id="ppt-exit-btn" title="Exit PPT Mode">
            ${iconClose()}
          </button>
        </div>
      </div>
      <!-- Quick section jump bar -->
      <div class="ppt-section-jump-bar ${state.pptSectionsOpen ? '' : 'hidden'}" id="ppt-section-jump-bar">
        ${anchors.map(a => `<button type="button" class="ppt-section-pill ${a.label === sectionText ? 'is-active' : ''}" data-ppt-slide-idx="${a.index}">${escapeHtml(a.label)}</button>`).join('')}
      </div>
      <!-- Swipeable PPT lyric stage -->
      <!-- (2026-07-13) horizontal song-swipe feedback pill in PPT; prev: none -->
      <!-- (2026-07-13) minimal HUD indicator for mouse wheel Auto-Next speed; prev: none -->
      <div class="ppt-speed-hud" id="ppt-speed-hud"></div>
      <div id="ppt-song-swipe-pill" style="display:none;position:absolute;top:56px;left:50%;transform:translateX(-50%);z-index:40;padding:7px 14px;border-radius:999px;background:rgba(17,19,24,0.88);border:1.5px solid rgba(255,255,255,0.22);color:#fff;font-size:12.5px;font-weight:700;letter-spacing:0.2px;white-space:nowrap;max-width:86%;overflow:hidden;text-overflow:ellipsis;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,0.45);transition:border-color 140ms,color 140ms,background 140ms;"></div>
      <div class="ppt-slide-stage" id="ppt-slide-stage">
        <div class="ppt-slide-content ${state.pptSongEnterAnim === 'next' ? 'ppt-song-enter-next' : (state.pptSongEnterAnim === 'prev' ? 'ppt-song-enter-prev' : '')}" id="ppt-slide-content">
          ${slide && slide.isPrayerResponseSlide ? '<div class="ppt-psalm-label">Prayers of the Faithful:</div>' : ((isPsalmSong(song) || (Array.isArray(song.massParts) && song.massParts.some(p => /psalm|salmo/i.test(p))) || /\b(salmo|psalm)\b/i.test(song.title || '')) && slide && !slide.isTitleSlide && !slide.isEndBlankSlide && !slide.isMidBlankSlide && !slide.isMassResponseSlide ? '<div class="ppt-psalm-label">Responsorial Psalm:</div>' : '')}
          ${slide.lines.map((l, idx) => {
            const v = slide.voices && slide.voices[idx];
            const tCls = (slide.isTitleSlide ? ' ppt-title-slide-line' : '') + (slide.isPriestSlide ? ' ppt-priest-line' : '');
            const html = (slide.isTitleSlide || slide.isHomilySlide)
              ? escapeHtml(String(l).toUpperCase())
              : renderInlineVoiceHtml(l, v, (chunk)=> escapeHtml(chunk.toUpperCase()), false);
            return `<div class="ppt-lyric-line${tCls}">${html}</div>`;
          }).join('')}
          ${slide && slide.isHomilySlide ? `<div class="ppt-homily-sub">${escapeHtml(slide.homilySub || getHomilyPresider())}</div>` : ''}
        </div>
      </div>
      <!-- (2026-07-13) draggable Messenger-style floating Prev/Next pill; prev: none -->
      <div class="ppt-float-nav" id="ppt-float-nav" style="display:${state.pptFloatNav ? 'inline-flex' : 'none'};right:16px;bottom:76px;">
        <button type="button" class="ppt-float-btn" id="ppt-float-prev" ${state.pptSlideIndex <= 0 ? 'disabled' : ''} title="Previous slide">&lsaquo;</button>
        <span class="ppt-float-drag" id="ppt-float-drag" title="Drag to move">&#8942;&#8942;</span>
        <button type="button" class="ppt-float-btn" id="ppt-float-next" ${state.pptSlideIndex >= slides.length - 1 ? 'disabled' : ''} title="Next slide">&rsaquo;</button>
      </div>
      <!-- Faint next-line cue preview -->
      <div class="ppt-next-preview ${nextPreviewText ? '' : 'is-empty'}" id="ppt-next-preview">${nextPreviewText ? 'NEXT: ' + escapeHtml(nextPreviewText) : ''}</div>
      <!-- PPT slide counter footer -->
      <div class="ppt-footer">
        <button type="button" class="ppt-nav-btn" id="ppt-prev-btn" ${state.pptSlideIndex <= 0 ? 'disabled' : ''} title="Previous slide">${iconChevronLeft()}</button>
        <span class="ppt-slide-counter" id="ppt-slide-counter">${state.pptSlideIndex + 1} / ${slides.length}</span>
        <button type="button" class="ppt-nav-btn" id="ppt-next-btn" ${state.pptSlideIndex >= slides.length - 1 ? 'disabled' : ''} title="Next slide">${iconChevronRight()}</button>
      </div>
      <div class="ppt-progress-track">
        <div class="ppt-progress-fill" id="ppt-progress-fill" style="width:${pct.toFixed(1)}%;"></div>
      </div>
      </div>
    </div>`;
}

function wirePptOverlayEvents(song){
  // (2026-07-13) clear PPT 5-min inactivity timer & handlers; prev: none
  if(window._pptInactivityTimer){
    clearTimeout(window._pptInactivityTimer);
    window._pptInactivityTimer = null;
  }
  if(window._pptInactivityCleanup){
    window._pptInactivityCleanup();
    window._pptInactivityCleanup = null;
  }
  if(window._pptKeyHandler){
    window.removeEventListener('keydown', window._pptKeyHandler, true);
    window._pptKeyHandler = null;
  }
  if(window._pptMouseSideDown){ window.removeEventListener('mousedown', window._pptMouseSideDown, true); window._pptMouseSideDown = null; }
  if(window._pptMouseSideBlock){ window.removeEventListener('mouseup', window._pptMouseSideBlock, true); window.removeEventListener('auxclick', window._pptMouseSideBlock, true); window._pptMouseSideBlock = null; }
  if(window._pptResizeHandler){
    window.removeEventListener('resize', window._pptResizeHandler);
    window._pptResizeHandler = null;
  }
  if(window._pptVisibilityHandler){
    document.removeEventListener('visibilitychange', window._pptVisibilityHandler);
    window._pptVisibilityHandler = null;
  }
  // (2026-07-13) sync native PPT active flag for Android mouse side buttons; prev: none
  const notifyNativePptActive = (active)=>{
    try{
      const gPlugin = window.Capacitor?.Plugins?.GoogleOneTap || (typeof window.Capacitor?.registerPlugin === 'function' ? window.Capacitor.registerPlugin('GoogleOneTap') : null);
      if(gPlugin && typeof gPlugin.setPptModeActive === 'function'){
        gPlugin.setPptModeActive({ active: !!active }).catch(()=>{});
      }
    }catch(e){}
  };
  if(state.viewerDisplayMode !== 'ppt' || !song){
    notifyNativePptActive(false);
    window.__cbpPptSideBtn = null;
    window.__cbpPptRightClick = null;
    releasePptWakeLock();
    return;
  }
  notifyNativePptActive(true);
  if(state.pptSongEnterAnim) state.pptSongEnterAnim = null;
  const overlay = document.getElementById('ppt-presentation-overlay');
  const stage = document.getElementById('ppt-slide-stage');
  const content = document.getElementById('ppt-slide-content');
  if(!overlay || !stage || !content) return;

  acquirePptWakeLock();
  // (2026-07-13) force horizontal via native lock + CSS fallback; prev: API only
  const syncPptVisualOrientation = ()=>{
    const isPortraitVp = window.innerHeight > window.innerWidth;
    const shouldVisual = state.pptOrientationLock === 'landscape' && isPortraitVp;
    state.pptVisuallyRotated = shouldVisual;
    overlay.classList.toggle('is-visual-landscape', shouldVisual);
  };
  const applyPptOrientationLock = async (mode)=>{
    state.pptOrientationLock = mode || null;
    try{
      const gPlugin = window.Capacitor?.Plugins?.GoogleOneTap || (typeof window.Capacitor?.registerPlugin === 'function' ? window.Capacitor.registerPlugin('GoogleOneTap') : null);
      if(gPlugin && typeof gPlugin.setOrientation === 'function'){
        await gPlugin.setOrientation({ mode: mode || 'auto' }).catch(()=>{});
      }
    }catch(e){}
    if(mode){
      try{ if(window.Capacitor?.Plugins?.ScreenOrientation?.lock) await window.Capacitor.Plugins.ScreenOrientation.lock({ orientation: mode }); }catch(e){}
      try{ if(window.screen?.orientation?.lock) await window.screen.orientation.lock(mode); }catch(e){}
    } else {
      try{ if(window.Capacitor?.Plugins?.ScreenOrientation?.unlock) await window.Capacitor.Plugins.ScreenOrientation.unlock(); }catch(e){}
      try{ if(window.screen?.orientation?.unlock) window.screen.orientation.unlock(); }catch(e){}
    }
    const rBtn = document.getElementById('ppt-rotate-btn');
    if(rBtn){
      rBtn.classList.toggle('is-active', !!mode);
      rBtn.title = mode
        ? ('Orientation: Locked ' + (mode === 'landscape' ? 'Horizontal' : 'Vertical') + ' (Tap to unlock)')
        : 'Orientation: Auto-rotate (Tap to lock Horizontal)';
    }
    syncPptVisualOrientation();
    if(typeof fitPptSlideText === 'function') fitPptSlideText();
    setTimeout(()=>{
      if(state.viewerDisplayMode !== 'ppt') return;
      syncPptVisualOrientation();
      if(typeof fitPptSlideText === 'function') fitPptSlideText();
    }, 180);
  };
  if(!state.pptOrientationLock){
    state.pptOrientationLock = 'landscape';
  }
  applyPptOrientationLock(state.pptOrientationLock);
  window._pptVisibilityHandler = ()=>{
    if(document.visibilityState === 'visible' && state.viewerDisplayMode === 'ppt') acquirePptWakeLock();
  };
  document.addEventListener('visibilitychange', window._pptVisibilityHandler);

  // (2026-07-13) save per-song PPT zooms, lines & slide index to DB; prev: global
  let pptSongSaveTimer = null;
  const persistSongPptState = (immediate = false)=>{
    if(isPptOnlyUser()) return;
    const idx = state.songs.findIndex(s => s.id === song.id);
    if(idx >= 0) state.songs[idx] = song;
    clearTimeout(pptSongSaveTimer);
    if(immediate){
      Store.saveSong(song).catch(()=>{});
    } else {
      pptSongSaveTimer = setTimeout(()=>{ Store.saveSong(song).catch(()=>{}); }, 300);
    }
  };

  const fitPptSlideText = ()=>{
    const availW = Math.max(120, stage.clientWidth - 20);
    const availH = Math.max(100, stage.clientHeight - 12);
    let lo = 20;
    let hi = Math.max(40, Math.min(300, Math.floor(availH * 0.85)));
    let best = lo;
    while(lo <= hi){
      const mid = (lo + hi) >> 1;
      content.style.fontSize = mid + 'px';
      if(content.scrollHeight <= availH && content.scrollWidth <= availW){
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const zoomPct = getPptZoomPercent(song, state.pptLinesPerSlide);
    content.style.fontSize = Math.max(14, Math.round(best * (zoomPct / 100))) + 'px';
  };

  const setPptZoomForCurrentMode = (nextPct)=>{
    const clamped = Math.max(40, Math.min(150, Math.round(nextPct)));
    const key = getPptDeviceBucket() + '_' + String(state.pptLinesPerSlide || 2);
    if(isPptOnlyUser()){
      const m = readAscPptMap('asc_ppt_zooms');
      m[song.id + ':' + key] = clamped;
      m['default:' + key] = clamped;
      writeAscPptMap('asc_ppt_zooms', m);
    } else {
      if(!song.pptZooms || typeof song.pptZooms !== 'object') song.pptZooms = {};
      song.pptZooms[key] = clamped;
    }
    const zoomValEl = document.getElementById('ppt-zoom-reset');
    if(zoomValEl) zoomValEl.textContent = clamped + '%';
    fitPptSlideText();
    persistSongPptState(false);
  };

  let slides = buildPptSlides(song, state.pptLinesPerSlide);
  const rebuildSectionJumpBar = ()=>{
    const bar = document.getElementById('ppt-section-jump-bar');
    if(!bar) return;
    const anchors = buildPptSectionAnchors(slides);
    const curSec = (slides[state.pptSlideIndex] && slides[state.pptSlideIndex].section) || '';
    bar.innerHTML = anchors.map(a => `<button type="button" class="ppt-section-pill ${a.label === curSec ? 'is-active' : ''}" data-ppt-slide-idx="${a.index}">${escapeHtml(a.label)}</button>`).join('');
    bar.querySelectorAll('.ppt-section-pill').forEach(pBtn => {
      pBtn.onclick = (e)=>{
        e.stopPropagation();
        pBtn.blur();
        const targetIdx = parseInt(pBtn.dataset.pptSlideIdx, 10);
        if(!isNaN(targetIdx)){
          state.pptSectionsOpen = false;
          bar.classList.add('hidden');
          if(state.pptBlanked){
            state.pptBlanked = false;
            overlay.classList.remove('is-blanked');
            const bBtn = document.getElementById('ppt-blank-btn');
            if(bBtn) bBtn.classList.remove('is-active');
          }
          state.pptSlideIndex = targetIdx;
          syncSlideView(true);
        }
      };
    });
  };

  const syncSlideView = (shouldPersist = false)=>{
    if(state.pptSlideIndex < 0) state.pptSlideIndex = 0;
    if(state.pptSlideIndex >= slides.length) state.pptSlideIndex = slides.length - 1;
    const isFinishedEnd = slides.length > 2 && state.pptSlideIndex >= slides.length - 2;
    savePptSlidePosition(song, state.pptSlideIndex, isFinishedEnd);
    // (2026-07-13) save lines per device for this song; prev: global field
    setSongPptLines(song, state.pptLinesPerSlide);
    const slide = slides[state.pptSlideIndex];
    const nextSlide = state.pptSlideIndex < slides.length - 1 ? slides[state.pptSlideIndex + 1] : null;
    const nextPreviewText = nextSlide && nextSlide.lines && nextSlide.lines[0] ? String(nextSlide.lines[0]).replace(/[​‌‍]/g, '').replace(INLINE_VOICE_TAG_RE, '$1').trim().toUpperCase() : '';
    const anchors = buildPptSectionAnchors(slides);
    const sectionEl = document.getElementById('ppt-section-badge');
    const previewEl = document.getElementById('ppt-next-preview');
    const counterEl = document.getElementById('ppt-slide-counter');
    const fillEl = document.getElementById('ppt-progress-fill');
    const prevBtn = document.getElementById('ppt-prev-btn');
    const nextBtn = document.getElementById('ppt-next-btn');

    // (2026-07-13) pure-black class for mid & end blanks + Homily subtitle & scoped Prayers/Psalm labels; prev: end blank only
    overlay.classList.toggle('is-end-blank-slide', !!(slide && (slide.isEndBlankSlide || slide.isMidBlankSlide)));
    const psalmLabelHtml = slide && slide.isPrayerResponseSlide
      ? '<div class="ppt-psalm-label">Prayers of the Faithful:</div>'
      : ((isPsalmSong(song) || (Array.isArray(song.massParts) && song.massParts.some(p => /psalm|salmo/i.test(p))) || /\b(salmo|psalm)\b/i.test(song.title || '')) && slide && !slide.isTitleSlide && !slide.isEndBlankSlide && !slide.isMidBlankSlide && !slide.isMassResponseSlide
        ? '<div class="ppt-psalm-label">Responsorial Psalm:</div>'
        : '');
    const homilySubHtml = (slide && slide.isHomilySlide)
      ? `<div class="ppt-homily-sub">${escapeHtml(slide.homilySub || getHomilyPresider())}</div>`
      : '';
    // (2026-07-13) render uppercase lyrics with start & mid-line Men/Women spans; prev: whole-line only
    content.innerHTML = psalmLabelHtml + slide.lines.map((l, idx) => {
      const v = slide.voices && slide.voices[idx];
      const tCls = (slide.isTitleSlide ? ' ppt-title-slide-line' : '') + (slide.isPriestSlide ? ' ppt-priest-line' : '');
      const html = (slide.isTitleSlide || slide.isHomilySlide)
        ? escapeHtml(String(l).toUpperCase())
        : renderInlineVoiceHtml(l, v, (chunk)=> escapeHtml(chunk.toUpperCase()), false);
      return `<div class="ppt-lyric-line${tCls}">${html}</div>`;
    }).join('') + homilySubHtml;
    if(sectionEl) sectionEl.textContent = (slide.section || '') + (anchors.length > 0 ? ' ▾' : '');
    if(previewEl){
      previewEl.textContent = nextPreviewText ? 'NEXT: ' + nextPreviewText : '';
      previewEl.classList.toggle('is-empty', !nextPreviewText);
    }
    if(counterEl) counterEl.textContent = `${state.pptSlideIndex + 1} / ${slides.length}`;
    if(fillEl) fillEl.style.width = `${(slides.length > 1 ? ((state.pptSlideIndex + 1) / slides.length) * 100 : 100).toFixed(1)}%`;
    if(prevBtn) prevBtn.disabled = state.pptSlideIndex <= 0 && !prevSong;
    if(nextBtn) nextBtn.disabled = state.pptSlideIndex >= slides.length - 1 && !nextSong;
    const fPrev = document.getElementById('ppt-float-prev');
    const fNext = document.getElementById('ppt-float-next');
    if(fPrev) fPrev.disabled = state.pptSlideIndex <= 0 && !prevSong;
    if(fNext) fNext.disabled = state.pptSlideIndex >= slides.length - 1 && !nextSong;
    rebuildSectionJumpBar();
    fitPptSlideText();
    if(shouldPersist) persistSongPptState(false);
  };
  const goToSlide = (nextIdx)=>{
    // (2026-07-13) auto-wake Blank screen on any slide navigation; prev: stayed blank
    if(state.pptBlanked) toggleBlank();
    if(nextIdx < 0 || nextIdx >= slides.length || nextIdx === state.pptSlideIndex) return;
    state.pptSlideIndex = nextIdx;
    // (2026-07-13) sync Psalm mini slide index on slide nav; prev: unsynced
    if(hasSplitResponsePanel(song)) state.psalmMiniSlideIndex = nextIdx;
    syncSlideView(true);
    resetPptInactivityTimer();
  };

  // (2026-07-13) return to first slide after 5m of inactivity; prev: none
  const resetPptInactivityTimer = ()=>{
    if(window._pptInactivityTimer){
      clearTimeout(window._pptInactivityTimer);
    }
    window._pptInactivityTimer = setTimeout(()=>{
      if(state.viewerDisplayMode === 'ppt' && state.pptSlideIndex > 0){
        goToSlide(0);
      }
    }, 5 * 60 * 1000);
  };
  resetPptInactivityTimer();
  const pptActivityEvts = ['touchstart', 'touchmove', 'pointerdown', 'keydown', 'click'];
  const onPptActivity = ()=> resetPptInactivityTimer();
  pptActivityEvts.forEach(evt => window.addEventListener(evt, onPptActivity, { passive: true }));
  window._pptInactivityCleanup = ()=>{
    pptActivityEvts.forEach(evt => window.removeEventListener(evt, onPptActivity));
  };

  const toggleBlank = ()=>{
    state.pptBlanked = !state.pptBlanked;
    overlay.classList.toggle('is-blanked', state.pptBlanked);
    const bBtn = document.getElementById('ppt-blank-btn');
    if(bBtn) bBtn.classList.toggle('is-active', state.pptBlanked);
  };

  const toggleCleanMode = ()=>{
    state.pptChromeHidden = !state.pptChromeHidden;
    if(state.pptChromeHidden) state.pptSectionsOpen = false;
    overlay.classList.toggle('is-clean-mode', state.pptChromeHidden);
    const bar = document.getElementById('ppt-section-jump-bar');
    if(bar && state.pptChromeHidden) bar.classList.add('hidden');
    fitPptSlideText();
  };

  // (2026-07-13) toggle horizontal lock via unified helper; prev: missed native
  const togglePptForceRotate = async ()=>{
    const nextLock = state.pptOrientationLock === 'landscape' ? null : 'landscape';
    await applyPptOrientationLock(nextLock);
  };

  const exitPpt = ()=>{
    const onBlackExit = !!(slides[state.pptSlideIndex] && slides[state.pptSlideIndex].isEndBlankSlide);
    const wasFinishedExit = onBlackExit || (slides.length > 2 && state.pptSlideIndex >= slides.length - 2);
    savePptSlidePosition(song, onBlackExit ? Math.max(0, slides.length - 2) : state.pptSlideIndex, wasFinishedExit);
    // (2026-07-13) persist per-device lines on exit/switch; prev: shared field
    setSongPptLines(song, state.pptLinesPerSlide);
    // (2026-07-13) persist Psalm mini slide index on exit; prev: unsynced
    if(hasSplitResponsePanel(song)) state.psalmMiniSlideIndex = state.pptSlideIndex;
    persistSongPptState(true);
    notifyNativePptActive(false);
    window.__cbpPptSideBtn = null;
    releasePptWakeLock();
    state.pptBlanked = false;
    // (2026-07-13) stamp PPT exit time for 5m logo auto-reset & reopen clean; prev: no logo timer
    try{ localStorage.setItem((isPptOnlyUser() ? 'asc_ppt_branding' : 'ui:pptBranding') + '_ts', String(Date.now())); }catch(err){}
    state.pptChromeHidden = true;
    state.pptSectionsOpen = false;
    // (2026-07-13) unlock orientation on PPT exit; prev: unlock only
    try{
      const gPlugin = window.Capacitor?.Plugins?.GoogleOneTap || (typeof window.Capacitor?.registerPlugin === 'function' ? window.Capacitor.registerPlugin('GoogleOneTap') : null);
      if(gPlugin && typeof gPlugin.setOrientation === 'function') gPlugin.setOrientation({ mode: 'auto' }).catch(()=>{});
      if(window.Capacitor?.Plugins?.ScreenOrientation?.unlock) window.Capacitor.Plugins.ScreenOrientation.unlock().catch(()=>{});
      if(screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    }catch(e){}
    state.pptOrientationLock = null;
    state.pptVisuallyRotated = false;
    overlay.classList.remove('is-visual-landscape');
    const rotBtn = document.getElementById('ppt-rotate-btn');
    if(rotBtn) rotBtn.classList.remove('is-active');
    if(window._pptOrientationHandler){
      window.removeEventListener('orientationchange', window._pptOrientationHandler);
      if(window.screen && window.screen.orientation){
        window.screen.orientation.removeEventListener('change', window._pptOrientationHandler);
      }
      window._pptOrientationHandler = null;
    }
    if(window._pptKeyHandler){
      window.removeEventListener('keydown', window._pptKeyHandler, true);
      window._pptKeyHandler = null;
    }
    if(window._pptMouseSideDown){ window.removeEventListener('mousedown', window._pptMouseSideDown, true); window._pptMouseSideDown = null; }
  if(window._pptMouseSideBlock){ window.removeEventListener('mouseup', window._pptMouseSideBlock, true); window.removeEventListener('auxclick', window._pptMouseSideBlock, true); window._pptMouseSideBlock = null; }
    if(window._pptResizeHandler){
      window.removeEventListener('resize', window._pptResizeHandler);
      window._pptResizeHandler = null;
    }
    if(window._pptVisibilityHandler){
      document.removeEventListener('visibilitychange', window._pptVisibilityHandler);
      window._pptVisibilityHandler = null;
    }
    // (2026-07-13) clear PPT inactivity timer & cleanup on exit; prev: none
    if(window._pptInactivityTimer){
      clearTimeout(window._pptInactivityTimer);
      window._pptInactivityTimer = null;
    }
    if(window._pptInactivityCleanup){
      window._pptInactivityCleanup();
      window._pptInactivityCleanup = null;
    }
    // (2026-07-13) exit PPT to lyrics-only viewer for allseasonschoir; prev: exited to list
    if(isPptOnlyUser()){
      state.viewerDisplayMode = 'lyrics';
      state.showStickyPiano = false;
      renderViewer();
      return;
    }
    // (2026-07-13) exit PPT from virtual Mass cue cleanly to nearest real song or list; prev: empty viewer
    if(song && song.isVirtualMassCue){
      const realList = getViewerSongList();
      if(realList.length > 0){
        state.currentId = realList[0].id;
        state.viewerDisplayMode = state.pptReturnMode || 'chords';
        renderViewer();
      } else {
        state.viewerDisplayMode = 'chords';
        state.view = 'list';
        renderListView();
      }
      return;
    }
    state.viewerDisplayMode = state.pptReturnMode || 'chords';
    renderViewer();
  };

  const songList = getPptSongList();
  const currentIndex = songList.findIndex(s => s.id === song.id);
  const prevSong = currentIndex > 0 ? songList[currentIndex - 1] : null;
  const nextSong = currentIndex >= 0 && currentIndex < songList.length - 1 ? songList[currentIndex + 1] : null;
  // (2026-07-13) resume target song slide within 5-min timer on song switch; prev: forced slide 0
  const switchPptSong = (targetSong, targetSlide = -1, dir = null)=>{
    if(!targetSong) return;
    // (2026-07-13) mark finished on last lyric or black slide (10s reset window); prev: black slide only
    const onBlack = !!(slides[state.pptSlideIndex] && slides[state.pptSlideIndex].isEndBlankSlide);
    const wasFinished = onBlack || (slides.length > 2 && state.pptSlideIndex >= slides.length - 2);
    const leaveIdx = onBlack ? Math.max(0, slides.length - 2) : state.pptSlideIndex;
    savePptSlidePosition(song, leaveIdx, wasFinished);
    setSongPptLines(song, state.pptLinesPerSlide);
    persistSongPptState(true);
    // (2026-07-13) auto-wake Blank screen when switching songs; prev: stayed blank
    state.pptBlanked = false;
    state.pptSectionsOpen = false;
    state.pptKeepOpenOnSwitch = true;
    state.pptSongEnterAnim = dir || (prevSong && targetSong.id === prevSong.id ? 'prev' : (nextSong && targetSong.id === nextSong.id ? 'next' : null));
    state.pptPendingSlideTarget = (typeof targetSlide === 'number' && targetSlide >= 0) ? targetSlide : -1;
    state.pptSlideIndex = state.pptPendingSlideTarget >= 0 ? state.pptPendingSlideTarget : getFreshPptSlideIndex(targetSong);
    state.currentId = targetSong.id;
    state.selectedViewerMassPart = null;
    state.cueKeyIdx = null;
    renderViewer();
  };
  const prevSongBtn = document.getElementById('ppt-prev-song');
  if(prevSongBtn && prevSong) prevSongBtn.onclick = (e)=>{ e.stopPropagation(); prevSongBtn.blur(); switchPptSong(prevSong, -1, 'prev'); };
  const nextSongBtn = document.getElementById('ppt-next-song');
  if(nextSongBtn && nextSong) nextSongBtn.onclick = (e)=>{ e.stopPropagation(); nextSongBtn.blur(); switchPptSong(nextSong, -1, 'next'); };

  const metaBtn = document.getElementById('ppt-song-meta-btn');
  if(metaBtn){
    metaBtn.onclick = (e)=>{
      e.stopPropagation();
      metaBtn.blur();
      const anchors = buildPptSectionAnchors(slides);
      if(anchors.length === 0) return;
      state.pptSectionsOpen = !state.pptSectionsOpen;
      const bar = document.getElementById('ppt-section-jump-bar');
      if(bar) bar.classList.toggle('hidden', !state.pptSectionsOpen);
      fitPptSlideText();
    };
  }
  rebuildSectionJumpBar();

  fitPptSlideText();
  window._pptResizeHandler = ()=>{ syncPptVisualOrientation(); fitPptSlideText(); };
  window.addEventListener('resize', window._pptResizeHandler);
  // (2026-07-13) sync visual rotation on orientation change; prev: fit text only
  window._pptOrientationHandler = ()=>{ setTimeout(()=>{ syncPptVisualOrientation(); fitPptSlideText(); }, 80); };
  window.addEventListener('orientationchange', window._pptOrientationHandler);
  if(window.screen && window.screen.orientation){
    window.screen.orientation.addEventListener('change', window._pptOrientationHandler);
  }
  if(document.fonts && document.fonts.ready){
    document.fonts.ready.then(()=>{ if(state.viewerDisplayMode === 'ppt') fitPptSlideText(); }).catch(()=>{});
  }

  const zoomDownBtn = document.getElementById('ppt-zoom-down');
  if(zoomDownBtn) zoomDownBtn.onclick = (e)=>{ e.stopPropagation(); zoomDownBtn.blur(); setPptZoomForCurrentMode(getPptZoomPercent(song, state.pptLinesPerSlide) - 5); };
  const zoomUpBtn = document.getElementById('ppt-zoom-up');
  if(zoomUpBtn) zoomUpBtn.onclick = (e)=>{ e.stopPropagation(); zoomUpBtn.blur(); setPptZoomForCurrentMode(getPptZoomPercent(song, state.pptLinesPerSlide) + 5); };
  const zoomResetBtn = document.getElementById('ppt-zoom-reset');
  if(zoomResetBtn) zoomResetBtn.onclick = (e)=>{ e.stopPropagation(); zoomResetBtn.blur(); setPptZoomForCurrentMode(getDefaultPptZoom(state.pptLinesPerSlide)); };

  const linesPicker = document.getElementById('ppt-lines-picker');
  if(linesPicker){
    linesPicker.querySelectorAll('.ppt-lines-btn').forEach(btn => {
      btn.onclick = (e)=>{
        e.stopPropagation();
        btn.blur();
        const n = parseInt(btn.dataset.pptLines, 10);
        if(!(n >= 1 && n <= 4) || n === state.pptLinesPerSlide) return;
        state.pptLinesPerSlide = n;
        overlay.setAttribute('data-ppt-lines', String(n));
        linesPicker.querySelectorAll('.ppt-lines-btn').forEach(b => {
          b.classList.toggle('is-active', parseInt(b.dataset.pptLines, 10) === n);
        });
        const zoomValEl = document.getElementById('ppt-zoom-reset');
        if(zoomValEl) zoomValEl.textContent = getPptZoomPercent(song, n) + '%';
        slides = buildPptSlides(song, n);
        state.pptSlideIndex = Math.min(state.pptSlideIndex, slides.length - 1);
        syncSlideView(true);
      };
    });
  }

  // (2026-07-13) switch between saved Psalm slots in PPT via pills or swipe; prev: viewer only
  const getSavedPptPsalmIndices = ()=>{
    if(!hasSplitResponsePanel(song)) return [];
    return getPsalmSlots(song).map((txt, idx) => ({ idx, text: String(txt || '').trim() })).filter(x => x.text.length > 0).map(x => x.idx);
  };
  const switchPptPsalmSlot = (targetSlotIdx)=>{
    const saved = getSavedPptPsalmIndices();
    if(!saved.includes(targetSlotIdx) || targetSlotIdx === state.psalmActiveSlot) return false;
    state.psalmActiveSlot = targetSlotIdx;
    state.psalmMiniSlideIndex = 0;
    slides = buildPptSlides(song, state.pptLinesPerSlide);
    // (2026-07-13) jump directly to Psalm/Prayer lyrics when switching P1-P10 or R1-R10 in PPT; prev: slide 0
    if(isPrayersOfFaithfulSong(song)){
      const prIdx = slides.findIndex(sl => sl && sl.isPrayerResponseSlide);
      state.pptSlideIndex = prIdx >= 0 ? prIdx : 0;
    } else {
      const psIdx = slides.findIndex(sl => sl && !sl.isMassResponseSlide && !sl.isMidBlankSlide && !sl.isEndBlankSlide);
      state.pptSlideIndex = psIdx >= 0 ? psIdx : 0;
    }
    const pPicker = document.getElementById('ppt-psalm-picker');
    if(pPicker){
      pPicker.querySelectorAll('[data-ppt-psalm-slot]').forEach(b => {
        b.classList.toggle('is-active', parseInt(b.dataset.pptPsalmSlot, 10) === targetSlotIdx);
      });
    }
    if(state.pptBlanked) toggleBlank();
    syncSlideView(false);
    showPptSpeedHud('Psalm ' + (targetSlotIdx + 1));
    return true;
  };
  const stepPptPsalmSlot = (dir)=>{
    const saved = getSavedPptPsalmIndices();
    if(saved.length < 2) return false;
    const pos = saved.indexOf(state.psalmActiveSlot);
    const nextPos = pos + dir;
    if(nextPos < 0 || nextPos >= saved.length) return false;
    return switchPptPsalmSlot(saved[nextPos]);
  };
  // (2026-07-13) step seamlessly across slides, saved Psalms & prev/next songs/cues; prev: stopped at song ends
  const pptStepSlide = (dir, allowSongBoundary = true)=>{
    if(dir > 0){
      const saved = getSavedPptPsalmIndices();
      const hasNextPsalm = saved.length > 1 && saved.indexOf(state.psalmActiveSlot) < saved.length - 1;
      const nextIsEndBlank = !!(slides[state.pptSlideIndex + 1] && slides[state.pptSlideIndex + 1].isEndBlankSlide);
      if(hasNextPsalm && (nextIsEndBlank || state.pptSlideIndex >= slides.length - 1)){
        stepPptPsalmSlot(1);
        return;
      }
      if(allowSongBoundary && nextSong && ((slides[state.pptSlideIndex] && slides[state.pptSlideIndex].isEndBlankSlide) || state.pptSlideIndex >= slides.length - 1)){
        switchPptSong(nextSong, 0, 'next');
        return;
      }
      if(state.pptSlideIndex < slides.length - 1) goToSlide(state.pptSlideIndex + 1);
    } else if(dir < 0){
      if(state.pptSlideIndex > 0){
        goToSlide(state.pptSlideIndex - 1);
      } else if(!stepPptPsalmSlot(-1) && allowSongBoundary && prevSong){
        const prevSlides = buildPptSlides(prevSong, getSongPptLines(prevSong));
        switchPptSong(prevSong, Math.max(0, prevSlides.length - 1), 'prev');
      }
    }
  };
  const pptPsalmPicker = document.getElementById('ppt-psalm-picker');
  if(pptPsalmPicker){
    pptPsalmPicker.querySelectorAll('[data-ppt-psalm-slot]').forEach(btn => {
      btn.onclick = (e)=>{
        e.stopPropagation();
        btn.blur();
        const slotIdx = parseInt(btn.dataset.pptPsalmSlot, 10);
        if(!isNaN(slotIdx)) switchPptPsalmSlot(slotIdx);
      };
    });
  }
  const blankBtn = document.getElementById('ppt-blank-btn');
  // (2026-07-13) hide controls when pressing PPT blank button; prev: controls stayed visible
  if(blankBtn) blankBtn.onclick = (e)=>{ e.stopPropagation(); blankBtn.blur(); const turningOn = !state.pptBlanked; toggleBlank(); if(turningOn && !state.pptChromeHidden) toggleCleanMode(); };
  // (2026-07-13) sync Logo topbar button & Rear thumb + Middle click toggle; prev: Video button
  const togglePptBrandingShortcut = ()=>{
    state.pptBranding = !state.pptBranding;
    const k = isPptOnlyUser() ? 'asc_ppt_branding' : 'ui:pptBranding';
    try{ localStorage.setItem(k, state.pptBranding ? '1' : '0'); localStorage.setItem(k + '_ts', String(Date.now())); }catch(err){}
    overlay.classList.toggle('has-ppt-branding', state.pptBranding);
    const bBtn = document.getElementById('ppt-brand-toggle');
    if(bBtn) bBtn.classList.toggle('is-active', state.pptBranding);
    fitPptSlideText();
  };
  // (2026-07-13) wire live Bisaya/English language switch inside PPT topbar; prev: none
  const pptLangBtn = document.getElementById('ppt-lang-toggle');
  if(pptLangBtn) pptLangBtn.onclick = (e)=>{
    e.stopPropagation(); pptLangBtn.blur();
    const nextLang = getMassLang() === 'english' ? 'bisaya' : 'english';
    setMassLang(nextLang);
    pptLangBtn.textContent = nextLang === 'english' ? 'ENG' : 'BIS';
    slides = buildPptSlides(song, state.pptLinesPerSlide);
    if(state.pptSlideIndex >= slides.length) state.pptSlideIndex = Math.max(0, slides.length - 1);
    syncSlideView(false);
    showPptSpeedHud('Mass: ' + (nextLang === 'english' ? 'English' : 'Bisaya'));
  };
  const brandToggleBtn = document.getElementById('ppt-brand-toggle');
  if(brandToggleBtn) brandToggleBtn.onclick = (e)=>{
    e.stopPropagation(); brandToggleBtn.blur();
    togglePptBrandingShortcut();
  };
  // (2026-07-13) wire force rotate button; prev: fullscreen button
  const rotBtn = document.getElementById('ppt-rotate-btn');
  if(rotBtn) rotBtn.onclick = (e)=>{ e.stopPropagation(); rotBtn.blur(); togglePptForceRotate(); };

  // (2026-07-13) cycle Dark/Navy/Light PPT themes; prev: 2-state toggle
  const themeBtn = document.getElementById('ppt-theme-toggle');
  if(themeBtn){
    themeBtn.onclick = (e)=>{
      e.stopPropagation();
      themeBtn.blur();
      state.pptTheme = getNextPptTheme(state.pptTheme);
      try{ localStorage.setItem('cbp_ppt_theme', state.pptTheme); }catch(err){}
      overlay.setAttribute('data-ppt-theme', state.pptTheme);
      const nextT = getNextPptTheme(state.pptTheme);
      themeBtn.title = `Switch to ${getPptThemeLabel(nextT)} Theme`;
      themeBtn.innerHTML = pptThemeIcon(nextT);
    };
  }
  const exitBtn = document.getElementById('ppt-exit-btn');
  if(exitBtn) exitBtn.onclick = (e)=>{ e.stopPropagation(); exitBtn.blur(); stopPptAutoNext(); exitPpt(); };

  // (2026-07-13) wire PPT Auto-Next smart per-line timer; prev: none
  // (2026-07-13) load per-song per-device PPT Auto-Next speed; prev: global speed
  state.pptAutoSecPerLine = getSongPptAutoSpeed(song);
  let pptAutoTimer = null;
  let pptSpeedHudTimer = null;
  const formatAutoSec = (v)=>{ const r = Math.round((v || 4) * 2) / 2; return (r % 1 === 0 ? String(r) : r.toFixed(1)) + 's'; };
  const showPptSpeedHud = (label)=>{
    const hud = document.getElementById('ppt-speed-hud');
    if(!hud) return;
    // (2026-07-13) boost readability only for Auto/speed timer HUD; prev: all HUDs equally dim
    hud.classList.toggle('is-auto-hud', /^(Auto:|\d+(?:\.\d+)?s$)/i.test(String(label || '').trim()));
    hud.textContent = label;
    hud.classList.add('is-visible');
    clearTimeout(pptSpeedHudTimer);
    pptSpeedHudTimer = setTimeout(()=>{ hud.classList.remove('is-visible'); }, 1100);
  };
  const syncPptAutoUi = ()=>{
    const grp = document.getElementById('ppt-auto-group');
    const tBtn = document.getElementById('ppt-auto-toggle');
    const valEl = document.getElementById('ppt-auto-sec-val');
    if(grp) grp.classList.toggle('is-running', !!state.pptAutoNext);
    if(overlay) overlay.classList.toggle('is-auto-running', !!state.pptAutoNext);
    if(tBtn){
      tBtn.classList.toggle('is-active', !!state.pptAutoNext);
      tBtn.title = state.pptAutoNext ? 'Stop Auto-Next' : 'Start Auto-Next';
      tBtn.innerHTML = state.pptAutoNext
        ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>'
        : '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>';
    }
    if(valEl) valEl.textContent = formatAutoSec(state.pptAutoSecPerLine || 4);
  };
  const stopPptAutoNext = ()=>{
    state.pptAutoNext = false;
    if(pptAutoTimer){ clearTimeout(pptAutoTimer); pptAutoTimer = null; }
    syncPptAutoUi();
  };
  const schedulePptAutoNext = ()=>{
    if(pptAutoTimer){ clearTimeout(pptAutoTimer); pptAutoTimer = null; }
    if(!state.pptAutoNext || state.viewerDisplayMode !== 'ppt') return;
    if(state.pptSlideIndex >= slides.length - 1){
      stopPptAutoNext();
      showToast('Auto-Next finished (last slide)');
      return;
    }
    const cur = slides[state.pptSlideIndex] || { lines: [''] };
    const lineCount = cur.isTitleSlide ? 1 : Math.max(1, (cur.lines || []).length);
    const delayMs = Math.max(2500, Math.round(lineCount * (state.pptAutoSecPerLine || 4) * 1000));
    pptAutoTimer = setTimeout(()=>{
      pptAutoTimer = null;
      if(!state.pptAutoNext || state.viewerDisplayMode !== 'ppt') return;
      if(state.pptSlideIndex < slides.length - 1){
        goToSlide(state.pptSlideIndex + 1);
        schedulePptAutoNext();
      } else {
        stopPptAutoNext();
        showToast('Auto-Next finished (last slide)');
      }
    }, delayMs);
  };
  const autoToggleBtn = document.getElementById('ppt-auto-toggle');
  if(autoToggleBtn) autoToggleBtn.onclick = (e)=>{
    e.stopPropagation();
    if(state.pptAutoNext){ stopPptAutoNext(); }
    else {
      state.pptAutoNext = true;
      syncPptAutoUi();
      schedulePptAutoNext();
    }
  };
  // (2026-07-13) adjust Auto-Next speed in 0.5s increments with HUD; prev: 1s int
  const adjustPptAutoSpeed = (delta)=>{
    const next = setSongPptAutoSpeed(song, (state.pptAutoSecPerLine || 4) + delta);
    state.pptAutoSecPerLine = next;
    syncPptAutoUi();
    showPptSpeedHud(formatAutoSec(next));
    persistSongPptState(false);
    if(state.pptAutoNext) schedulePptAutoNext();
  };
  const autoMinusBtn = document.getElementById('ppt-auto-minus');
  if(autoMinusBtn) autoMinusBtn.onclick = (e)=>{ e.stopPropagation(); adjustPptAutoSpeed(-0.5); };
  const autoPlusBtn = document.getElementById('ppt-auto-plus');
  if(autoPlusBtn) autoPlusBtn.onclick = (e)=>{ e.stopPropagation(); adjustPptAutoSpeed(0.5); };
  syncPptAutoUi();
  if(state.pptAutoNext) schedulePptAutoNext();

  // (2026-07-13) wire draggable Messenger-style floating PPT Prev/Next pill; prev: none
  const floatToggleBtn = document.getElementById('ppt-float-toggle');
  const floatNavEl = document.getElementById('ppt-float-nav');
  // (2026-07-13) allow float pill flush to screen edges/corners (4px inset); prev: 60px top/14px side
  const applySavedFloatPos = ()=>{
    if(!floatNavEl) return;
    try{
      const saved = JSON.parse(localStorage.getItem('ui:pptFloatPos') || 'null');
      if(saved && typeof saved.topPct === 'number'){
        const ovH = overlay.clientHeight || window.innerHeight || 400;
        const h = floatNavEl.offsetHeight || 56;
        const maxTop = Math.max(4, ovH - h - 4);
        const topPx = Math.max(4, Math.min(maxTop, Math.round((saved.topPct / 100) * ovH)));
        floatNavEl.style.top = topPx + 'px';
        floatNavEl.style.bottom = 'auto';
        if(saved.side === 'left'){ floatNavEl.style.left = '4px'; floatNavEl.style.right = 'auto'; }
        else { floatNavEl.style.right = '4px'; floatNavEl.style.left = 'auto'; }
      }
    }catch(e){}
  };
  applySavedFloatPos();
  if(floatToggleBtn) floatToggleBtn.onclick = (e)=>{
    e.stopPropagation();
    state.pptFloatNav = !state.pptFloatNav;
    try{ localStorage.setItem('ui:pptFloatNav', state.pptFloatNav ? '1' : '0'); }catch(err){}
    floatToggleBtn.classList.toggle('is-active', !!state.pptFloatNav);
    if(floatNavEl){
      floatNavEl.style.display = state.pptFloatNav ? 'inline-flex' : 'none';
      if(state.pptFloatNav) applySavedFloatPos();
    }
  };
  const floatPrevBtn = document.getElementById('ppt-float-prev');
  const floatNextBtn = document.getElementById('ppt-float-next');
  if(floatPrevBtn) floatPrevBtn.onclick = (e)=>{ e.stopPropagation(); goToSlide(state.pptSlideIndex - 1); if(state.pptAutoNext) schedulePptAutoNext(); };
  if(floatNextBtn) floatNextBtn.onclick = (e)=>{ e.stopPropagation(); goToSlide(state.pptSlideIndex + 1); if(state.pptAutoNext) schedulePptAutoNext(); };
  // (2026-07-13) wireless-mouse PPT remote on float pill (left=next, right=prev, drag safe); prev: drag only
  if(floatNavEl){
    let fDragging = false, fMoved = false, fStartX = 0, fStartY = 0, fOrigLeft = 0, fOrigTop = 0;
    floatNavEl.addEventListener('pointerdown', (e)=>{
      if(e.button === 2) return;
      if(e.target.closest('.ppt-float-btn')) return;
      e.stopPropagation();
      fDragging = true;
      fMoved = false;
      const rect = floatNavEl.getBoundingClientRect();
      const ovRect = overlay.getBoundingClientRect();
      fStartX = e.clientX; fStartY = e.clientY;
      fOrigLeft = rect.left - ovRect.left;
      fOrigTop = rect.top - ovRect.top;
      try{ floatNavEl.setPointerCapture(e.pointerId); }catch(err){}
    });
    floatNavEl.addEventListener('pointermove', (e)=>{
      if(!fDragging) return;
      e.stopPropagation();
      const dx = e.clientX - fStartX, dy = e.clientY - fStartY;
      if(!fMoved && Math.hypot(dx, dy) < 6) return;
      if(!fMoved){
        fMoved = true;
        floatNavEl.classList.add('is-dragging');
        floatNavEl.style.left = fOrigLeft + 'px';
        floatNavEl.style.top = fOrigTop + 'px';
        floatNavEl.style.right = 'auto';
        floatNavEl.style.bottom = 'auto';
      }
      const ovW = overlay.clientWidth || window.innerWidth || 600;
      const ovH = overlay.clientHeight || window.innerHeight || 400;
      const w = floatNavEl.offsetWidth || 130;
      const h = floatNavEl.offsetHeight || 56;
      const nx = Math.max(4, Math.min(ovW - w - 4, fOrigLeft + dx));
      const ny = Math.max(4, Math.min(ovH - h - 4, fOrigTop + dy));
      floatNavEl.style.left = nx + 'px';
      floatNavEl.style.top = ny + 'px';
    });
    const endFloatDrag = (e)=>{
      if(!fDragging) return;
      fDragging = false;
      floatNavEl.classList.remove('is-dragging');
      if(!fMoved){
        if(e && e.type === 'pointerup' && e.button === 0 && !e.target.closest('.ppt-float-btn')){
          e.stopPropagation();
          goToSlide(state.pptSlideIndex + 1);
          if(state.pptAutoNext) schedulePptAutoNext();
        }
        return;
      }
      const ovW = overlay.clientWidth || window.innerWidth || 600;
      const ovH = overlay.clientHeight || window.innerHeight || 400;
      const w = floatNavEl.offsetWidth || 130;
      const curLeft = parseFloat(floatNavEl.style.left) || 0;
      const curTop = parseFloat(floatNavEl.style.top) || 4;
      const snapSide = (curLeft + w / 2) < (ovW / 2) ? 'left' : 'right';
      const snappedLeft = snapSide === 'left' ? 4 : Math.max(4, ovW - w - 4);
      floatNavEl.style.left = snappedLeft + 'px';
      try{ localStorage.setItem('ui:pptFloatPos', JSON.stringify({ side: snapSide, topPct: Math.round((curTop / Math.max(1, ovH)) * 100) })); }catch(err){}
      setTimeout(()=>{ fMoved = false; }, 60);
    };
    floatNavEl.addEventListener('pointerup', endFloatDrag);
    floatNavEl.addEventListener('pointercancel', endFloatDrag);
    floatNavEl.addEventListener('contextmenu', (e)=>{
      e.preventDefault();
      e.stopPropagation();
      if(fMoved || e.target.closest('.ppt-float-btn')) return;
      goToSlide(state.pptSlideIndex - 1);
      if(state.pptAutoNext) schedulePptAutoNext();
    });
    // (2026-07-13) isolate floating pill touch/click events from PPT overlay swipes; prev: bubbled
    ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'click'].forEach(evName => {
      floatNavEl.addEventListener(evName, (e)=>{ e.stopPropagation(); }, { passive: true });
    });
  }
  const prevBtn = document.getElementById('ppt-prev-btn');
  if(prevBtn) prevBtn.onclick = (e)=>{ e.stopPropagation(); prevBtn.blur(); goToSlide(state.pptSlideIndex - 1); };
  const nextBtn = document.getElementById('ppt-next-btn');
  if(nextBtn) nextBtn.onclick = (e)=>{ e.stopPropagation(); nextBtn.blur(); goToSlide(state.pptSlideIndex + 1); };

  // (2026-07-13) instant touch interaction for PPT buttons; prev: click only
  const topbarEl = overlay.querySelector('.ppt-topbar');
  if(topbarEl){
    topbarEl.addEventListener('pointerdown', (e)=>{
      const btn = e.target && e.target.closest('button');
      if(btn) btn.classList.add('is-touch-active');
    }, { passive: true });
    const clearTouchState = ()=>{
      topbarEl.querySelectorAll('.is-touch-active').forEach(b => b.classList.remove('is-touch-active'));
    };
    topbarEl.addEventListener('pointerup', clearTouchState, { passive: true });
    topbarEl.addEventListener('pointercancel', clearTouchState, { passive: true });
    topbarEl.addEventListener('pointerleave', clearTouchState, { passive: true });
  }

  // (2026-07-13) add 5%-step pinch zoom + swipe gestures in PPT; prev: swipe only
  let startX = 0, startY = 0, deltaX = 0, isSwiping = false, swipedRecently = false;
  let isPinching = false, pinchStartDist = 0, pinchStartZoom = 100, lastPinchZoom = 100;
  const markSwiped = ()=>{
    swipedRecently = true;
    setTimeout(()=>{ swipedRecently = false; }, 320);
  };

  // (2026-07-13) touch-only 550ms long-press toggles Blank ON/OFF (not mouse); prev: none
  let touchBlankHoldTimer = null;
  let touchBlankHoldFired = false;
  const cancelTouchBlankHold = ()=>{
    if(touchBlankHoldTimer){ clearTimeout(touchBlankHoldTimer); touchBlankHoldTimer = null; }
  };
  // (2026-07-13) ignore floating chat-head pill in PPT swipe touchstart; prev: button only
  overlay.addEventListener('touchstart', (e)=>{
    if(e.target && e.target.closest('button, .ppt-float-nav')) return;
    if(e.touches && e.touches.length === 2){
      cancelTouchBlankHold();
      e.stopPropagation();
      isSwiping = false;
      isPinching = true;
      const t0 = e.touches[0], t1 = e.touches[1];
      pinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      pinchStartZoom = getPptZoomPercent(song, state.pptLinesPerSlide);
      lastPinchZoom = pinchStartZoom;
      return;
    }
    if(!e.touches || e.touches.length !== 1) return;
    e.stopPropagation();
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    deltaX = 0;
    isSwiping = true;
    isVerticalDismiss = false;
    touchBlankHoldFired = false;
    cancelTouchBlankHold();
    touchBlankHoldTimer = setTimeout(()=>{
      touchBlankHoldTimer = null;
      touchBlankHoldFired = true;
      isSwiping = false;
      markSwiped();
      togglePptMouseBlank();
    }, 550);
    if(pptInnerEl){
      pptInnerEl.style.transition = 'none';
    }
  }, { passive: true });

  // (2026-07-13) longer swipe-down travel + fade-out exit animation; prev: instant 140px
  const pptInnerEl = overlay.querySelector('.ppt-inner-container');
  let isVerticalDismiss = false;
  let isDismissExiting = false;
  // (2026-07-13) scale swipe-down travel to mobile landscape height; prev: 195px min
  const getPptDismissThreshold = ()=>{
    const h = overlay.clientHeight || window.innerHeight || 500;
    return Math.min(230, Math.max(145, Math.round(h * 0.42)));
  };
  // (2026-07-13) deliberate long horizontal swipe switches songs in folder; prev: 35px edge only
  const pptSongSwipePill = document.getElementById('ppt-song-swipe-pill');
  const getPptSongSwipeThreshold = ()=>{
    const span = state.pptVisuallyRotated ? (overlay.clientHeight || window.innerHeight || 600) : (overlay.clientWidth || window.innerWidth || 600);
    return Math.max(150, Math.round(span * 0.36));
  };
  const hidePptSongSwipeVisual = ()=>{
    if(pptSongSwipePill) pptSongSwipePill.style.display = 'none';
    if(pptInnerEl && !isDismissExiting){
      pptInnerEl.style.transition = 'transform 180ms ease-out, opacity 180ms ease-out';
      pptInnerEl.style.transform = '';
      pptInnerEl.style.opacity = '';
    }
  };
  const resetPptDismissVisual = ()=>{
    hidePptSongSwipeVisual();
  };

  overlay.addEventListener('touchmove', (e)=>{
    if(isDismissExiting) return;
    if(isPinching && e.touches && e.touches.length === 2){
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
      const t0 = e.touches[0], t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const ratio = dist / Math.max(10, pinchStartDist);
      const snapped = Math.max(40, Math.min(150, Math.round((pinchStartZoom * ratio) / 5) * 5));
      if(snapped !== lastPinchZoom){
        lastPinchZoom = snapped;
        setPptZoomForCurrentMode(snapped);
      }
      return;
    }
    if(!isSwiping || !e.touches || e.touches.length !== 1) return;
    e.stopPropagation();
    // (2026-07-13) remap swipe axes when visually rotated 90deg; prev: raw axes
    const rawDx = e.touches[0].clientX - startX;
    const rawDy = e.touches[0].clientY - startY;
    if(Math.hypot(rawDx, rawDy) > 12) cancelTouchBlankHold();
    const dx = state.pptVisuallyRotated ? rawDy : rawDx;
    const dy = state.pptVisuallyRotated ? -rawDx : rawDy;
    if(!isVerticalDismiss && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6){
      deltaX = dx;
      if(e.cancelable) e.preventDefault();
      const songThreshold = getPptSongSwipeThreshold();
      const targetSong = dx < 0 ? nextSong : prevSong;
      if(Math.abs(dx) >= 85 && targetSong){
        const ready = Math.abs(dx) >= songThreshold;
        if(pptSongSwipePill){
          const dirLabel = dx < 0 ? 'Next' : 'Prev';
          const title = cleanSongTitleForDisplay(targetSong.title);
          pptSongSwipePill.textContent = ready
            ? (dx < 0 ? ('Release: ' + title + ' →') : ('← Release: ' + title))
            : ('Swipe further for ' + dirLabel + ': ' + title);
          pptSongSwipePill.style.display = 'block';
          pptSongSwipePill.style.borderColor = ready ? 'var(--accent)' : 'rgba(255,255,255,0.22)';
          pptSongSwipePill.style.color = ready ? 'var(--accent)' : '#e5e7eb';
        }
        if(pptInnerEl){
          pptInnerEl.style.transition = 'none';
          pptInnerEl.style.transform = 'translate3d(' + Math.round(dx * 0.22) + 'px,0,0)';
        }
      } else if(pptSongSwipePill && pptSongSwipePill.style.display !== 'none'){
        hidePptSongSwipeVisual();
      }
    } else if(dy > 28 && dy > Math.abs(dx) * 1.8){
      isVerticalDismiss = true;
      if(e.cancelable) e.preventDefault();
      if(pptInnerEl){
        const threshold = getPptDismissThreshold();
        const dragY = Math.max(0, dy - 28);
        const progress = Math.min(1, dragY / threshold);
        pptInnerEl.style.transition = 'none';
        pptInnerEl.style.transform = 'translate3d(0,' + Math.round(dragY * 0.65) + 'px,0)';
        pptInnerEl.style.opacity = String(Math.max(0.22, 1 - progress * 0.72));
      }
    } else if(isVerticalDismiss && pptInnerEl){
      if(e.cancelable) e.preventDefault();
      const dragY = Math.max(0, dy - 28);
      const progress = Math.min(1, dragY / getPptDismissThreshold());
      pptInnerEl.style.transform = 'translate3d(0,' + Math.round(dragY * 0.65) + 'px,0)';
      pptInnerEl.style.opacity = String(Math.max(0.22, 1 - progress * 0.72));
    }
  }, { passive: false });

  overlay.addEventListener('touchcancel', ()=>{
    cancelTouchBlankHold();
    touchBlankHoldFired = false;
    isSwiping = false;
    if(isVerticalDismiss){
      isVerticalDismiss = false;
      resetPptDismissVisual();
    }
  }, { passive: true });

  overlay.addEventListener('touchend', (e)=>{
    cancelTouchBlankHold();
    if(touchBlankHoldFired){
      touchBlankHoldFired = false;
      markSwiped();
      return;
    }
    if(isDismissExiting) return;
    if(isPinching){
      e.stopPropagation();
      if(!e.touches || e.touches.length < 2){
        isPinching = false;
        markSwiped();
      }
      return;
    }
    if(!isSwiping) return;
    e.stopPropagation();
    isSwiping = false;
    const endX = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientX : (startX + deltaX);
    const endY = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientY : startY;
    // (2026-07-13) remap touchend swipe axes for rotated overlay; prev: raw axes
    const rawFinalDx = endX - startX;
    const rawFinalDy = endY - startY;
    const finalDx = state.pptVisuallyRotated ? rawFinalDy : rawFinalDx;
    const finalDy = state.pptVisuallyRotated ? -rawFinalDx : rawFinalDy;
    const dismissThreshold = getPptDismissThreshold();
    // (2026-07-13) deliberate long swipe-down with fade-out exits PPT; prev: 140px instant
    if(isVerticalDismiss && finalDy >= dismissThreshold && finalDy > Math.abs(finalDx) * 2.2){
      isVerticalDismiss = false;
      isDismissExiting = true;
      markSwiped();
      if(pptInnerEl){
        const exitShift = Math.round((overlay.clientHeight || 500) * 0.42);
        pptInnerEl.style.transition = 'transform 190ms ease-out, opacity 190ms ease-out';
        pptInnerEl.style.transform = 'translate3d(0,' + exitShift + 'px,0)';
        pptInnerEl.style.opacity = '0';
      }
      overlay.classList.add('is-swipe-exiting');
      setTimeout(()=>{ exitPpt(); }, 190);
      deltaX = 0;
      return;
    }
    if(isVerticalDismiss){
      isVerticalDismiss = false;
      markSwiped();
      resetPptDismissVisual();
      deltaX = 0;
      return;
    }
    const songSwipeThreshold = getPptSongSwipeThreshold();
    hidePptSongSwipeVisual();
    // (2026-07-13) long horizontal swipe changes song in folder; short swipe changes slide; prev: 35px
    if(Math.abs(finalDx) >= songSwipeThreshold && Math.abs(finalDx) > Math.abs(finalDy) * 1.6){
      markSwiped();
      if(finalDx < 0 && nextSong){
        switchPptSong(nextSong, 0);
      } else if(finalDx > 0 && prevSong){
        switchPptSong(prevSong, 0);
      }
    } else if(Math.abs(finalDx) > Math.abs(finalDy) && Math.abs(finalDx) >= 40){
      markSwiped();
      // (2026-07-13) swipe left/right switches saved Psalm slots at slide edges; prev: stopped at edge
      if(finalDx < 0){
        if(state.pptSlideIndex < slides.length - 1) goToSlide(state.pptSlideIndex + 1);
        else stepPptPsalmSlot(1);
      } else {
        if(state.pptSlideIndex > 0) goToSlide(state.pptSlideIndex - 1);
        else stepPptPsalmSlot(-1);
      }
    }
    deltaX = 0;
  }, { passive: true });

  // (2026-07-13) 4-corner mouse remote (left=next, right=prev) + mouse swipe-down close; prev: drag only
  const isInPptCorner = (clientX, clientY)=>{
    const r = overlay.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    // (2026-07-13) restore 16% PPT corner mouse zones (90-140px); prev: 12% (72-110px)
    const cw = Math.min(140, Math.max(90, Math.round(r.width * 0.16)));
    const ch = Math.min(140, Math.max(90, Math.round(r.height * 0.16)));
    const nearLeft = x <= cw, nearRight = x >= (r.width - cw);
    const nearTop = y <= ch, nearBottom = y >= (r.height - ch);
    return (nearLeft || nearRight) && (nearTop || nearBottom);
  };
  let mouseStartX = 0, mouseStartY = 0, isMouseDragging = false, isMouseDismiss = false;
  let pptSideComboSuppressUntil = 0;
  overlay.addEventListener('pointerdown', (e)=>{
    // (2026-07-13) ignore left pointerdown while thumb button held; prev: started drag/click
    if(e.pointerType === 'touch' || e.button !== 0 || pptFwdBtnHeld || pptBackBtnHeld || (e.buttons & 8) || (e.buttons & 16) || (e.target && e.target.closest('button, .ppt-float-nav'))) return;
    mouseStartX = e.clientX;
    mouseStartY = e.clientY;
    isMouseDragging = true;
    isMouseDismiss = false;
  });
  overlay.addEventListener('pointermove', (e)=>{
    if(!isMouseDragging || e.pointerType === 'touch' || isDismissExiting) return;
    const rawDx = e.clientX - mouseStartX;
    const rawDy = e.clientY - mouseStartY;
    const dx = state.pptVisuallyRotated ? rawDy : rawDx;
    const dy = state.pptVisuallyRotated ? -rawDx : rawDy;
    if(dy > 28 && dy > Math.abs(dx) * 1.8){
      isMouseDismiss = true;
      if(pptInnerEl){
        const threshold = getPptDismissThreshold();
        const dragY = Math.max(0, dy - 28);
        const progress = Math.min(1, dragY / threshold);
        pptInnerEl.style.transition = 'none';
        pptInnerEl.style.transform = 'translate3d(0,' + Math.round(dragY * 0.65) + 'px,0)';
        pptInnerEl.style.opacity = String(Math.max(0.22, 1 - progress * 0.72));
      }
    }
  });
  overlay.addEventListener('pointerup', (e)=>{
    if(!isMouseDragging || e.pointerType === 'touch') return;
    isMouseDragging = false;
    if(Date.now() < pptSideComboSuppressUntil || pptFwdBtnHeld || pptBackBtnHeld) return;
    const rawMouseDx = e.clientX - mouseStartX;
    const rawMouseDy = e.clientY - mouseStartY;
    const dx = state.pptVisuallyRotated ? rawMouseDy : rawMouseDx;
    const dy = state.pptVisuallyRotated ? -rawMouseDx : rawMouseDy;
    const dismissThreshold = getPptDismissThreshold();
    if(isMouseDismiss && dy >= dismissThreshold && dy > Math.abs(dx) * 1.8){
      isMouseDismiss = false;
      isDismissExiting = true;
      markSwiped();
      if(pptInnerEl){
        const exitShift = Math.round((overlay.clientHeight || 500) * 0.42);
        pptInnerEl.style.transition = 'transform 190ms ease-out, opacity 190ms ease-out';
        pptInnerEl.style.transform = 'translate3d(0,' + exitShift + 'px,0)';
        pptInnerEl.style.opacity = '0';
      }
      setTimeout(()=>{ stopPptAutoNext(); exitPpt(); }, 190);
      return;
    }
    if(isMouseDismiss){
      isMouseDismiss = false;
      markSwiped();
      resetPptDismissVisual();
      return;
    }
    const songSwipeThreshold = getPptSongSwipeThreshold();
    if(Math.abs(dx) >= songSwipeThreshold && Math.abs(dx) > Math.abs(dy) * 1.6){
      markSwiped();
      if(dx < 0 && nextSong) switchPptSong(nextSong, 0, 'next');
      else if(dx > 0 && prevSong) switchPptSong(prevSong, 0, 'prev');
    } else if(Math.abs(dx) > Math.abs(dy) && Math.abs(dx) >= 40){
      markSwiped();
      if(dx < 0){
        if(state.pptSlideIndex < slides.length - 1) goToSlide(state.pptSlideIndex + 1);
        else stepPptPsalmSlot(1);
      } else {
        if(state.pptSlideIndex > 0) goToSlide(state.pptSlideIndex - 1);
        else stepPptPsalmSlot(-1);
      }
    } else if(Math.hypot(dx, dy) < 10 && isInPptCorner(e.clientX, e.clientY) && !(e.target && e.target.closest('button, .ppt-float-nav'))){
      markSwiped();
      pptStepSlide(1, true);
      if(state.pptAutoNext) schedulePptAutoNext();
    }
  });
  overlay.addEventListener('pointercancel', ()=>{
    isMouseDragging = false;
    if(isMouseDismiss){ isMouseDismiss = false; resetPptDismissVisual(); }
  });
  // (2026-07-13) suppress contextmenu & skip corner prev during thumb combo; prev: fired corner prev
  overlay.addEventListener('contextmenu', (e)=>{
    e.preventDefault();
    if(Date.now() < pptSideComboSuppressUntil || pptFwdBtnHeld || pptBackBtnHeld) return;
    if(e.target && e.target.closest('.ppt-float-nav')) return;
    if(isInPptCorner(e.clientX, e.clientY)){
      e.stopPropagation();
      pptStepSlide(-1);
      if(state.pptAutoNext) schedulePptAutoNext();
    }
  });

  let lastWheelSwipeAt = 0;
  let lastWheelSpeedAt = 0;
  let lastWheelZoomAt = 0;
  let pptFwdBtnHeld = false;
  let pptFwdBtnUsedZoom = false;
  let pptBackBtnHeld = false;
  let pptBackBtnUsed = false;
  let pptCursorTimer = null;
  const resetPptCursorTimer = ()=>{
    overlay.classList.remove('is-cursor-hidden');
    clearTimeout(pptCursorTimer);
    pptCursorTimer = setTimeout(()=>{
      if(state.viewerDisplayMode === 'ppt') overlay.classList.add('is-cursor-hidden');
    }, 2000);
  };
  resetPptCursorTimer();
  overlay.addEventListener('mousemove', resetPptCursorTimer, { passive: true });
  // (2026-07-13) clamp section jumps at first/last section; prev: wrapped around
  const jumpPptSectionByStep = (dir)=>{
    const anchors = buildPptSectionAnchors(slides);
    if(!anchors.length) return;
    let target = null;
    if(dir > 0){
      target = anchors.find(a => a.index > state.pptSlideIndex) || null;
    } else {
      for(let i = anchors.length - 1; i >= 0; i--){
        if(anchors[i].index < state.pptSlideIndex){ target = anchors[i]; break; }
      }
    }
    if(target){
      goToSlide(target.index);
      showPptSpeedHud(target.label);
      if(state.pptAutoNext) schedulePptAutoNext();
    }
  };
  const cyclePptThemeShortcut = ()=>{
    const tBtn = document.getElementById('ppt-theme-toggle');
    if(tBtn){
      tBtn.click();
      showPptSpeedHud('Theme: ' + getPptThemeLabel(state.pptTheme));
    }
  };
  // (2026-07-13) cycle 1L-4L lines per slide via Rear thumb + Right click; prev: none
  const cyclePptLinesShortcut = ()=>{
    const cur = state.pptLinesPerSlide || 2;
    const next = cur >= 4 ? 1 : cur + 1;
    const lBtn = overlay.querySelector('.ppt-lines-btn[data-ppt-lines="' + next + '"]');
    if(lBtn) lBtn.click();
    showPptSpeedHud(next + 'L');
  };
  const adjustPptZoomByStep = (delta)=>{
    const cur = getPptZoomPercent(song, state.pptLinesPerSlide);
    const next = Math.max(40, Math.min(150, cur + delta));
    setPptZoomForCurrentMode(next);
    showPptSpeedHud(next + '%');
  };
  overlay.addEventListener('wheel', (e)=>{
    // (2026-07-13) swap thumb+wheel: Fwd=sections, Back=zoom; prev: Fwd=zoom, Back=sections
    const fwdDown = pptFwdBtnHeld || ((e.buttons & 16) === 16);
    const backDown = pptBackBtnHeld || ((e.buttons & 8) === 8);
    if(fwdDown && Math.abs(e.deltaY) > 2){
      e.preventDefault();
      e.stopPropagation();
      pptFwdBtnUsedZoom = true;
      const now = Date.now();
      if(now - lastWheelZoomAt < 180) return;
      lastWheelZoomAt = now;
      jumpPptSectionByStep(e.deltaY > 0 ? 1 : -1);
      return;
    }
    if(backDown && Math.abs(e.deltaY) > 2){
      e.preventDefault();
      e.stopPropagation();
      pptBackBtnUsed = true;
      const now = Date.now();
      if(now - lastWheelZoomAt < 70) return;
      lastWheelZoomAt = now;
      adjustPptZoomByStep(e.deltaY < 0 ? 5 : -5);
      return;
    }
    if(Math.abs(e.deltaY) >= Math.abs(e.deltaX) && Math.abs(e.deltaY) > 4){
      e.preventDefault();
      const now = Date.now();
      if(state.pptAutoNext){
        if(now - lastWheelSpeedAt < 110) return;
        lastWheelSpeedAt = now;
        adjustPptAutoSpeed(e.deltaY < 0 ? 0.5 : -0.5);
      } else {
        if(now - lastWheelSpeedAt < 120) return;
        lastWheelSpeedAt = now;
        if(state.pptBlanked) toggleBlank();
        if(e.deltaY > 0) pptStepSlide(1, false);
        else pptStepSlide(-1);
      }
      return;
    }
    if(Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 25){
      e.preventDefault();
      const now = Date.now();
      if(now - lastWheelSwipeAt < 260) return;
      lastWheelSwipeAt = now;
      if(e.deltaX > 0){
        if(state.pptSlideIndex < slides.length - 1){
          goToSlide(state.pptSlideIndex + 1);
        } else if(nextSong){
          switchPptSong(nextSong, 0);
        }
      } else {
        if(state.pptSlideIndex > 0){
          goToSlide(state.pptSlideIndex - 1);
        } else if(prevSong){
          switchPptSong(prevSong, 0);
        }
      }
    }
  }, { passive: false });

  // (2026-07-13) swipe on PPT topbar directly switches songs; prev: tap buttons only
  const pptTopbarEl = overlay.querySelector('.ppt-topbar');
  if(pptTopbarEl){
    let tbStartX = 0, tbStartY = 0, isTbSwiping = false;
    pptTopbarEl.addEventListener('touchstart', (e)=>{
      if(e.target && e.target.closest('button:not(#ppt-song-meta-btn)')) return;
      if(e.touches && e.touches[0]){
        isTbSwiping = true;
        tbStartX = e.touches[0].clientX;
        tbStartY = e.touches[0].clientY;
      }
    }, { passive: true });
    pptTopbarEl.addEventListener('touchend', (e)=>{
      if(!isTbSwiping || !e.changedTouches || !e.changedTouches[0]) return;
      isTbSwiping = false;
      const tDx = e.changedTouches[0].clientX - tbStartX;
      const tDy = e.changedTouches[0].clientY - tbStartY;
      if(Math.abs(tDx) > Math.abs(tDy) && Math.abs(tDx) >= 35){
        if(tDx < 0 && nextSong) switchPptSong(nextSong, 0);
        else if(tDx > 0 && prevSong) switchPptSong(prevSong, 0);
      }
    }, { passive: true });
  }

  stage.onclick = (e)=>{
    // (2026-07-13) block stage tap after thumb+click combo; prev: toggled controls/slide
    if(swipedRecently || Date.now() < pptSideComboSuppressUntil || pptBackBtnHeld || pptFwdBtnHeld) return;
    // (2026-07-13) tap on blanked stage unblanks and reveals controls; prev: kept controls hidden
    if(state.pptBlanked){
      toggleBlank();
      if(state.pptChromeHidden) toggleCleanMode();
      return;
    }
    const rect = stage.getBoundingClientRect();
    // (2026-07-13) remap tap zones for 90deg rotated stage; prev: clientX only
    const xRatio = state.pptVisuallyRotated
      ? (e.clientY - rect.top) / Math.max(1, rect.height)
      : (e.clientX - rect.left) / Math.max(1, rect.width);
    if(xRatio < 0.3) pptStepSlide(-1);
    else if(xRatio > 0.7) pptStepSlide(1, true);
    else toggleCleanMode();
  };

  // (2026-07-13) add B/F/H hotkeys alongside arrow keys in PPT; prev: arrows only
  window._pptKeyHandler = (e)=>{
    if(state.viewerDisplayMode !== 'ppt') return;
    const k = e.key;
    // (2026-07-13) route Arrow/Space/Page keys through pptStepSlide across songs & cues; prev: goToSlide only
    if(k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pptStepSlide(1, true);
    } else if(k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pptStepSlide(-1, true);
    } else if(k === 'BrowserBack' || k === 'GoBack'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if(prevSong) switchPptSong(prevSong, 0, 'prev');
    } else if(k === 'BrowserForward' || k === 'GoForward'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if(nextSong) switchPptSong(nextSong, 0, 'next');
    } else if(k === 'b' || k === 'B'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      toggleBlank();
    } else if(k === 'r' || k === 'R' || k === 'f' || k === 'F'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      togglePptForceRotate();
    } else if(k === 'h' || k === 'H'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      toggleCleanMode();
    } else if(k === 'Escape'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      exitPpt();
    }
  };
  window.addEventListener('keydown', window._pptKeyHandler, true);
  // (2026-07-13) middle tap=Auto-Next, middle hold=Blank, Back+L=Theme, Fwd+L=Slide1, thumb=5m resume; prev: double-mid
  let midHoldTimer = null;
  let midHoldFired = false;
  const togglePptAutoShortcut = ()=>{
    if(state.pptAutoNext){
      stopPptAutoNext();
      showPptSpeedHud('Auto: OFF');
    } else {
      state.pptAutoNext = true;
      syncPptAutoUi();
      schedulePptAutoNext();
      showPptSpeedHud('Auto: ' + formatAutoSec(state.pptAutoSecPerLine || 4));
    }
  };
  // (2026-07-13) middle-wheel hold blanks screen and hides controls; prev: controls stayed visible
  const togglePptMouseBlank = ()=>{
    const turningOn = !state.pptBlanked;
    toggleBlank();
    if(turningOn && !state.pptChromeHidden) toggleCleanMode();
  };
  // (2026-07-13) handle native Android mouse right-click in 4 corners without System Back; prev: web only
  window.__cbpPptRightClick = (xRatio, yRatio)=>{
    if(state.viewerDisplayMode !== 'ppt') return;
    const r = overlay.getBoundingClientRect();
    const cx = r.left + (Number(xRatio) || 0) * r.width;
    const cy = r.top + (Number(yRatio) || 0) * r.height;
    if(isInPptCorner(cx, cy)){
      pptStepSlide(-1);
      if(state.pptAutoNext) schedulePptAutoNext();
    }
  };
  window.__cbpPptSideBtn = (dir)=>{
    if(state.viewerDisplayMode !== 'ppt') return;
    if(dir === 'auto_toggle') togglePptAutoShortcut();
    else if(dir === 'blank') togglePptMouseBlank();
    else if(dir === 'zoom_in') adjustPptZoomByStep(5);
    else if(dir === 'zoom_out') adjustPptZoomByStep(-5);
    else if(dir === 'sec_next') jumpPptSectionByStep(1);
    else if(dir === 'sec_prev') jumpPptSectionByStep(-1);
    else if(dir === 'slide_first'){ goToSlide(0); showPptSpeedHud('Slide 1'); if(state.pptAutoNext) schedulePptAutoNext(); }
    else if(dir === 'slide_last'){ goToSlide(slides.length - 1); showPptSpeedHud('Last Slide'); if(state.pptAutoNext) schedulePptAutoNext(); }
    else if(dir === 'theme') cyclePptThemeShortcut();
    else if(dir === 'lines') cyclePptLinesShortcut();
    else if(dir === 'branding') togglePptBrandingShortcut();
    else if(dir === 'prev' && prevSong) switchPptSong(prevSong, -1, 'prev');
    else if(dir === 'next' && nextSong) switchPptSong(nextSong, -1, 'next');
  };
  window._pptMouseSideDown = (e)=>{
    if(state.viewerDisplayMode !== 'ppt') return;
    // (2026-07-13) detect thumb hold via flag or e.buttons & suppress click; prev: leaked click
    const fwdDown = pptFwdBtnHeld || ((e.buttons & 16) === 16);
    const backDown = pptBackBtnHeld || ((e.buttons & 8) === 8);
    // (2026-07-13) Front+Right=last slide, Rear+Right=cycle 1L-4L; prev: Front only
    if(e.button === 2 && (fwdDown || backDown)){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pptSideComboSuppressUntil = Date.now() + 480;
      if(fwdDown){
        pptFwdBtnUsedZoom = true;
        goToSlide(slides.length - 1);
        showPptSpeedHud('Last Slide');
        if(state.pptAutoNext) schedulePptAutoNext();
      } else if(backDown){
        pptBackBtnUsed = true;
        cyclePptLinesShortcut();
      }
      return;
    }
    if(e.button === 0 && (fwdDown || backDown)){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pptSideComboSuppressUntil = Date.now() + 480;
      isMouseDragging = false;
      markSwiped();
      if(fwdDown){
        pptFwdBtnUsedZoom = true;
        goToSlide(0);
        showPptSpeedHud('Slide 1');
        if(state.pptAutoNext) schedulePptAutoNext();
      } else if(backDown){
        pptBackBtnUsed = true;
        cyclePptThemeShortcut();
      }
      return;
    }
    if(e.button === 1){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      // (2026-07-13) Rear thumb + Middle click toggles church logos ON/OFF; prev: Auto-Next only
      if(backDown){
        pptBackBtnUsed = true;
        midHoldFired = true;
        togglePptBrandingShortcut();
        return;
      }
      midHoldFired = false;
      clearTimeout(midHoldTimer);
      midHoldTimer = setTimeout(()=>{
        midHoldTimer = null;
        midHoldFired = true;
        togglePptMouseBlank();
      }, 550);
    } else if(e.button === 3){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pptBackBtnHeld = true;
      pptBackBtnUsed = false;
    } else if(e.button === 4){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pptFwdBtnHeld = true;
      pptFwdBtnUsedZoom = false;
    }
  };
  window._pptMouseSideBlock = (e)=>{
    if(state.viewerDisplayMode !== 'ppt') return;
    if(e.button === 0 && e.type === 'mouseup' && (Date.now() < pptSideComboSuppressUntil || pptBackBtnUsed || pptFwdBtnUsedZoom)){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      markSwiped();
      return;
    }
    if(e.button === 1 && e.type === 'mouseup'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      clearTimeout(midHoldTimer);
      midHoldTimer = null;
      if(!midHoldFired) togglePptAutoShortcut();
      midHoldFired = false;
      return;
    }
    if(e.button === 3 && e.type === 'mouseup'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      const used = pptBackBtnUsed;
      pptBackBtnHeld = false;
      pptBackBtnUsed = false;
      if(!used && prevSong) switchPptSong(prevSong, -1, 'prev');
      return;
    }
    if(e.button === 4 && e.type === 'mouseup'){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      const used = pptFwdBtnUsedZoom;
      pptFwdBtnHeld = false;
      pptFwdBtnUsedZoom = false;
      if(!used && nextSong) switchPptSong(nextSong, -1, 'next');
      return;
    }
    if(e.button === 1 || e.button === 3 || e.button === 4){
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    }
  };
  window.addEventListener('mousedown', window._pptMouseSideDown, true);
  window.addEventListener('mouseup', window._pptMouseSideBlock, true);
  window.addEventListener('auxclick', window._pptMouseSideBlock, true);
}

// (2026-07-13) separate mobile/tablet & chords/lyrics font sizes in DB; prev: device-shared
function getActiveViewerFontSize(song){
  if(!song) return 15;
  const bucket = getViewerDeviceBucket();
  const mode = state.viewerDisplayMode === 'lyrics' ? 'lyrics' : 'chords';
  const map = song.viewerFontSizes && typeof song.viewerFontSizes === 'object' ? song.viewerFontSizes : null;
  const exact = map && map[bucket + '_' + mode];
  if(typeof exact === 'number' && exact >= 10 && exact <= 48) return exact;
  if(bucket === 'desktop'){
    const tabletFallback = map && map['tablet_' + mode];
    if(typeof tabletFallback === 'number' && tabletFallback >= 10 && tabletFallback <= 48) return tabletFallback;
  }
  if(mode === 'lyrics'){
    const fallbackChords = map && map[bucket + '_chords'];
    if(typeof fallbackChords === 'number' && fallbackChords >= 10 && fallbackChords <= 48) return fallbackChords;
    return song.viewerLyricsFontSize || song.viewerFontSize || 15;
  }
  return song.viewerFontSize || 15;
}
function setActiveViewerFontSize(song, size){
  if(!song) return;
  const bucket = getViewerDeviceBucket();
  const mode = state.viewerDisplayMode === 'lyrics' ? 'lyrics' : 'chords';
  if(!song.viewerFontSizes || typeof song.viewerFontSizes !== 'object') song.viewerFontSizes = {};
  song.viewerFontSizes[bucket + '_' + mode] = size;
}
// (2026-07-13) 3D CSS mouse drawings cheat sheet modal for PPT remote; prev: none
function openPptMouseGuideModal(){
  const existing = document.getElementById('ppt-mouse-guide-modal');
  if(existing) existing.remove();
  // (2026-07-13) group mouse guide by Clicks & Navigation vs Scroll Wheel; prev: Standard vs Thumb
  const items = [
    { section: 'Clicks & Navigation' },
    {
      hl: 'hl-left hl-corner', cue: 'corner', badge: '4 Corners',
      title: 'Corner Left Click', action: 'Next Slide',
      desc: 'Rest cursor in any of the 4 screen corners and left click to advance.'
    },
    {
      hl: 'hl-right hl-corner', cue: 'corner', badge: '4 Corners',
      title: 'Corner Right Click', action: 'Previous Slide',
      desc: 'Rest cursor in any of the 4 screen corners and right click to go back.'
    },
    {
      hl: 'hl-back', cue: '', badge: 'Tap',
      title: 'Rear Thumb Button', action: 'Previous Song',
      desc: 'Switches to the previous song in the folder (resumes slide if within 5 min).'
    },
    {
      hl: 'hl-fwd', cue: '', badge: 'Tap',
      title: 'Front Thumb Button', action: 'Next Song',
      desc: 'Switches to the next song in the folder (resumes slide if within 5 min).'
    },
    {
      hl: 'hl-fwd hl-left', cue: '', badge: 'Hold + Left Click',
      title: 'Front Thumb + Left Click', action: 'Jump to Slide 1',
      desc: 'Hold the front side button and left click to restart the current song at Slide 1.'
    },
    {
      hl: 'hl-fwd hl-right', cue: '', badge: 'Hold + Right Click',
      title: 'Front Thumb + Right Click', action: 'Jump to Last Slide',
      desc: 'Hold the front side button and right click to jump straight to the last slide.'
    },
    {
      hl: 'hl-back hl-left', cue: '', badge: 'Hold + Left Click',
      title: 'Rear Thumb + Left Click', action: 'Cycle PPT Theme',
      desc: 'Hold the rear side button and left click to switch Dark, Navy, or Light theme.'
    },
    {
      hl: 'hl-back hl-right', cue: '', badge: 'Hold + Right Click',
      title: 'Rear Thumb + Right Click', action: 'Cycle Lines (1L – 4L)',
      desc: 'Hold the rear side button and right click to switch between 1, 2, 3, or 4 lines per slide.'
    },
    { section: 'Scroll Wheel' },
    {
      hl: 'hl-wheel-scroll', cue: 'scroll', badge: 'Scroll',
      title: 'Scroll Wheel Up / Down', action: 'Step Slides  or  Auto Speed',
      desc: 'Steps 1 slide per notch when Auto-Next is OFF, or adjusts speed (±0.5s) when ON.'
    },
    {
      hl: 'hl-fwd hl-wheel-scroll', cue: 'scroll', badge: 'Hold + Scroll',
      title: 'Front Thumb + Wheel', action: 'Jump Song Sections',
      desc: 'Hold the front side button and roll the wheel to jump between Verse, Chorus & Bridge.'
    },
    {
      hl: 'hl-wheel', cue: 'ring', badge: 'Single Click',
      title: 'Scroll Wheel Click', action: 'Toggle Auto-Next ON / OFF',
      desc: 'Quickly press the scroll wheel once to start or stop Auto-Next slideshow.'
    },
    {
      hl: 'hl-wheel-hold', cue: 'ring', badge: 'Hold 0.5s',
      title: 'Scroll Wheel Hold', action: 'Blank / Blackout Screen',
      desc: 'Press and hold the scroll wheel for half a second to turn the screen pure black and hide controls.'
    },
    {
      hl: 'hl-back hl-wheel-scroll', cue: 'scroll', badge: 'Hold + Scroll',
      title: 'Rear Thumb + Wheel', action: 'Zoom Lyrics In / Out (±5%)',
      desc: 'Hold the rear side button and roll the wheel to resize PPT lyrics live.'
    },
    {
      hl: 'hl-back hl-wheel', cue: 'ring', badge: 'Hold + Wheel Click',
      title: 'Rear Thumb + Wheel Click', action: 'Toggle Church Logos ON / OFF',
      desc: 'Hold the rear side button and press the scroll wheel to show or hide PPT logos and bookmark.'
    },
    {
      hl: 'hl-left', cue: 'drag', badge: 'Hold & Swipe Down', wide: true,
      title: 'Left Click + Swipe Down', action: 'Exit PPT Mode',
      desc: 'Hold left click anywhere on the slide and swipe downward to close PPT mode.'
    }
  ];
  // (2026-07-13) ergonomic 3D-shaded SVG mouse with conditional thumb buttons; prev: CSS boxes
  const renderMouseSvg = (hlStr)=>{
    const hasLeft  = hlStr.includes('hl-left');
    const hasRight = hlStr.includes('hl-right');
    const hasWheel = hlStr.includes('hl-wheel');
    const hasFwd   = hlStr.includes('hl-fwd');
    const hasBack  = hlStr.includes('hl-back');
    const showThumbs = hasFwd || hasBack;
    return `
      <svg class="mouse-svg-3d" viewBox="0 0 100 100" aria-hidden="true">
        <g transform="rotate(-11 50 50)">
          <!-- Soft floor shadow -->
          <ellipse cx="52" cy="88" rx="25" ry="7" fill="rgba(0,0,0,0.45)"/>
          <!-- 3D extruded dark lower base -->
          <path d="M27,42 C26,18 36,10 50,10 C64,10 74,18 73,42 C74,64 70,84 50,86 C30,84 26,64 27,42 Z"
                transform="translate(-3, 5)" fill="#0b0e15" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
          <!-- Main contoured ergonomic shell -->
          <path d="M27,42 C26,18 36,10 50,10 C64,10 74,18 73,42 C74,64 70,84 50,86 C30,84 26,64 27,42 Z"
                fill="url(#mg-shell-grad)" stroke="rgba(255,255,255,0.16)" stroke-width="1.2"/>
          <!-- Left click button -->
          <path class="${hasLeft ? 'mouse-svg-active-gold' : ''}"
                d="M48.5,11.5 C36.5,11.8 28.5,19.2 28.2,40.5 L48.5,40.5 Z"
                fill="${hasLeft ? 'url(#mg-gold-grad)' : 'url(#mg-btn-grad)'}"
                stroke="${hasLeft ? '#fef9c3' : 'rgba(255,255,255,0.12)'}" stroke-width="1"/>
          <!-- Right click button -->
          <path class="${hasRight ? 'mouse-svg-active-gold' : ''}"
                d="M51.5,11.5 C63.5,11.8 71.5,19.2 71.8,40.5 L51.5,40.5 Z"
                fill="${hasRight ? 'url(#mg-gold-grad)' : 'url(#mg-btn-grad)'}"
                stroke="${hasRight ? '#fef9c3' : 'rgba(255,255,255,0.12)'}" stroke-width="1"/>
          <!-- Sculpted palm ridge highlight -->
          <path d="M35,54 C42,48 58,48 65,54" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.4" stroke-linecap="round"/>
          <!-- Scroll wheel recessed well -->
          <rect x="45.2" y="16.5" width="9.6" height="20" rx="4.8" fill="#090c12" stroke="rgba(255,255,255,0.14)" stroke-width="0.9"/>
          <!-- Textured 3D scroll wheel -->
          <g class="${hasWheel ? 'mouse-svg-active-blue' : ''}">
            <rect x="46.8" y="18.5" width="6.4" height="16" rx="3.2" fill="${hasWheel ? 'url(#mg-wheel-grad)' : '#475166'}"/>
            <line x1="47.4" y1="22" x2="52.6" y2="22" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
            <line x1="47.4" y1="25" x2="52.6" y2="25" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
            <line x1="47.4" y1="28" x2="52.6" y2="28" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
            <line x1="47.4" y1="31" x2="52.6" y2="31" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
          </g>
          ${showThumbs ? `
            <!-- Sleek contoured front & rear side thumb buttons -->
            <path class="${hasFwd ? 'mouse-svg-active-gold' : ''}"
                  d="M26.5,31 C22.5,31.5 22,34 22,38.5 C22,42 22.8,43.8 26.5,44 Z"
                  fill="${hasFwd ? 'url(#mg-gold-grad)' : '#3b4458'}"
                  stroke="${hasFwd ? '#fef9c3' : 'rgba(255,255,255,0.28)'}" stroke-width="1.1"/>
            <path class="${hasBack ? 'mouse-svg-active-gold' : ''}"
                  d="M26.5,46.5 C22.5,47 22,49.5 22,54 C22,57.5 22.8,59.3 26.5,59.5 Z"
                  fill="${hasBack ? 'url(#mg-gold-grad)' : '#3b4458'}"
                  stroke="${hasBack ? '#fef9c3' : 'rgba(255,255,255,0.28)'}" stroke-width="1.1"/>
          ` : ''}
        </g>
      </svg>
    `;
  };
  const renderCue = (c)=>{
    if(c === 'scroll') return '<span class="mouse-3d-cue mouse-3d-scroll-arrows">⇅</span>';
    if(c === 'ring') return '<span class="mouse-3d-cue mouse-3d-hold-ring"></span>';
    if(c === 'drag') return '<span class="mouse-3d-cue mouse-3d-drag-arrow">↓</span>';
    if(c === 'corner') return '<span class="mouse-3d-cue mouse-3d-corner-mini"></span>';
    return '';
  };
  const modal = document.createElement('div');
  modal.id = 'ppt-mouse-guide-modal';
  modal.className = 'modal-backdrop';
  modal.style.zIndex = '99999';
  modal.innerHTML = `
    <svg width="0" height="0" style="position:absolute;pointer-events:none;" aria-hidden="true">
      <defs>
        <linearGradient id="mg-shell-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#374056"/>
          <stop offset="50%" stop-color="#1d2332"/>
          <stop offset="100%" stop-color="#11151f"/>
        </linearGradient>
        <linearGradient id="mg-btn-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#455069"/>
          <stop offset="100%" stop-color="#272e3f"/>
        </linearGradient>
        <linearGradient id="mg-gold-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fef08a"/>
          <stop offset="55%" stop-color="#facc15"/>
          <stop offset="100%" stop-color="#d97706"/>
        </linearGradient>
        <linearGradient id="mg-wheel-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#bae6fd"/>
          <stop offset="55%" stop-color="#38bdf8"/>
          <stop offset="100%" stop-color="#2563eb"/>
        </linearGradient>
      </defs>
    </svg>
    <div class="modal-sheet mouse-guide-sheet" role="dialog" aria-label="PPT Mouse Shortcuts">
      <div class="mouse-guide-head">
        <div>
          <div class="mouse-guide-head-title">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="6"/><line x1="12" y1="7" x2="12" y2="11"/></svg>
            <span>PPT Mouse Remote Shortcuts</span>
          </div>
          <div class="mouse-guide-sub">Quick reference for operating slides while singing · Cursor auto-hides after 2s</div>
        </div>
        <button class="icon-btn" id="btn-close-mouse-guide" aria-label="Close">${iconClose()}</button>
      </div>
      <div class="mouse-guide-grid">
        ${items.map(it => it.section ? `<div class="mouse-guide-section-label">${it.section}</div>` : `
          <div class="mouse-guide-card${it.wide ? ' is-wide' : ''}">
            <div class="mouse-3d-stage ${it.hl}">
              ${renderMouseSvg(it.hl)}
              ${renderCue(it.cue)}
            </div>
            <div class="mouse-guide-info">
              <div class="mouse-guide-title">
                <span>${it.title}</span>
                <span class="mouse-guide-badge">${it.badge}</span>
              </div>
              <div class="mouse-guide-action">${it.action}</div>
              <div class="mouse-guide-desc">${it.desc}</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  const close = ()=> modal.remove();
  modal.addEventListener('click', (e)=>{ if(e.target === modal) close(); });
  const closeBtn = modal.querySelector('#btn-close-mouse-guide');
  if(closeBtn) closeBtn.onclick = close;
}
function renderViewer(){
  stopActiveMelodyPlayback();
  const song = currentSong();
  if(!song){ state.view='list'; return renderListView(); }
  const isSameSong = state.lastViewerSongId === song.id;
  // (2026-07-13) preserve PPT & restore song slide/lines on PPT switch; prev: reset
  if(!isSameSong){
    // (2026-07-13) restore per-song chord player follow position; prev: reset -1
    const savedFollowIdx = state.chordFollowPositions && state.chordFollowPositions[song.id];
    state.chordFollowIndex = (typeof savedFollowIdx === 'number' && savedFollowIdx >= 0) ? savedFollowIdx : 0;
    if(state.pptKeepOpenOnSwitch){
      state.pptKeepOpenOnSwitch = false;
      state.viewerDisplayMode = 'ppt';
      // (2026-07-13) load per-device saved lines on song switch; prev: shared field
      state.pptLinesPerSlide = getSongPptLines(song);
      // (2026-07-13) honor pending slide target or fresh slide index; prev: stale saved slide
      const pendingTarget = typeof state.pptPendingSlideTarget === 'number' ? state.pptPendingSlideTarget : -1;
      state.pptPendingSlideTarget = -1;
      state.pptSlideIndex = pendingTarget >= 0
        ? pendingTarget
        : (isPsalmSong(song)
            ? ((typeof state.psalmMiniSlideIndex === 'number' && state.psalmMiniSlideIndex >= 0) ? state.psalmMiniSlideIndex : 0)
            : getFreshPptSlideIndex(song));
    } else {
      state.viewerDisplayMode = 'chords';
      state.pptReturnMode = 'chords';
      state.pptSlideIndex = 0;
    }
  }
  const existingChartWrap = document.getElementById('chart-wrap');
  // (2026-07-13) restore song scroll when swiping back; prev: reset to 0
  const savedScroll = (state.songScrollPositions && state.songScrollPositions[song.id] != null) ? state.songScrollPositions[song.id] : 0;
  const prevScrollTop = (isSameSong && existingChartWrap) ? existingChartWrap.scrollTop : savedScroll;
  state.lastViewerSongId = song.id;
  const existingSidebarList = document.getElementById('viewer-sidebar-list');
  const prevSidebarScroll = existingSidebarList ? existingSidebarList.scrollTop : 0;
  // (2026-07-13) separate saved font size for lyrics vs chords; prev: shared
  const fontSize = getActiveViewerFontSize(song);
  const scrollSpeed = getSongScrollSpeed(song);
  // (2026-07-13) pause autoscroll when ppt or modal open; prev: modal only
  const isOverlayOpen = !!(state.viewerDisplayMode === 'ppt' || state.modal || document.getElementById('modal-bg') || document.querySelector('.modal-backdrop, .modal, .sidebar-backdrop'));
  // (2026-07-13) match play/pause icon to state.autoscroll during top wait; prev: hid pause
  const isActivelyScrolling = state.autoscroll && !isOverlayOpen;

  const beatsPerBar = parseInt((song.timeSig||'4/4').split('/')[0]) || 4;
  let beatDots = '';
  for(let i=0;i<beatsPerBar;i++) beatDots += `<span class="beat-dot" data-beat="${i}"></span>`;

  const songList = getViewerSongList();
  // (2026-07-13) match viewer index by id + active mass part; prev: id only
  let currentIndex = state.selectedViewerMassPart
    ? songList.findIndex(s => s.id === song.id && s._viewerMassPart === state.selectedViewerMassPart)
    : -1;
  if(currentIndex < 0) currentIndex = songList.findIndex(s=>s.id===song.id);
  const prevSong = currentIndex > 0 ? songList[currentIndex - 1] : null;
  const nextSong = currentIndex >= 0 && currentIndex < songList.length - 1 ? songList[currentIndex + 1] : null;

  // (2026-07-13) folder song sidebar for landscape viewer; prev: fullwidth only
  let folderTitle = 'All Songs';
  if(state.cameFromSetlistId){
    const sl = state.setlists.find(s=>s.id===state.cameFromSetlistId);
    folderTitle = sl ? sl.name : 'Setlist';
  } else if(state.filterFlag){
    folderTitle = 'Flagged Songs';
  } else if(state.filterMassPart){
    folderTitle = state.filterMassPart;
  } else if(state.filterCat && state.filterCat !== 'All'){
    folderTitle = state.filterCat;
  } else if(song.categories && song.categories.length > 0){
    folderTitle = song.categories[0];
  }
  const folderTheme = getFolderTheme(folderTitle);

  app.innerHTML = `
    <!-- (2026-07-13) uncluttered spacious viewer topbar; prev: 9 cramped buttons -->
    <div class="topbar" id="viewer-topbar">
      <button class="icon-btn" id="btn-back">${iconBack()}</button>
      <button class="icon-btn viewer-sidebar-toggle-btn" id="btn-toggle-viewer-sidebar" title="Toggle ${escapeHtml(folderTitle)} song list" style="color:${folderTheme.swatch};">${iconFolder()}</button>
      <button class="icon-btn viewer-nav-chevron" id="btn-prev-song" ${prevSong?'':'disabled'} title="${prevSong?escapeHtml(prevSong.title):'No previous song'}">${iconChevronLeft()}</button>
      <h1 style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:700;display:flex;align-items:center;gap:6px;">
        ${(()=>{ const vf = getSongFlag(song); return vf ? `<span class="song-flag-pill" style="background-color:${vf.color};"></span>` : ''; })()}
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(cleanSongTitleForDisplay(song.title))}</span>
      </h1>
      <button class="icon-btn viewer-nav-chevron" id="btn-next-song" ${nextSong?'':'disabled'} title="${nextSong?escapeHtml(nextSong.title):'No next song'}">${iconChevronRight()}</button>
      <!-- (2026-07-13) mouse shortcuts info button left of horizontal PPT icon; prev: none -->
      <button class="icon-btn viewer-ppt-quick-btn viewer-mouse-guide-btn" id="btn-viewer-mouse-guide" title="PPT Mouse Shortcuts">
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="6"/><line x1="12" y1="7" x2="12" y2="11"/></svg>
      </button>
      <!-- (2026-07-13) one-tap PPT button in viewer topbar when horizontal; prev: menu only -->
      <button class="icon-btn viewer-ppt-quick-btn" id="btn-viewer-ppt-quick" title="Open PPT Mode">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
      </button>
      <!-- (2026-07-13) header button for sticky piano keyboard; prev: none -->
      <button class="icon-btn ${state.showStickyPiano?'is-active':''}" id="btn-toggle-sticky-piano" title="Piano Keyboard (A3–G5)" style="${state.showStickyPiano ? 'color:var(--chord);' : ''}">${iconPiano()}</button>
      <!-- (2026-07-13) speed toggle on right side of piano; prev: after restart -->
      <button class="icon-btn" id="btn-speed-toggle" title="Speed Controls">${iconSpeedArrows()}</button>
      <button class="icon-btn playbar-play" id="btn-playpause" title="Play/Pause">${isActivelyScrolling ? iconPause() : iconPlay()}</button>
      <button class="icon-btn playbar-restart" id="btn-restart" title="Restart to top">${iconRestart()}</button>
      <button class="icon-btn" id="btn-adjust" title="Menu">${iconDots()}</button>
    </div>
    <div class="viewer-body">
      <div class="viewer-sidebar ${state.viewerSidebarCollapsed?'collapsed':''}" id="viewer-sidebar">
        <div class="viewer-sidebar-head">
          <div class="viewer-sidebar-title">
            <span style="color:${folderTheme.swatch};display:inline-flex;align-items:center;">${iconFolder()}</span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(folderTitle)}</span>
            <!-- (2026-07-13) count unique song IDs without multi-part duplicates; prev: songList.length -->
            <span class="side-count" style="font-size:10.5px;padding:2px 7px;">${new Set(songList.map(x=>x.id)).size}</span>
          </div>
          <button class="icon-btn" id="btn-close-viewer-sidebar" title="Hide song list" style="width:28px;height:28px;padding:4px;">${iconClose()}</button>
        </div>
        <div class="viewer-sidebar-search-box">
          <input type="text" class="viewer-sidebar-search-input" id="viewer-sidebar-search" placeholder="Search in ${escapeHtml(folderTitle)}..." autocomplete="off" spellcheck="false"/>
        </div>
        <div class="viewer-sidebar-list" id="viewer-sidebar-list">
          ${songList.map((s, idx)=>{
            const isSel = s.id === song.id;
            const sFlag = getSongFlag(s);
            const firstMp = (s.massParts && s.massParts[0]) || '';
            return `
              <div class="viewer-side-item ${isSel ? 'selected' : ''}" data-viewer-song-id="${s.id}">
                <span style="font-size:11px;color:var(--text-dim);width:16px;text-align:right;flex-shrink:0;">${idx + 1}</span>
                ${sFlag ? `<span class="song-flag-pill" style="background-color:${sFlag.color};flex-shrink:0;"></span>` : ''}
                <div style="flex:1;min-width:0;">
                  <div class="viewer-side-song-title">${escapeHtml(cleanSongTitleForDisplay(s.title))}</div>
                  <div class="viewer-side-song-meta">
                    ${s.key ? `<span>Key ${escapeHtml(s.key)}</span>` : ''}
                    ${firstMp ? `<span>&middot; ${escapeHtml(firstMp)}</span>` : ''}
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
      <!-- (2026-07-13) isolate main content column for tablet horizontal; prev: flat body -->
      <div class="viewer-main-content ${state.showStickyPiano ? 'has-sticky-piano' : ''}" id="viewer-main-content">
        <!-- Subtle corner live clock & Mass service countdown -->
        <button type="button" class="viewer-clock-pill" id="viewer-clock-pill" title="Live clock & Mass countdown timer" style="display:${localStorage.getItem('ui:hideViewerClock')==='1' ? 'none' : 'inline-flex'};"></button>
        <!-- (2026-07-13) carousel slider track with next/previous slide peek; prev: single wrap -->
        <div class="viewer-slider-track" id="viewer-slider-track">
          ${prevSong ? renderPeekSlide(prevSong, false, fontSize) : ''}
          <div class="chart-wrap chart-slide is-current" id="chart-wrap" style="font-size:${fontSize}px">
            <!-- (2026-07-13) hardware subpixel scroll content container; prev: direct chart children -->
            <div class="chart-scroll-content" id="chart-scroll-content">
              ${renderSongSheetContent(song, false)}
            </div>
          </div>
          ${nextSong ? renderPeekSlide(nextSong, true, fontSize) : ''}
        </div>
        <!-- (2026-07-13) toggleable scroll overlay & min speed 1; prev: always visible -->
        <div class="scroll-overlay ${state.showSpeedControls === false ? 'hidden' : ''}" id="scroll-overlay">
          <button class="scroll-square up" id="tri-up">${iconBigTriangleUp()}<span class="scroll-square-label">Faster</span></button>
          <button class="scroll-square down" id="tri-down">${iconBigTriangleDown()}<span class="scroll-square-label">Slower</span></button>
        </div>
        <!-- (2026-07-13) autoscroll speed controls with restart button; prev: slider only -->
        <div class="speed-slider-wrap hidden" id="speed-slider-wrap">
          <button class="icon-btn playbar-restart" id="btn-slider-restart" title="Restart to top" style="width:28px;height:28px;padding:3px;color:var(--text);margin-right:2px;flex-shrink:0;">${iconRestart()}</button>
          <span class="speed-slider-icon">${iconSpeedArrows()}</span>
          <input type="range" id="speed-range-slider" min="1" max="100" value="${scrollSpeed}">
          <!-- (2026-07-13) display speed value on speed pill; prev: slider only -->
          <span class="speed-slider-val" id="speed-slider-val">${scrollSpeed}</span>
        </div>
        <!-- (2026-07-13) mount split-screen Psalm PPT panel; prev: none -->
        ${renderPsalmSplitPanelHtml(song)}
      </div>
      <!-- (2026-07-13) sticky piano tray at bottom of viewer; prev: none -->
      ${renderStickyPianoHtml(song)}
    </div>
    ${modalHtml()}
    <!-- (2026-07-13) mount full-screen PPT overlay in viewer; prev: none -->
    ${renderPptOverlayHtml(song)}
  `;

  const chartWrap = document.getElementById('chart-wrap');
  const chartBody = document.getElementById('chart-body');
  // (2026-07-13) apply scroll to viewer and peek slides; prev: chartWrap only
  if(chartWrap && prevScrollTop > 0){
    chartWrap.scrollTop = prevScrollTop;
    autoscrollFloatPos = prevScrollTop;
  }
  const prevPeek = document.getElementById('peek-slide-prev');
  if(prevPeek && prevSong && state.songScrollPositions && state.songScrollPositions[prevSong.id]){
    prevPeek.scrollTop = state.songScrollPositions[prevSong.id];
  }
  const nextPeek = document.getElementById('peek-slide-next');
  if(nextPeek && nextSong && state.songScrollPositions && state.songScrollPositions[nextSong.id]){
    nextPeek.scrollTop = state.songScrollPositions[nextSong.id];
  }

  // (2026-07-13) wire landscape folder song sidebar events; prev: none
  // (2026-07-13) sync body.has-viewer-sidebar-open for sticky tray offset; prev: none
  const syncViewerSidebarBodyClass = ()=>{
    document.body.classList.toggle('has-viewer-sidebar-open', !state.viewerSidebarCollapsed && isTabletOrDesktopHorizontal());
  };
  syncViewerSidebarBodyClass();
  const toggleViewerSidebarBtn = document.getElementById('btn-toggle-viewer-sidebar');
  if(toggleViewerSidebarBtn){
    toggleViewerSidebarBtn.onclick = ()=>{
      state.viewerSidebarCollapsed = !state.viewerSidebarCollapsed;
      try{ localStorage.setItem('cbp_viewer_sidebar_collapsed', String(state.viewerSidebarCollapsed)); }catch(e){}
      const vs = document.getElementById('viewer-sidebar');
      if(vs){
        if(state.viewerSidebarCollapsed) vs.classList.add('collapsed');
        else vs.classList.remove('collapsed');
      }
      syncViewerSidebarBodyClass();
    };
  }

  const closeViewerSidebarBtn = document.getElementById('btn-close-viewer-sidebar');
  if(closeViewerSidebarBtn){
    closeViewerSidebarBtn.onclick = ()=>{
      state.viewerSidebarCollapsed = true;
      try{ localStorage.setItem('cbp_viewer_sidebar_collapsed', 'true'); }catch(e){}
      const vs = document.getElementById('viewer-sidebar');
      if(vs) vs.classList.add('collapsed');
      syncViewerSidebarBodyClass();
    };
  }

  document.querySelectorAll('.viewer-side-item[data-viewer-song-id]').forEach(el=>{
    el.onclick = ()=>{
      const sid = el.dataset.viewerSongId;
      if(sid && sid !== song.id){
        // (2026-07-13) preserve current autoscroll state on song switch; prev: stop
        openViewer(sid, state.cameFromSetlistId);
      }
    };
  });

  const viewerSearchInput = document.getElementById('viewer-sidebar-search');
  if(viewerSearchInput){
    viewerSearchInput.oninput = ()=>{
      const q = viewerSearchInput.value.toLowerCase().trim();
      document.querySelectorAll('.viewer-side-item[data-viewer-song-id]').forEach(el=>{
        const sid = el.dataset.viewerSongId;
        const matchSong = songList.find(s=>s.id === sid);
        if(!matchSong) return;
        const match = !q || matchSong.title.toLowerCase().includes(q) || (matchSong.artist||'').toLowerCase().includes(q);
        el.style.display = match ? 'flex' : 'none';
      });
    };
  }

  // (2026-07-13) preserve sidebar scroll & remove autojump; prev: scrollIntoView
  const newSidebarList = document.getElementById('viewer-sidebar-list');
  if(newSidebarList){
    if(prevSidebarScroll > 0) newSidebarList.scrollTop = prevSidebarScroll;
    // (2026-07-13) blur sidebar search when scrolling list; prev: stayed focused
    newSidebarList.addEventListener('scroll', ()=>{
      if(document.activeElement && document.activeElement.id === 'viewer-sidebar-search'){
        document.activeElement.blur();
      }
    }, { passive: true });
  }

  // (2026-07-13) slide-right fade-out animation exiting song viewer; prev: instant
  window.exitSongViewerAnimated = ()=>{
    if(window._viewerExiting) return;
    window._viewerExiting = true;
    stopAutoscroll(); stopMetronome();
    if(window._pptKeyHandler){ window.removeEventListener('keydown', window._pptKeyHandler, true); window._pptKeyHandler = null; }
    if(window._pptMouseSideDown){ window.removeEventListener('mousedown', window._pptMouseSideDown, true); window._pptMouseSideDown = null; }
  if(window._pptMouseSideBlock){ window.removeEventListener('mouseup', window._pptMouseSideBlock, true); window.removeEventListener('auxclick', window._pptMouseSideBlock, true); window._pptMouseSideBlock = null; }
    if(window._pptResizeHandler){ window.removeEventListener('resize', window._pptResizeHandler); window._pptResizeHandler = null; }
    const shell = document.getElementById('app');
    if(shell) shell.classList.add('viewer-exiting-right');
    setTimeout(()=>{
      window._viewerExiting = false;
      if(shell) shell.classList.remove('viewer-exiting-right');
      state.viewerDisplayMode = 'chords';
      state.pptSlideIndex = 0;
      if(state.cameFromSetlistId){
        state.currentSetlistId = state.cameFromSetlistId;
        state.cameFromSetlistId = null;
        state.view = 'setlist-editor';
      } else {
        state.view = 'list';
      }
      render();
    }, 175);
  };
  document.getElementById('btn-back').onclick = ()=>{ window.exitSongViewerAnimated(); };
  // (2026-07-13) wire prev/next songs, touch swiping, and liturgical cue toggles
  const prevBtn = document.getElementById('btn-prev-song');
  if(prevBtn && prevSong){
    prevBtn.onclick = ()=> openViewer(prevSong.id, state.cameFromSetlistId, prevSong._viewerMassPart);
  }
  const nextBtn = document.getElementById('btn-next-song');
  if(nextBtn && nextSong){
    nextBtn.onclick = ()=> openViewer(nextSong.id, state.cameFromSetlistId, nextSong._viewerMassPart);
  }
  // (2026-07-13) wire custom dropdown for viewer mass part; prev: select
  wireCustomDropdowns(app);
  const mpSelect = document.getElementById('viewer-masspart-select');
  if(mpSelect){
    mpSelect.onchange = (e)=>{
      state.selectedViewerMassPart = e.target.value;
      renderViewer();
    };
  }
  // (2026-07-13) persist cue card collapse state to song & store; prev: state only
  const handleToggleCue = (e)=>{
    if(e){ e.preventDefault(); e.stopPropagation(); }
    const s = currentSong();
    if(!s) return;
    const isHidden = s.hideCueCard !== undefined ? !!s.hideCueCard : !!state.hideCueCard;
    s.hideCueCard = !isHidden;
    state.hideCueCard = s.hideCueCard;
    Store.saveSong(s).catch(()=>{});
    renderViewer();
  };
  // (2026-07-13) wire direct Edit button on liturgical dialogue pages; prev: none
  const editLitBtnEl = document.getElementById('btn-edit-lit-dialogue');
  if(editLitBtnEl){
    editLitBtnEl.onclick = (e)=>{ e.stopPropagation(); openEditor(song.id, 'viewer'); };
  }
  document.querySelectorAll('#btn-toggle-cue, .cue-toggle-btn').forEach(btn=>{
    if(btn.id === 'btn-toggle-cue' || btn.title?.includes('Liturgical Cues')){
      btn.onclick = handleToggleCue;
    }
  });
  // (2026-07-13) wire edit cue with delegation & queryAll; prev: getElementById
  const cueEditHandler = (targetEl)=>{
    const mp = targetEl?.dataset?.mp || state.selectedViewerMassPart;
    openCueEditor(mp);
  };
  // (2026-07-13) wire viewer cue card BIS/ENG toggle; prev: none
  document.querySelectorAll('[data-toggle-mass-lang]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      const next = getMassLang() === 'english' ? 'bisaya' : 'english';
      setMassLang(next);
      renderViewer();
      showToast('Mass cues & responses: ' + (next === 'english' ? 'English' : 'Bisaya'));
    };
  });
  document.querySelectorAll('#btn-open-cue-editor, .btn-open-cue-editor').forEach(btn=>{
    btn.onclick = (e)=>{
      e.preventDefault();
      e.stopPropagation();
      cueEditHandler(btn);
    };
  });
  // (2026-07-13) delegate cue & intro melody toggle on chartWrap; prev: cue editor only
  if(chartWrap){
    chartWrap.addEventListener('click', (e)=>{
      const cueToggle = e.target.closest('#btn-toggle-cue, .cue-toggle-btn');
      if(cueToggle && (cueToggle.id === 'btn-toggle-cue' || cueToggle.title?.includes('Liturgical Cues'))){
        handleToggleCue(e);
        return;
      }
      const introToggle = e.target.closest('[data-toggle-intro-melody], .intro-melody-header, .intro-chevron-icon, .intro-melody-toggle');
      if(introToggle && !e.target.closest('.staff-play-btn')){
        e.preventDefault();
        e.stopPropagation();
        const box = introToggle.closest('.intro-melody-box');
        if(box){
          const songId = box.dataset.songId;
          const s = (state.songs && state.songs.find(x=>x.id===songId)) || currentSong();
          const isNowCollapsed = !box.classList.contains('is-collapsed');
          box.classList.toggle('is-collapsed', isNowCollapsed);
          box.style.padding = isNowCollapsed ? '8px 14px' : '12px 14px';
          const header = box.querySelector('.intro-melody-header');
          if(header) header.style.marginBottom = isNowCollapsed ? '0' : '10px';
          const content = box.querySelector('.intro-melody-content');
          if(content) content.style.display = isNowCollapsed ? 'none' : 'block';
          const chevron = box.querySelector('.intro-chevron-icon');
          if(chevron) chevron.style.transform = isNowCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)';
          let hint = box.querySelector('.intro-collapsed-hint');
          if(isNowCollapsed){
            if(!hint){
              hint = document.createElement('span');
              hint.className = 'intro-collapsed-hint';
              hint.style.cssText = 'font-size:10px;font-weight:600;color:var(--text-dim);letter-spacing:0.4px;text-transform:none;opacity:0.75;';
              hint.textContent = '(Tap to view)';
              const wrap = box.querySelector('.intro-melody-toggle') || header;
              if(wrap) wrap.appendChild(hint);
            }
          } else if(hint){
            hint.remove();
          }
          if(s){
            s.introMelodyCollapsed = isNowCollapsed;
            Store.saveSong(s).catch(()=>{});
          }
        }
        return;
      }
      const btn = e.target.closest('#btn-open-cue-editor, .btn-open-cue-editor');
      if(btn){
        e.preventDefault();
        e.stopPropagation();
        cueEditHandler(btn);
      }
    });
  }
  const editCueBtn = document.getElementById('btn-edit-cue');
  if(editCueBtn){
    editCueBtn.onclick = ()=>{
      state.editingCueChords = !state.editingCueChords;
      renderViewer();
    };
  }
  document.querySelectorAll('.cue-chord-input').forEach(inp=>{
    inp.oninput = (e)=>{
      saveCueChordText(inp.dataset.cueId, e.target.value);
    };
  });
  // (2026-07-13) wire cue piano keys & 1st/2nd note mode with flats preference; prev: sharps
  const syncCuePianoDom = ()=>{
    const mode = getCueNoteMode();
    const keyIdx = getCueKeyIdx();
    const activeNoteIdx = mode === '1st' ? (keyIdx + 4) % 12 : keyIdx;
    const preferFlat = getCueAccidentalsPref() === 'flats';
    const keyName = spellNote(keyIdx, preferFlat);
    const semis = getCueSemis();
    document.querySelectorAll('.cue-note-circle-btn').forEach(btn=>{
      btn.classList.toggle('selected', btn.dataset.noteMode === mode);
    });
    document.querySelectorAll('.cue-key-readout').forEach(el=>{ el.textContent = keyName; });
    document.querySelectorAll('.cue-piano-key').forEach(btn=>{
      // (2026-07-13) match pitch class mod 12 for top C5 key; prev: exact idx
      btn.classList.toggle('is-active', (parseInt(btn.dataset.pianoNote, 10) % 12) === activeNoteIdx);
      if(btn.classList.contains('black-key')){
        const nIdx = parseInt(btn.dataset.pianoNote, 10);
        const span = btn.querySelector('span');
        if(span && !isNaN(nIdx)) span.textContent = spellNote(nIdx, preferFlat);
      }
    });
    // (2026-07-13) play cue chords when piano/chord tray is open instead of opening diagram; prev: always diagram
    document.querySelectorAll('.cue-chord-row[data-base-chords]').forEach(row=>{
      const base = row.getAttribute('data-base-chords') || '';
      const transposed = transposeSpacedChordLine(base, semis, preferFlat);
      row.innerHTML = renderChordLine('>' + transposed);
      row.querySelectorAll('.chord-tok').forEach(el=>{
        el.onpointerdown = (e)=>{
          const ch = el.dataset.chord;
          if(!ch) return;
          const isPlayMode = state.showStickyPiano && (state.stickyTrayMode === 'piano' || (state.stickyTrayMode === 'chords' && state.chordTapAction !== 'diagram'));
          if(isPlayMode){
            e.stopPropagation();
            playPianoChord(ch);
            const r = document.getElementById('sticky-piano-readout');
            if(r) r.textContent = ch;
          }
        };
        el.onclick = (e)=>{
          const ch = el.dataset.chord;
          if(!ch) return;
          const isPlayMode = state.showStickyPiano && (state.stickyTrayMode === 'piano' || (state.stickyTrayMode === 'chords' && state.chordTapAction !== 'diagram'));
          if(isPlayMode){ e.stopPropagation(); return; }
          state.modal = {type:'chord', chord: ch};
          renderViewer();
        };
      });
    });
  };
  syncCuePianoDom();

  // (2026-07-13) wire clickable notepad star with favorites toast; prev: none
  const starFavBtn = document.querySelector(`.song-fav-star-btn[data-viewer-fav-id="${song.id}"]`);
  if(starFavBtn){
    starFavBtn.onclick = async (e)=>{
      e.stopPropagation();
      song.favorite = !song.favorite;
      starFavBtn.innerHTML = iconStar(!!song.favorite);
      starFavBtn.title = song.favorite ? 'Remove from favorites' : 'Add to favorites';
      await Store.saveSong(song).catch(()=>{});
      try{ LocalAdapter.save('song:' + song.id, song); }catch(err){}
      // (2026-07-13) add Undo button to favorites snackbar; prev: plain toast
      const addedFav = !!song.favorite;
      showToast(addedFav ? 'Added to favorites' : 'Removed from favorites', {
        undo: async ()=>{
          song.favorite = !addedFav;
          const b = document.querySelector(`.song-fav-star-btn[data-viewer-fav-id="${song.id}"]`);
          if(b){ b.innerHTML = iconStar(!!song.favorite); b.title = song.favorite ? 'Remove from favorites' : 'Add to favorites'; }
          await Store.saveSong(song).catch(()=>{});
          try{ LocalAdapter.save('song:' + song.id, song); }catch(e){}
          showToast(song.favorite ? 'Restored to favorites' : 'Removed from favorites');
        }
      });
    };
  }
  document.querySelectorAll('.cue-note-circle-btn').forEach(btn=>{
    btn.onclick = ()=>{
      state.cueNoteMode = btn.dataset.noteMode === '1st' ? '1st' : '2nd';
      syncCuePianoDom();
    };
  });
  // (2026-07-13) enable glissando drag across Key Finder piano keys; prev: single tap only
  document.querySelectorAll('.cue-piano-keyboard').forEach(kbEl => {
    let cueDragging = false;
    let lastCueKey = null;
    const hitCueKey = (x, y)=>{
      const el = document.elementFromPoint(x, y);
      return el ? el.closest('.cue-piano-key[data-piano-note]') : null;
    };
    kbEl.addEventListener('pointerdown', (e)=>{
      const k = hitCueKey(e.clientX, e.clientY);
      if(!k) return;
      cueDragging = true;
      lastCueKey = k;
    }, true);
    kbEl.addEventListener('pointermove', (e)=>{
      if(!cueDragging) return;
      const k = hitCueKey(e.clientX, e.clientY);
      if(k && k !== lastCueKey){
        lastCueKey = k;
        if(e.cancelable) e.preventDefault();
        k.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      }
    }, { passive: false });
    const stopCueDrag = ()=>{ cueDragging = false; lastCueKey = null; };
    kbEl.addEventListener('pointerup', stopCueDrag);
    kbEl.addEventListener('pointercancel', stopCueDrag);
  });
  document.querySelectorAll('.cue-piano-key').forEach(btn=>{
    let touched = false;
    const triggerKey = (e)=>{
      if(e && e.stopPropagation) e.stopPropagation();
      const noteIdx = parseInt(btn.dataset.pianoNote, 10);
      if(isNaN(noteIdx)) return;
      // (2026-07-13) skip scroll-to-top on Pasiuna preface piano; prev: forced top
      state.autoscroll = false;
      stopAutoscroll();
      const ppBtn = document.getElementById('btn-playpause');
      if(ppBtn) ppBtn.innerHTML = iconPlay();
      const isPasiuna = !!(song && (song.id === 'lit-preface' || /pasiuna/i.test(song.title || '')));
      if(chartWrap && !isPasiuna){
        chartWrap.scrollTop = 0;
        autoscrollFloatPos = 0;
      }
      playPianoNote(noteIdx);
      const mode = getCueNoteMode();
      // (2026-07-13) normalize pitch class mod 12 for top C5 key; prev: raw noteIdx
      const pc = ((noteIdx % 12) + 12) % 12;
      state.cueKeyIdx = mode === '1st' ? (pc - 4 + 12) % 12 : pc;
      syncCuePianoDom();
    };
    btn.addEventListener('touchstart', (e)=>{
      touched = true;
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
      triggerKey(e);
    }, {passive:false});
    btn.addEventListener('touchend', (e)=>{
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
    }, {passive:false});
    btn.addEventListener('touchmove', (e)=>{
      e.stopPropagation();
    }, {passive:false});
    btn.addEventListener('mousedown', (e)=>{
      e.stopPropagation();
      if(touched){ touched = false; return; }
      triggerKey(e);
    });
  });
  const toggleDoxBtn = document.getElementById('btn-toggle-doxology');
  if(toggleDoxBtn){
    toggleDoxBtn.onclick = ()=>{
      state.hideDoxology = !state.hideDoxology;
      renderViewer();
    };
  }
  // (2026-07-13) block song swipe on piano & cue card touches; prev: accidental swipe
  const viewerBodyEl = document.querySelector('.viewer-body');
  if(viewerBodyEl){
    let startX = 0, startY = 0, startTime = 0;
    // (2026-07-13) translate carousel slider track to peek adjacent slide; prev: chartWrap
    let isSwipeDrag = false, swipeStartX = 0, swipeStartY = 0, swipeDx = 0, swipeStartT = 0;
    const sliderTrack = document.getElementById('viewer-slider-track');
    const resetPeek = ()=>{
      if(sliderTrack){
        sliderTrack.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
        sliderTrack.style.transform = 'translate3d(0, 0, 0)';
        setTimeout(()=>{ if(sliderTrack) sliderTrack.style.transition = ''; }, 240);
      }
    };
    // (2026-07-13) allow swipe on cues; prev: blocked .masspart-cue-card
    const handleSwipeStart = (clientX, clientY, target)=>{
      if(target.closest('.cue-piano-key, .speed-slider-wrap, .scroll-square, button, select, input, textarea, a, .staff-play-btn, .intro-melody-box, .cue-toggle-btn, .sticky-piano-tray, .sticky-piano-key')){
        return false;
      }
      isSwipeDrag = true;
      swipeStartX = clientX;
      swipeStartY = clientY;
      swipeDx = 0;
      swipeStartT = Date.now();
      if(sliderTrack) sliderTrack.style.transition = 'none';
      return true;
    };
    const handleSwipeMove = (clientX, clientY)=>{
      if(!isSwipeDrag) return;
      const dx = clientX - swipeStartX;
      const dy = clientY - swipeStartY;
      if(Math.abs(dy) > Math.abs(dx) * 1.5 && Math.abs(dy) > 15){
        isSwipeDrag = false;
        resetPeek();
        return;
      }
      swipeDx = dx;
      if(sliderTrack){
        const resist = (dx < 0 && !nextSong) || (dx > 0 && !prevSong) ? 0.18 : 0.82;
        sliderTrack.style.transform = `translate3d(${(dx * resist).toFixed(1)}px, 0, 0)`;
      }
    };
    const handleSwipeEnd = ()=>{
      if(!isSwipeDrag) return;
      isSwipeDrag = false;
      const dt = Date.now() - swipeStartT;
      if(dt < 800 && Math.abs(swipeDx) > 40){
        if(swipeDx < 0 && nextSong){
          if(sliderTrack){
            sliderTrack.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
            sliderTrack.style.transform = 'translate3d(-100%, 0, 0)';
          }
          setTimeout(()=> openViewer(nextSong.id, state.cameFromSetlistId, nextSong._viewerMassPart), 180);
          return;
        } else if(swipeDx > 0 && prevSong){
          if(sliderTrack){
            sliderTrack.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
            sliderTrack.style.transform = 'translate3d(100%, 0, 0)';
          }
          setTimeout(()=> openViewer(prevSong.id, state.cameFromSetlistId, prevSong._viewerMassPart), 180);
          return;
        }
      }
      resetPeek();
    };

    viewerBodyEl.addEventListener('touchstart', (e)=>{
      if(e.touches && e.touches.length === 1) handleSwipeStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, {passive:true});
    viewerBodyEl.addEventListener('touchmove', (e)=>{
      if(e.touches && e.touches.length === 1) handleSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
    }, {passive:true});
    viewerBodyEl.addEventListener('touchend', handleSwipeEnd, {passive:true});

    viewerBodyEl.addEventListener('mousedown', (e)=>{
      if(e.button !== 0) return;
      if(handleSwipeStart(e.clientX, e.clientY, e.target)){
        const onMouseMove = (me)=> handleSwipeMove(me.clientX, me.clientY);
        const onMouseUp = ()=>{
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
          handleSwipeEnd();
        };
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
      }
    });
  }
  document.onkeydown = (e)=>{
    if(state.view==='viewer' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){
      if(e.key==='ArrowLeft' && prevSong) openViewer(prevSong.id, state.cameFromSetlistId, prevSong._viewerMassPart);
      if(e.key==='ArrowRight' && nextSong) openViewer(nextSong.id, state.cameFromSetlistId, nextSong._viewerMassPart);
    }
  };
  document.getElementById('btn-adjust').onclick = ()=>{ state.modal = {type:'adjust', id:song.id}; renderViewer(); };
  // (2026-07-13) reset song scroll position on restart; prev: retained scroll
  document.querySelectorAll('#btn-restart, #btn-slider-restart, .playbar-restart').forEach(btn => { btn.onclick = ()=>{
    if(state.songScrollPositions) state.songScrollPositions[song.id] = 0;
    chartWrap.scrollTo({top:0, behavior:'smooth'});
    autoscrollFloatPos = 0;
    lastUserScrollAt = 0;
    autoscrollTopDelayUntil = performance.now() + 2000;
    startAutoscroll(song, false);
    // (2026-07-13) show pause icon immediately during top wait; prev: play icon
    const pb = document.getElementById('btn-playpause');
    if(pb) pb.innerHTML = iconPause();
  }; });
  // (2026-07-13) show pause icon immediately when starting at top; prev: stayed play
  const playBtn = document.getElementById('btn-playpause');
  if(playBtn){
    playBtn.onclick = ()=>{
      if(state.autoscroll){
        stopAutoscroll();
        playBtn.innerHTML = iconPlay();
        setSongAutoscrollEnabled(song, false);
      } else {
        // (2026-07-13) single-tap play starts immediately & saves per-device; prev: unsaved
        if(chartWrap && chartWrap.scrollTop <= 5) autoscrollFloatPos = 0;
        startAutoscroll(song, true);
        playBtn.innerHTML = iconPause();
        setSongAutoscrollEnabled(song, true);
      }
    };
  }
  
  // (2026-07-13) toggle scroll overlay visibility via speed button; prev: slider only
  const speedToggleBtn = document.getElementById('btn-speed-toggle');
  if(speedToggleBtn){
    speedToggleBtn.onclick = ()=>{
      state.showSpeedControls = state.showSpeedControls === false ? true : false;
      const overlay = document.getElementById('scroll-overlay');
      if(overlay) overlay.classList.toggle('hidden', !state.showSpeedControls);
      speedToggleBtn.classList.toggle('active', state.showSpeedControls);
      showSpeedSliderTemporarily(1500);
    };
  }

  const speedSlider = document.getElementById('speed-range-slider');
  if(speedSlider){
    // (2026-07-13) wire debounced per-song speed save to database; prev: un-debounced
    speedSlider.oninput = (e)=>{
      showSpeedSliderTemporarily(2000);
      setSongScrollSpeed(song, parseInt(e.target.value, 10) || 30);
    };
    speedSlider.onchange = (e)=>{
      setSongScrollSpeed(song, parseInt(e.target.value, 10) || 30, true);
    };
  }

  // (2026-07-13) fire Tap:Play on touchstart/mousedown for 0ms latency; prev: onclick release
  // (2026-07-13) fire lyric chord play on pointerdown (0ms delay); prev: onclick
  const wireChartChordClicks = ()=>{
    const chartContent = document.getElementById('chart-scroll-content');
    const chartToks = chartContent ? Array.from(chartContent.querySelectorAll('.chord-tok')) : [];
    // (2026-07-13) tap plays chord & long-press shows diagram in piano/chord mode; prev: tap only
    document.querySelectorAll('.chord-tok').forEach(el => {
      let lpTimer = null;
      let lpFired = false;
      let startX = 0, startY = 0;
      const cancelLp = ()=>{ if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; } };
      el.onpointerdown = (e)=>{
        const ch = el.dataset.chord;
        if(!ch) return;
        lpFired = false;
        startX = e.clientX || 0;
        startY = e.clientY || 0;
        const isPlayMode = state.showStickyPiano && (state.stickyTrayMode === 'piano' || (state.stickyTrayMode === 'chords' && state.chordTapAction !== 'diagram'));
        if(isPlayMode){
          e.stopPropagation();
          cancelLp();
          // (2026-07-13) require 4.2s hold for diagram in chord/piano mode; prev: 380ms
          lpTimer = setTimeout(()=>{
            lpTimer = null;
            lpFired = true;
            state.modal = { type: 'chord', chord: ch };
            renderViewer();
          }, 4200);
          if(state.stickyTrayMode === 'piano'){
            playPianoChord(ch);
            const r = document.getElementById('sticky-piano-readout');
            if(r) r.textContent = ch;
          } else {
            const idx = chartToks.indexOf(el);
            if(idx >= 0 && typeof window._jumpChordFollowTo === 'function'){
              window._jumpChordFollowTo(idx, true);
            } else {
              playPianoChord(ch);
              const r = document.getElementById('sticky-piano-readout');
              if(r) r.textContent = ch;
            }
          }
        }
      };
      el.onpointermove = (e)=>{
        if(lpTimer && (Math.abs((e.clientX||0)-startX) > 10 || Math.abs((e.clientY||0)-startY) > 10)) cancelLp();
      };
      el.onpointerup = cancelLp;
      el.onpointercancel = cancelLp;
      el.onpointerleave = cancelLp;
      // (2026-07-13) suppress OS 500ms contextmenu so 4.2s hold works cleanly; prev: opened early
      el.oncontextmenu = (e)=>{
        if(state.showStickyPiano){
          e.preventDefault();
          e.stopPropagation();
        }
      };
      el.onclick = (e)=>{
        const ch = el.dataset.chord;
        if(!ch) return;
        if(lpFired){ e.stopPropagation(); lpFired = false; return; }
        if(state.showStickyPiano && (state.stickyTrayMode === 'piano' || (state.stickyTrayMode === 'chords' && state.chordTapAction !== 'diagram'))){
          e.stopPropagation();
          return;
        }
        state.modal = { type: 'chord', chord: ch };
        renderViewer();
      };
    });
  };
  wireChartChordClicks();
  window._wireChartChordClicks = wireChartChordClicks;
  document.querySelectorAll('[data-staff-note]').forEach(el=>{
    el.onclick = ()=>{
      const raw = el.dataset.staffNote || '';
      const semis = raw.split(',').map(s=>parseInt(s.trim(), 10)).filter(n=>!isNaN(n));
      semis.forEach(semi => playPianoNote(semi));
    };
  });
  wireModal();

  /* Big transparent square buttons on the right: hold/tap continuous speed adjustment */
  wireSpeedSquare(document.getElementById('tri-up'), song, +1);
  wireSpeedSquare(document.getElementById('tri-down'), song, -1);

  /* Pinch-to-zoom directly on chart-wrap: reflows text incrementally and saves per-song. */
  wirePinchZoom(chartWrap, chartBody, song);

  // (2026-07-13) mark user scroll interactions; prev: touchmove/wheel only
  const markUserScroll = ()=>{
    lastUserScrollAt = performance.now();
    const sc = document.getElementById('chart-scroll-content');
    if(sc) sc.style.transform = 'none';
  };
  chartWrap.addEventListener('touchmove', markUserScroll, {passive:true});
  chartWrap.addEventListener('wheel', markUserScroll, {passive:true});
  chartWrap.addEventListener('pointerdown', markUserScroll, {passive:true});
  // (2026-07-13) update song scroll cache on scroll; prev: unrecorded
  chartWrap.addEventListener('scroll', ()=>{
    if(!state.songScrollPositions) state.songScrollPositions = {};
    state.songScrollPositions[song.id] = chartWrap.scrollTop;
    if(isProgrammaticAutoscroll) return;
    const isAutoscrollStep = Math.abs(chartWrap.scrollTop - Math.floor(autoscrollFloatPos)) <= 1 && (performance.now() - lastUserScrollAt > 600);
    if(isAutoscrollStep) return;

    if(chartWrap.scrollTop <= 5){
      if(state.autoscroll && (autoscrollFloatPos > 15 || (performance.now() - lastUserScrollAt < 600 && lastUserScrollAt > 0))){
        autoscrollTopDelayUntil = performance.now() + 2000;
        autoscrollFloatPos = 0;
        autoscrollIconSynced = false;
        const sc = document.getElementById('chart-scroll-content');
        if(sc) sc.style.transform = 'none';
        // (2026-07-13) keep pause icon at top while autoscroll stays on; prev: showed play
        const pb = document.getElementById('btn-playpause');
        if(pb) pb.innerHTML = iconPause();
        if(!autoscrollRAF) startAutoscroll(song, false);
      }
    }
    if(Math.abs(chartWrap.scrollTop - Math.floor(autoscrollFloatPos)) > 18){
      lastUserScrollAt = performance.now();
      const sc = document.getElementById('chart-scroll-content');
      if(sc) sc.style.transform = 'none';
    }
  }, {passive:true});

  if(state.autoscroll && !autoscrollRAF){
    startAutoscroll(song, performance.now() >= autoscrollTopDelayUntil);
  }

  // (2026-07-13) wire sticky piano toggle, key audio, and corner triple tap; prev: none
  // (2026-07-13) upgraded Mass Service Timer with 8:30am/3:30pm/5pm presets & reminders; prev: basic timer
  const clockPill = document.getElementById('viewer-clock-pill');
  if(clockPill){
    const formatMassCountdown = (diffSec)=>{
      const hrs = Math.floor(diffSec / 3600);
      const mins = Math.floor((diffSec % 3600) / 60);
      const secs = diffSec % 60;
      if(hrs > 0) return hrs + 'h ' + String(mins).padStart(2,'0') + 'm';
      return String(mins).padStart(2,'0') + ':' + String(secs).padStart(2,'0');
    };
    const scheduleMassClockTime = (hh, mm, label)=>{
      const dt = new Date();
      dt.setHours(hh, mm, 0, 0);
      if(dt.getTime() <= Date.now()) dt.setDate(dt.getDate() + 1);
      localStorage.setItem('ui:massTimerTarget', String(dt.getTime()));
      localStorage.setItem('ui:massTimerLabel', label || dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      localStorage.removeItem('ui:massTimerNotified');
    };
    const checkMassReminders = (targetTs, diffSec)=>{
      if(state.viewerDisplayMode === 'ppt') return;
      const key = String(targetTs);
      let fired = {};
      try{ fired = JSON.parse(localStorage.getItem('ui:massTimerNotified') || '{}') || {}; }catch(e){}
      if(fired._t !== key) fired = { _t: key };
      const label = localStorage.getItem('ui:massTimerLabel') || 'Mass';
      let msg = '';
      if(diffSec <= 0 && !fired.m0){ fired.m0 = 1; msg = label + ' is starting now!'; }
      else if(diffSec > 0 && diffSec <= 60 && !fired.m1){ fired.m1 = 1; msg = label + ' starts in 1 minute!'; }
      else if(diffSec > 60 && diffSec <= 300 && !fired.m5){ fired.m5 = 1; msg = label + ' starts in 5 minutes — get ready'; }
      if(msg){
        try{ localStorage.setItem('ui:massTimerNotified', JSON.stringify(fired)); }catch(e){}
        showToast(msg);
      }
    };
    const updateClockText = ()=>{
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const targetTs = parseInt(localStorage.getItem('ui:massTimerTarget') || '0', 10);
      clockPill.classList.remove('is-countdown-warn', 'is-countdown-done');
      if(targetTs > 0){
        const diffSec = Math.ceil((targetTs - Date.now()) / 1000);
        checkMassReminders(targetTs, diffSec);
        if(diffSec <= 0){
          clockPill.textContent = timeStr + ' · MASS TIME';
          clockPill.classList.add('is-countdown-done');
        } else {
          clockPill.textContent = timeStr + ' · ' + formatMassCountdown(diffSec);
          if(diffSec <= 300) clockPill.classList.add('is-countdown-warn');
        }
      } else {
        clockPill.textContent = timeStr;
      }
    };
    // (2026-07-13) seat viewer clock pill above piano tray or psalm split panel; prev: overlapped keys/lyrics
    const syncClockPosition = ()=>{
      const mainCol = document.getElementById('viewer-main-content');
      if(!mainCol || !clockPill) return;
      let bottomPx = 12;
      const pianoTray = document.getElementById('sticky-piano-tray');
      const psalmPanel = document.getElementById('psalm-split-panel');
      // (2026-07-13) check .is-visible on sticky-piano-tray for live clock positioning; prev: wrong class is-open
      if(state.showStickyPiano && pianoTray && pianoTray.classList.contains('is-visible') && pianoTray.offsetHeight > 0){
        bottomPx = Math.max(bottomPx, pianoTray.offsetHeight + 10);
      }
      if(psalmPanel && psalmPanel.offsetHeight > 0 && getComputedStyle(psalmPanel).display !== 'none'){
        bottomPx = Math.max(bottomPx, psalmPanel.offsetHeight + 10);
      }
      // (2026-07-13) only write bottom when changed to prevent autoscroll jitter; prev: wrote every tick
      const nextVal = bottomPx + 'px';
      if(clockPill.dataset.lastBottom !== nextVal){
        clockPill.dataset.lastBottom = nextVal;
        clockPill.style.bottom = nextVal;
      }
      const pop = document.getElementById('viewer-clock-popover');
      if(pop){
        const popVal = (bottomPx + 38) + 'px';
        if(pop.dataset.lastBottom !== popVal){
          pop.dataset.lastBottom = popVal;
          pop.style.bottom = popVal;
        }
      }
    };
    window._syncViewerClockPos = syncClockPosition;
    updateClockText();
    syncClockPosition();
    requestAnimationFrame(syncClockPosition);
    if(window._viewerClockInterval) clearInterval(window._viewerClockInterval);
    window._viewerClockInterval = setInterval(()=>{
      if(!document.getElementById('viewer-clock-pill')){ clearInterval(window._viewerClockInterval); return; }
      updateClockText();
    }, 1000);
    clockPill.onclick = (e)=>{
      e.stopPropagation();
      const existing = document.getElementById('viewer-clock-popover');
      if(existing){ existing.remove(); return; }
      const targetTs = parseInt(localStorage.getItem('ui:massTimerTarget') || '0', 10);
      const activeLabel = targetTs > 0 ? (localStorage.getItem('ui:massTimerLabel') || 'Active') : 'Off';
      const pop = document.createElement('div');
      pop.id = 'viewer-clock-popover';
      pop.className = 'viewer-clock-popover';
      pop.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="font-size:13px;font-weight:800;color:var(--text);">Mass Service Timer</div>
          <span style="font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.08);color:${targetTs>0?'var(--chord)':'var(--text-dim)'};">${escapeHtml(activeLabel)}</span>
        </div>
        <div class="viewer-clock-sec-label">Mass Schedule Presets</div>
        <div class="viewer-clock-schedule-grid">
          <button type="button" data-mass-hm="8:30" data-mass-lbl="8:30 AM Mass">8:30 AM</button>
          <button type="button" data-mass-hm="15:30" data-mass-lbl="3:30 PM Mass">3:30 PM</button>
          <button type="button" data-mass-hm="17:00" data-mass-lbl="5:00 PM Mass">5:00 PM</button>
        </div>
        <div class="viewer-clock-sec-label">Quick Countdown</div>
        <div class="viewer-clock-presets">
          <button type="button" data-timer-min="5">5m</button>
          <button type="button" data-timer-min="10">10m</button>
          <button type="button" data-timer-min="15">15m</button>
          <button type="button" data-timer-min="30">30m</button>
        </div>
        <div class="viewer-clock-sec-label">Custom Mass Time</div>
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="time" id="viewer-clock-time-in" class="viewer-clock-time-input" />
          <button type="button" id="viewer-clock-set-time" style="padding:7px 13px;border-radius:10px;background:var(--accent);color:#0b101a;border:none;font-size:12px;font-weight:800;cursor:pointer;">Set</button>
        </div>
        <div style="font-size:10.5px;color:var(--text-dim);line-height:1.3;">Reminds you at 5 min, 1 min, and Mass start (hidden in PPT mode).</div>
        <div style="display:flex;justify-content:space-between;gap:6px;padding-top:2px;">
          <button type="button" id="viewer-clock-clear" style="flex:1;padding:6px;border-radius:9px;background:var(--bg-elev2);border:1px solid var(--line);color:var(--text-dim);font-size:11.5px;font-weight:700;cursor:pointer;">Clear Timer</button>
          <button type="button" id="viewer-clock-hide" style="flex:1;padding:6px;border-radius:9px;background:var(--bg-elev2);border:1px solid var(--line);color:var(--text-dim);font-size:11.5px;font-weight:700;cursor:pointer;">Hide Clock</button>
        </div>`;
      const mainCol = document.getElementById('viewer-main-content');
      // (2026-07-13) sync timer popover bottom immediately on open; prev: jumped on 1s tick
      if(mainCol) mainCol.appendChild(pop);
      syncClockPosition();
      pop.addEventListener('click', (ev)=> ev.stopPropagation());
      pop.querySelectorAll('[data-mass-hm]').forEach(b=>{
        b.onclick = ()=>{
          const [hh, mm] = b.getAttribute('data-mass-hm').split(':').map(Number);
          const lbl = b.getAttribute('data-mass-lbl');
          scheduleMassClockTime(hh, mm, lbl);
          updateClockText(); pop.remove();
          showToast('Reminder set for ' + lbl);
        };
      });
      pop.querySelectorAll('[data-timer-min]').forEach(b=>{
        b.onclick = ()=>{
          const mins = parseInt(b.getAttribute('data-timer-min'), 10);
          localStorage.setItem('ui:massTimerTarget', String(Date.now() + mins * 60000));
          localStorage.setItem('ui:massTimerLabel', mins + 'm Timer');
          localStorage.removeItem('ui:massTimerNotified');
          updateClockText(); pop.remove();
          showToast('Countdown set for ' + mins + ' minutes');
        };
      });
      pop.querySelector('#viewer-clock-set-time').onclick = ()=>{
        const v = pop.querySelector('#viewer-clock-time-in').value;
        if(!v) return;
        const [hh, mm] = v.split(':').map(Number);
        const dt = new Date(); dt.setHours(hh, mm, 0, 0);
        const lbl = dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' Mass';
        scheduleMassClockTime(hh, mm, lbl);
        updateClockText(); pop.remove();
        showToast('Reminder set for ' + lbl);
      };
      pop.querySelector('#viewer-clock-clear').onclick = ()=>{
        localStorage.removeItem('ui:massTimerTarget');
        localStorage.removeItem('ui:massTimerLabel');
        localStorage.removeItem('ui:massTimerNotified');
        updateClockText(); pop.remove();
      };
      pop.querySelector('#viewer-clock-hide').onclick = ()=>{
        localStorage.setItem('ui:hideViewerClock', '1');
        clockPill.style.display = 'none';
        pop.remove();
      };
      const closeOutside = ()=>{ pop.remove(); document.removeEventListener('click', closeOutside); };
      setTimeout(()=> document.addEventListener('click', closeOutside), 0);
    };
  }
  // (2026-07-13) wire horizontal PPT mouse shortcuts guide modal; prev: none
  const btnViewerMouseGuide = document.getElementById('btn-viewer-mouse-guide');
  if(btnViewerMouseGuide) btnViewerMouseGuide.onclick = (e)=>{
    e.stopPropagation();
    openPptMouseGuideModal();
  };
  // (2026-07-13) wire horizontal one-tap PPT button; prev: none
  const btnViewerPptQuick = document.getElementById('btn-viewer-ppt-quick');
  if(btnViewerPptQuick) btnViewerPptQuick.onclick = (e)=>{
    e.stopPropagation();
    state.pptReturnMode = state.viewerDisplayMode === 'lyrics' ? 'lyrics' : 'chords';
    state.viewerDisplayMode = 'ppt';
    state.pptLinesPerSlide = getSongPptLines(song);
    state.pptSlideIndex = getFreshPptSlideIndex(song);
    stopAutoscroll();
    state.modal = null;
    renderViewer();
  };
  const btnToggleStickyPiano = document.getElementById('btn-toggle-sticky-piano');
  const btnCloseStickyPiano = document.getElementById('btn-close-sticky-piano');
  // (2026-07-13) wire Follow-Song stepper, All Chords pads & Tap Play/Diagram; prev: pads only
  const getChartChordTokens = ()=>{
    const cc = document.getElementById('chart-scroll-content');
    return cc ? Array.from(cc.querySelectorAll('.chord-tok')) : [];
  };
  // (2026-07-13) keep CURRENT chord playable on beat until NEXT is tapped; prev: auto-advance
  const syncChordFollowUi = ()=>{
    const toks = getChartChordTokens();
    if(toks.length > 0 && state.chordFollowIndex < 0) state.chordFollowIndex = 0;
    if(toks.length > 0 && state.chordFollowIndex >= toks.length) state.chordFollowIndex = toks.length - 1;
    const curIdx = state.chordFollowIndex;
    toks.forEach((el, i) => el.classList.toggle('is-chord-cursor', state.showStickyPiano && state.stickyTrayMode === 'chords' && i === curIdx));
    const nextIdx = curIdx + 1;
    const curLbl = document.getElementById('chord-follow-cur-label');
    const nextLbl = document.getElementById('chord-follow-next-label');
    const prevBtn = document.getElementById('chord-follow-prev');
    const curBtn = document.getElementById('chord-follow-current');
    const nextBtn = document.getElementById('chord-follow-next');
    const qWrap = document.getElementById('chord-follow-queue');
    if(curLbl){
      curLbl.textContent = toks.length > 0 ? (toks[curIdx].dataset.chord || '—') : 'NONE';
    }
    if(nextLbl){
      if(toks.length === 0) nextLbl.textContent = '—';
      else if(nextIdx < toks.length) nextLbl.textContent = toks[nextIdx].dataset.chord || '—';
      else nextLbl.textContent = toks[0].dataset.chord + ' ↺';
    }
    if(prevBtn) prevBtn.disabled = toks.length === 0 || curIdx <= 0;
    if(curBtn) curBtn.disabled = toks.length === 0;
    if(nextBtn) nextBtn.disabled = toks.length === 0;
    if(qWrap){
      const upcoming = [];
      for(let k = 2; k <= 5; k++){
        const idx = curIdx + k;
        if(idx >= 0 && idx < toks.length){
          upcoming.push({ idx, chord: toks[idx].dataset.chord });
        }
      }
      qWrap.innerHTML = upcoming.map(u => `<button type="button" class="chord-follow-q-pill" data-follow-jump="${u.idx}">${escapeHtml(u.chord)}</button>`).join('');
      qWrap.querySelectorAll('.chord-follow-q-pill').forEach(qb => {
        qb.onpointerdown = (e)=>{
          e.stopPropagation();
          if(e.cancelable) e.preventDefault();
          const idx = parseInt(qb.dataset.followJump, 10);
          if(!isNaN(idx)) jumpChordFollowTo(idx, true);
        };
      });
    }
  };
  const jumpChordFollowTo = (idx, shouldPlay)=>{
    const toks = getChartChordTokens();
    if(toks.length === 0) return;
    const clamped = ((idx % toks.length) + toks.length) % toks.length;
    state.chordFollowIndex = clamped;
    if(!state.chordFollowPositions || typeof state.chordFollowPositions !== 'object') state.chordFollowPositions = {};
    state.chordFollowPositions[song.id] = clamped;
    try{ localStorage.setItem('ui:chordFollowPositions', JSON.stringify(state.chordFollowPositions)); }catch(e){}
    const targetEl = toks[clamped];
    const ch = targetEl && targetEl.dataset.chord;
    if(shouldPlay && ch){
      playPianoChord(ch);
    }
    // (2026-07-13) defer UI & scroll updates to next frame so audio fires lag-free; prev: sync DOM
    requestAnimationFrame(()=>{
      if(shouldPlay && ch){
        const readout = document.getElementById('sticky-piano-readout');
        if(readout) readout.textContent = ch;
      }
      syncChordFollowUi();
  if(state.showStickyPiano && state.stickyTrayMode === 'chords') prebakeSongChords(song);
      if(targetEl && chartWrap){
        const wRect = chartWrap.getBoundingClientRect();
        const eRect = targetEl.getBoundingClientRect();
        if(eRect.top < wRect.top + 24 || eRect.bottom > wRect.bottom - 120){
          targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
      }
    });
  };
  window._jumpChordFollowTo = jumpChordFollowTo;
  window._syncChordFollowUi = syncChordFollowUi;

  // (2026-07-13) toggle split class so desktop shows piano + chord player; prev: hid kb
  const syncStickyTrayPanels = ()=>{
    const isChords = state.stickyTrayMode === 'chords';
    const isPads = state.chordPlayerView === 'pads';
    const splitEl = document.getElementById('sticky-tray-split');
    const kb = document.getElementById('sticky-piano-keyboard');
    const cp = document.getElementById('chord-player-pads');
    const fb = document.getElementById('chord-follow-bar');
    const sub = document.getElementById('chord-sub-controls');
    if(splitEl) splitEl.classList.toggle('is-chords-mode', isChords);
    if(kb) kb.style.display = 'flex';
    if(sub) sub.style.display = isChords ? 'inline-flex' : 'none';
    if(fb) fb.style.display = (isChords && !isPads) ? 'flex' : 'none';
    if(cp) cp.style.display = (isChords && isPads) ? 'flex' : 'none';
    document.querySelectorAll('.sticky-tray-mode-btn[data-tray-mode]').forEach(b => {
      b.classList.toggle('is-active', b.dataset.trayMode === state.stickyTrayMode);
    });
    document.querySelectorAll('.sticky-tray-mode-btn[data-cp-view]').forEach(b => {
      b.classList.toggle('is-active', b.dataset.cpView === state.chordPlayerView);
    });
    syncChordFollowUi();
  };
  const setStickyTrayMode = (mode)=>{
    state.stickyTrayMode = mode === 'chords' ? 'chords' : 'piano';
    try{ localStorage.setItem('ui:stickyTrayMode', state.stickyTrayMode); }catch(e){}
    const readout = document.getElementById('sticky-piano-readout');
    if(readout) readout.textContent = state.stickyTrayMode === 'chords' ? 'Ready' : 'Tap key';
    syncStickyTrayPanels();
  };
  const toggleStickyPiano = (targetMode)=>{
    // (2026-07-13) disable chord/piano tray toggle for allseasonschoir; prev: allowed
    if(isPptOnlyUser()){ state.showStickyPiano = false; return; }
    if(targetMode && state.showStickyPiano && state.stickyTrayMode !== targetMode){
      setStickyTrayMode(targetMode);
      return;
    }
    if(targetMode) setStickyTrayMode(targetMode);
    state.showStickyPiano = !state.showStickyPiano;
    try{ localStorage.setItem('ui:showStickyPiano', state.showStickyPiano ? '1' : '0'); }catch(e){}
    const tray = document.getElementById('sticky-piano-tray');
    if(tray) tray.classList.toggle('is-visible', !!state.showStickyPiano);
    if(typeof window._syncViewerClockPos === 'function') requestAnimationFrame(window._syncViewerClockPos);
    if(btnToggleStickyPiano){
      btnToggleStickyPiano.classList.toggle('is-active', !!state.showStickyPiano);
      btnToggleStickyPiano.style.color = state.showStickyPiano ? 'var(--chord)' : '';
    }
  };
  if(btnToggleStickyPiano) btnToggleStickyPiano.onclick = (e)=>{ e.stopPropagation(); toggleStickyPiano(); };
  if(btnCloseStickyPiano) btnCloseStickyPiano.onclick = (e)=>{ e.stopPropagation(); toggleStickyPiano(); };
  document.querySelectorAll('.sticky-tray-mode-btn[data-tray-mode]').forEach(b => {
    b.onclick = (e)=>{ e.stopPropagation(); setStickyTrayMode(b.dataset.trayMode); if(typeof window._syncViewerClockPos === 'function') requestAnimationFrame(window._syncViewerClockPos); };
  });
  // (2026-07-13) use single onpointerdown to prevent duplicate chord hits; prev: touch+mouse
  // (2026-07-13) tap plays pad chord & long-press opens chord diagram; prev: tap only
  const wireChordPlayerPads = ()=>{
    document.querySelectorAll('.chord-player-pad[data-chord-pad]').forEach(pad => {
      let lpTimer = null;
      const cancelLp = ()=>{ if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; } };
      pad.onpointerdown = (e)=>{
        e.stopPropagation();
        if(e.cancelable) e.preventDefault();
        const ch = pad.dataset.chordPad;
        if(!ch) return;
        pad.classList.add('is-active');
        setTimeout(()=>pad.classList.remove('is-active'), 200);
        const readout = document.getElementById('sticky-piano-readout');
        if(readout) readout.textContent = ch;
        playPianoChord(ch);
        cancelLp();
        // (2026-07-13) require 4.2s hold on chord pad for diagram; prev: 420ms
        lpTimer = setTimeout(()=>{
          lpTimer = null;
          state.modal = { type: 'chord', chord: ch };
          renderViewer();
        }, 4200);
      };
      pad.onpointerup = cancelLp;
      pad.onpointercancel = cancelLp;
      pad.onpointerleave = cancelLp;
      pad.oncontextmenu = (e)=>{ e.preventDefault(); e.stopPropagation(); };
    });
  };
  wireChordPlayerPads();
  window._wireChordPlayerPads = wireChordPlayerPads;
  document.querySelectorAll('.sticky-tray-mode-btn[data-cp-view]').forEach(b => {
    b.onclick = (e)=>{
      e.stopPropagation();
      state.chordPlayerView = b.dataset.cpView === 'pads' ? 'pads' : 'follow';
      try{ localStorage.setItem('ui:chordPlayerView', state.chordPlayerView); }catch(err){}
      syncStickyTrayPanels();
    };
  });
  const btnTapMode = document.getElementById('btn-chord-tap-mode');
  if(btnTapMode){
    btnTapMode.onclick = (e)=>{
      e.stopPropagation();
      state.chordTapAction = state.chordTapAction === 'diagram' ? 'play' : 'diagram';
      try{ localStorage.setItem('ui:chordTapAction', state.chordTapAction); }catch(err){}
      btnTapMode.textContent = state.chordTapAction === 'diagram' ? 'Tap: Diagram' : 'Tap: Play';
      btnTapMode.classList.toggle('is-diagram', state.chordTapAction === 'diagram');
    };
  }
  const wireInstantPress = (el, fn)=>{
    if(!el) return;
    el.onpointerdown = (e)=>{
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
      fn(e);
    };
  };
  const followCurBtn = document.getElementById('chord-follow-current');
  wireInstantPress(followCurBtn, ()=>{
    if(followCurBtn){ followCurBtn.classList.add('is-active'); setTimeout(()=>followCurBtn.classList.remove('is-active'), 160); }
    const idx = Math.max(0, state.chordFollowIndex);
    jumpChordFollowTo(idx, true);
  });
  const followNextBtn = document.getElementById('chord-follow-next');
  wireInstantPress(followNextBtn, ()=>{
    if(followNextBtn){ followNextBtn.classList.add('is-active'); setTimeout(()=>followNextBtn.classList.remove('is-active'), 160); }
    jumpChordFollowTo(state.chordFollowIndex + 1, true);
  });
  wireInstantPress(document.getElementById('chord-follow-prev'), ()=>{
    if(state.chordFollowIndex > 0) jumpChordFollowTo(state.chordFollowIndex - 1, true);
  });
  syncChordFollowUi();

  // (2026-07-13) enable glissando drag across sticky piano keys; prev: single tap only
  const stickyKbEl = document.getElementById('sticky-piano-keyboard');
  if(stickyKbEl){
    let kbDragging = false;
    let lastKbKey = null;
    const playStickyKeyEl = (btn)=>{
      if(!btn || btn === lastKbKey) return;
      lastKbKey = btn;
      const noteIdx = parseInt(btn.dataset.stickyNote, 10);
      if(isNaN(noteIdx)) return;
      btn.classList.add('is-active');
      setTimeout(()=>btn.classList.remove('is-active'), 220);
      const readout = document.getElementById('sticky-piano-readout');
      if(readout) readout.textContent = btn.dataset.noteLabel || '';
      playPianoNote(noteIdx, 1.4);
    };
    const keyAtPoint = (x, y)=>{
      const el = document.elementFromPoint(x, y);
      return el ? el.closest('.sticky-piano-key[data-sticky-note]') : null;
    };
    stickyKbEl.addEventListener('pointerdown', (e)=>{
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
      kbDragging = true;
      lastKbKey = null;
      try{ stickyKbEl.setPointerCapture(e.pointerId); }catch(err){}
      playStickyKeyEl(keyAtPoint(e.clientX, e.clientY));
    });
    stickyKbEl.addEventListener('pointermove', (e)=>{
      if(!kbDragging) return;
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
      const hit = keyAtPoint(e.clientX, e.clientY);
      if(hit) playStickyKeyEl(hit);
    });
    const endKbDrag = ()=>{ kbDragging = false; lastKbKey = null; };
    stickyKbEl.addEventListener('pointerup', endKbDrag);
    stickyKbEl.addEventListener('pointercancel', endKbDrag);
  }

  // (2026-07-13) double-tap chart corners relative to track (works with sidebar); prev: 3-tap window
  let cornerTapTimes = [];
  let leftCornerTapTimes = [];
  let lastCornerTouchAt = 0;
  const handleCornerCheck = (clientX, clientY)=>{
    const track = document.getElementById('viewer-slider-track');
    const rect = track ? track.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    // (2026-07-13) expand bottom-left/right double-tap zones (170-240px / 26%); prev: fixed 130px
    const zoneW = Math.min(240, Math.max(170, Math.round((rect.right - rect.left) * 0.26)));
    const zoneH = Math.min(220, Math.max(165, Math.round((rect.bottom - (rect.top || 0)) * 0.26)));
    if(clientY < rect.bottom - zoneH) return;
    if(clientX >= rect.right - zoneW){
      const now = Date.now();
      cornerTapTimes.push(now);
      if(cornerTapTimes.length > 2) cornerTapTimes.shift();
      if(cornerTapTimes.length === 2 && (cornerTapTimes[1] - cornerTapTimes[0]) < 600){
        cornerTapTimes = [];
        toggleStickyPiano('piano');
      }
    } else if(clientX <= rect.left + zoneW){
      const now = Date.now();
      leftCornerTapTimes.push(now);
      if(leftCornerTapTimes.length > 2) leftCornerTapTimes.shift();
      if(leftCornerTapTimes.length === 2 && (leftCornerTapTimes[1] - leftCornerTapTimes[0]) < 600){
        leftCornerTapTimes = [];
        toggleStickyPiano('chords');
      }
    }
  };
  const currentSliderTrack = document.getElementById('viewer-slider-track');
  if(currentSliderTrack){
    currentSliderTrack.addEventListener('touchend', (e)=>{
      lastCornerTouchAt = Date.now();
      if(e.changedTouches && e.changedTouches[0]){
        handleCornerCheck(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
      }
    }, { passive: true });
    currentSliderTrack.addEventListener('click', (e)=>{
      if(Date.now() - lastCornerTouchAt < 450) return;
      handleCornerCheck(e.clientX, e.clientY);
    });
  }

  // (2026-07-13) wire Psalm & Prayers of the Faithful split-screen controls; prev: Psalm only
  if(hasSplitResponsePanel(song)){
    const slots = getPsalmSlots(song);
    const activeSlot = (state.psalmActiveSlot >= 0 && state.psalmActiveSlot < slots.length) ? state.psalmActiveSlot : 0;
    const savePsalmLyrics = (txt)=>{
      const nextSlots = getPsalmSlots(song);
      nextSlots[activeSlot] = txt;
      song.psalmSlots = nextSlots;
      if(activeSlot === 0) song.psalmLyrics = txt;
      // (2026-07-13) also sync Prayers of the Faithful edits into song.body; prev: psalmSlots only
      if(isPrayersOfFaithfulSong(song) && String(txt || '').trim()){
        song.body = applyPrayerResponseToBody(song.body || '', txt);
      }
      const idx = state.songs.findIndex(s => s.id === song.id);
      if(idx >= 0) state.songs[idx] = song;
      Store.saveSong(song).catch(()=>{});
    };
    // (2026-07-13) tap switches P1-P10 & long-press deletes that slot with confirmation; prev: x button
    const confirmDeletePsalmSlot = (slotIdx)=>{
      const nextSlots = getPsalmSlots(song);
      if(nextSlots.length <= 1){ showToast('Keep at least 1 Psalm slot'); return; }
      showConfirmModal({
        title: 'Delete Psalm P' + (slotIdx + 1) + '?',
        message: 'Remove Psalm slot P' + (slotIdx + 1) + ' from this song?',
        confirmText: 'Delete',
        danger: true,
        onConfirm: ()=>{
          nextSlots.splice(slotIdx, 1);
          song.psalmSlots = nextSlots;
          song.psalmLyrics = nextSlots[0] || '';
          state.psalmActiveSlot = Math.max(0, Math.min(state.psalmActiveSlot, nextSlots.length - 1));
          state.psalmMiniSlideIndex = 0;
          LocalAdapter.save('song:' + song.id, song);
          Store.saveSong(song).catch(()=>{});
          renderViewer();
          showToast('Deleted Psalm P' + (slotIdx + 1));
        }
      });
    };
    document.querySelectorAll('.psalm-slot-btn[data-psalm-slot]').forEach(btn => {
      let lpTimer = null, lpFired = false;
      const cancelLp = ()=>{ if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; } };
      btn.onpointerdown = (e)=>{
        e.stopPropagation();
        lpFired = false;
        cancelLp();
        const slotIdx = parseInt(btn.dataset.psalmSlot, 10);
        if(isNaN(slotIdx)) return;
        lpTimer = setTimeout(()=>{
          lpTimer = null;
          lpFired = true;
          confirmDeletePsalmSlot(slotIdx);
        }, 480);
      };
      btn.onpointerup = cancelLp;
      btn.onpointercancel = cancelLp;
      btn.onpointermove = cancelLp;
      btn.oncontextmenu = (e)=>{
        e.preventDefault(); e.stopPropagation(); cancelLp();
        const slotIdx = parseInt(btn.dataset.psalmSlot, 10);
        if(!isNaN(slotIdx)) confirmDeletePsalmSlot(slotIdx);
      };
      btn.onclick = (e)=>{
        e.stopPropagation();
        if(lpFired){ lpFired = false; return; }
        const nextSlot = parseInt(btn.dataset.psalmSlot, 10);
        if(isNaN(nextSlot) || nextSlot === activeSlot) return;
        if(state.psalmEditing){
          const ta = document.getElementById('psalm-lyrics-input');
          if(ta) savePsalmLyrics(ta.value);
        }
        state.psalmActiveSlot = nextSlot;
        state.psalmMiniSlideIndex = 0;
        renderViewer();
      };
    });
    const addPsalmSlotBtn = document.getElementById('psalm-slot-add');
    if(addPsalmSlotBtn) addPsalmSlotBtn.onclick = (e)=>{
      e.stopPropagation();
      const nextSlots = getPsalmSlots(song);
      if(nextSlots.length >= 10) return;
      nextSlots.push('');
      song.psalmSlots = nextSlots;
      state.psalmActiveSlot = nextSlots.length - 1;
      state.psalmMiniSlideIndex = 0;
      LocalAdapter.save('song:' + song.id, song);
      Store.saveSong(song).catch(()=>{});
      renderViewer();
      showToast('Added Psalm slot P' + nextSlots.length);
    };
    // (2026-07-13) auto-paste clipboard on Paste button when Psalm slot is empty; prev: opened empty textarea
    const editBtn = document.getElementById('psalm-btn-edit');
    if(editBtn) editBtn.onclick = async ()=>{
      if(state.psalmEditing){
        const ta = document.getElementById('psalm-lyrics-input');
        if(ta) savePsalmLyrics(ta.value);
        state.psalmEditing = false;
        renderViewer();
        return;
      }
      const curSlots = getPsalmSlots(song);
      const isSlotEmpty = !(curSlots[activeSlot] && String(curSlots[activeSlot]).trim());
      if(isSlotEmpty && navigator.clipboard && typeof navigator.clipboard.readText === 'function'){
        try{
          const clip = (await navigator.clipboard.readText() || '').trim();
          if(clip){
            state.psalmPanelCollapsed = false;
            savePsalmLyrics(clip);
            state.psalmEditing = false;
            state.psalmMiniSlideIndex = 0;
            renderViewer();
            showToast('Pasted into Psalm P' + (activeSlot + 1));
            return;
          }
        }catch(e){}
      }
      state.psalmPanelCollapsed = false;
      state.psalmEditing = true;
      renderViewer();
    };
    const saveBtn = document.getElementById('psalm-btn-save');
    if(saveBtn) saveBtn.onclick = ()=>{
      const ta = document.getElementById('psalm-lyrics-input');
      if(ta) savePsalmLyrics(ta.value);
      state.psalmEditing = false;
      state.psalmMiniSlideIndex = 0;
      renderViewer();
    };
    const pasteBtn = document.getElementById('psalm-btn-paste-clip');
    if(pasteBtn) pasteBtn.onclick = async ()=>{
      try{
        const clip = await navigator.clipboard.readText();
        const ta = document.getElementById('psalm-lyrics-input');
        if(ta && clip){ ta.value = clip; savePsalmLyrics(clip); }
      }catch(e){ if(typeof showToast === 'function') showToast('Paste directly into the box'); }
    };

    // (2026-07-13) wire draggable line separator to resize Psalm split panel; prev: fixed height
    const resizerEl = document.getElementById('psalm-split-resizer');
    const panelEl = document.getElementById('psalm-split-panel');
    // (2026-07-13) resize relative to viewer main content; prev: viewer-body-wrap
    const bodyWrapEl = document.getElementById('viewer-main-content') || document.getElementById('viewer-body-wrap') || document.querySelector('.viewer-body');
    if(resizerEl && panelEl && bodyWrapEl){
      let dragging = false;
      const applyHeightAtY = (clientY)=>{
        const rect = bodyWrapEl.getBoundingClientRect();
        if(rect.height <= 0) return;
        const pct = Math.max(14, Math.min(78, ((rect.bottom - clientY) / rect.height) * 100));
        panelEl.style.flex = `0 0 ${pct.toFixed(1)}%`;
        try{ localStorage.setItem('ui:psalmSplitPct:' + getViewerDeviceBucket(), pct.toFixed(1)); }catch(e){}
      };
      const onMove = (e)=>{
        if(!dragging) return;
        const y = e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY;
        if(typeof y === 'number'){
          if(e.cancelable) e.preventDefault();
          applyHeightAtY(y);
        }
      };
      const onStop = ()=>{
        if(dragging){
          dragging = false;
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onStop);
          window.removeEventListener('touchmove', onMove);
          window.removeEventListener('touchend', onStop);
        }
      };
      resizerEl.addEventListener('mousedown', (e)=>{
        dragging = true;
        window.addEventListener('mousemove', onMove, { passive: false });
        window.addEventListener('mouseup', onStop);
      });
      resizerEl.addEventListener('touchstart', (e)=>{
        dragging = true;
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onStop);
      }, { passive: true });
    }

    const miniStage = document.getElementById('psalm-mini-stage');
    if(miniStage){
      let sx = 0, sy = 0, swiped = false, pinching = false, pStartDist = 0, pStartFs = 22, pSaveTimer = null;
      const syncMini = ()=>{
        const nextSlots = getPsalmSlots(song);
        const nextLyrics = (nextSlots[activeSlot] || '').trim();
        const nextSlides = nextLyrics ? buildPptSlides({ title: song.title, body: nextLyrics, _fromSplitPanel: true }, state.psalmMiniLines || 2) : [];
        const nextCur = nextSlides[state.psalmMiniSlideIndex];
        const counterEl = document.getElementById('psalm-mini-counter');
        if(counterEl) counterEl.textContent = `${state.psalmMiniSlideIndex + 1}/${nextSlides.length}`;
        if(nextCur && nextCur.lines && nextCur.lines.length > 0){
          miniStage.innerHTML = nextCur.lines.map(l => `<div class="psalm-mini-lyric">${escapeHtml(String(l).toUpperCase())}</div>`).join('');
        } else {
          miniStage.innerHTML = nextLyrics ? '<div class="psalm-mini-empty"></div>' : `<div class="psalm-mini-empty">Tap Paste to add Psalm ${activeSlot+1} lyrics</div>`;
        }
      };
      miniStage.addEventListener('touchstart', (e)=>{
        if(e.touches.length === 2){
          pinching = true;
          swiped = true;
          pStartDist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
          pStartFs = parseFloat(miniStage.style.fontSize) || 22;
        } else if(e.touches.length === 1){
          sx = e.touches[0].clientX; sy = e.touches[0].clientY; swiped = false;
        }
      }, { passive: true });
      miniStage.addEventListener('touchmove', (e)=>{
        if(pinching && e.touches.length === 2){
          if(e.cancelable) e.preventDefault();
          const dist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
          const nextFs = Math.max(14, Math.min(56, Math.round(pStartFs * (dist / Math.max(10, pStartDist)))));
          miniStage.style.fontSize = nextFs + 'px';
          const b = getViewerDeviceBucket();
          if(!song.psalmMiniFontSizes || typeof song.psalmMiniFontSizes !== 'object') song.psalmMiniFontSizes = {};
          song.psalmMiniFontSizes[b] = nextFs;
          try{ localStorage.setItem('ui:psalmMiniFont:' + b, String(nextFs)); }catch(err){}
          clearTimeout(pSaveTimer);
          pSaveTimer = setTimeout(()=>{ Store.saveSong(song).catch(()=>{}); }, 350);
        }
      }, { passive: false });
      miniStage.addEventListener('touchend', (e)=>{
        if(pinching){
          if(!e.touches || e.touches.length < 2){ pinching = false; setTimeout(()=>{ swiped = false; }, 250); }
          return;
        }
        if(!e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - sx;
        const dy = e.changedTouches[0].clientY - sy;
        // (2026-07-13) skip trailing black slide in mini preview & step P1..P10 on swipe/tap; prev: slide only
        const allSlots = getPsalmSlots(song);
        const curSlides = (function(){ const nl = (allSlots[activeSlot] || '').trim(); return nl ? buildPptSlides({ title: song.title, body: nl }, state.psalmMiniLines || 2).filter(x => !x.isEndBlankSlide) : []; })();
        if(Math.abs(dx) > Math.abs(dy) && Math.abs(dx) >= 35){
          swiped = true;
          if(dx < 0){
            if(state.psalmMiniSlideIndex < curSlides.length - 1){ state.psalmMiniSlideIndex++; syncMini(); }
            else if(activeSlot < allSlots.length - 1){ state.psalmActiveSlot = activeSlot + 1; state.psalmMiniSlideIndex = 0; renderViewer(); }
          } else {
            if(state.psalmMiniSlideIndex > 0){ state.psalmMiniSlideIndex--; syncMini(); }
            else if(activeSlot > 0){ state.psalmActiveSlot = activeSlot - 1; state.psalmMiniSlideIndex = 0; renderViewer(); }
          }
        }
      }, { passive: true });
      // (2026-07-13) tap left/right on mini Psalm stage steps slides & switches saved Psalms; prev: single slot only
      miniStage.onclick = (e)=>{
        if(swiped){ swiped = false; return; }
        const allSlots = getPsalmSlots(song);
        const curSlides = (function(){ const nl = (allSlots[activeSlot] || '').trim(); return nl ? buildPptSlides({ title: song.title, body: nl }, state.psalmMiniLines || 2).filter(x => !x.isEndBlankSlide) : []; })();
        const r = miniStage.getBoundingClientRect();
        const xRatio = (e.clientX - r.left) / Math.max(1, r.width);
        if(xRatio < 0.45){
          if(state.psalmMiniSlideIndex > 0){ state.psalmMiniSlideIndex--; syncMini(); }
          else if(activeSlot > 0){ state.psalmActiveSlot = activeSlot - 1; state.psalmMiniSlideIndex = 0; renderViewer(); }
        } else {
          if(state.psalmMiniSlideIndex < curSlides.length - 1){ state.psalmMiniSlideIndex++; syncMini(); }
          else if(activeSlot < allSlots.length - 1){ state.psalmActiveSlot = activeSlot + 1; state.psalmMiniSlideIndex = 0; renderViewer(); }
        }
      };
    }
  }
  // (2026-07-13) bind PPT overlay swipe & button events; prev: none
  wirePptOverlayEvents(song);
}

/* ---------------- AUTOSCROLL (smooth, rAF-based) ---------------- */
// (2026-07-13) autoscroll state with programmatic flag; prev: local flags
let autoscrollRAF = null, autoscrollLastTs = null, autoscrollFloatPos = 0, lastUserScrollAt = 0, autoscrollTopDelayUntil = 0;
let isProgrammaticAutoscroll = false, autoscrollIconSynced = false;
function pxPerSecondFromSpeed(speed){
  return 0.4 + (speed/100)*35;
}
function startAutoscroll(song, immediate){
  state.autoscroll = true;
  if(autoscrollRAF){
    cancelAnimationFrame(autoscrollRAF);
    autoscrollRAF = null;
  }
  autoscrollLastTs = null;
  const el = document.getElementById('chart-wrap');
  if(el){
    autoscrollFloatPos = el.scrollTop;
  }
  if(immediate){
    autoscrollTopDelayUntil = 0;
    lastUserScrollAt = 0;
    autoscrollIconSynced = true;
  } else {
    // (2026-07-13) 2s initial pause at top before autoscroll starts; prev: 1.5s
    autoscrollTopDelayUntil = performance.now() + 2000;
    autoscrollIconSynced = false;
  }
  // (2026-07-13) sub-pixel continuous smooth glide via transform; prev: Math.round scrollTop
  const step = (ts)=>{
    if(!state.autoscroll){
      autoscrollRAF = null;
      const sc = document.getElementById('chart-scroll-content');
      if(sc) sc.style.transform = 'none';
      return;
    }
    // (2026-07-13) pause autoscroll while modal/overlay open; prev: kept scrolling
    if(state.modal || document.getElementById('modal-bg') || document.querySelector('.modal-backdrop, .modal, .sidebar-backdrop')){
      autoscrollLastTs = ts;
      autoscrollRAF = requestAnimationFrame(step);
      return;
    }
    const chart = document.getElementById('chart-wrap');
    const scrollContent = document.getElementById('chart-scroll-content');
    if(chart){
      if(Math.abs(chart.scrollTop - autoscrollFloatPos) > 25){
        autoscrollFloatPos = chart.scrollTop;
        if(scrollContent) scrollContent.style.transform = 'none';
      }
      if(autoscrollLastTs != null){
        const dt = Math.min((ts - autoscrollLastTs) / 1000, 0.05);
        const activeSong = currentSong() || song;
        const speed = getSongScrollSpeed(activeSong);
        const now = performance.now();
        if(now < autoscrollTopDelayUntil){
          autoscrollFloatPos = chart.scrollTop;
          if(scrollContent) scrollContent.style.transform = 'none';
        } else if(now - lastUserScrollAt < 600){
          autoscrollFloatPos = chart.scrollTop;
          if(scrollContent) scrollContent.style.transform = 'none';
        } else {
          if(!autoscrollIconSynced){
            autoscrollIconSynced = true;
            const pb = document.getElementById('btn-playpause');
            if(pb) pb.innerHTML = iconPause();
          }
          const maxScroll = chart.scrollHeight - chart.clientHeight;
          if(maxScroll > 0 && autoscrollFloatPos < maxScroll){
            autoscrollFloatPos = Math.min(maxScroll, autoscrollFloatPos + pxPerSecondFromSpeed(speed) * dt);
            const baseScroll = Math.floor(autoscrollFloatPos);
            isProgrammaticAutoscroll = true;
            chart.scrollTop = baseScroll;
            isProgrammaticAutoscroll = false;
            const subPx = autoscrollFloatPos - baseScroll;
            if(scrollContent){
              scrollContent.style.transform = `translate3d(0, -${subPx.toFixed(2)}px, 0)`;
            }
          }
        }
      }
      autoscrollLastTs = ts;
    }
    autoscrollRAF = requestAnimationFrame(step);
  };
  autoscrollRAF = requestAnimationFrame(step);
}
function stopAutoscroll(){
  state.autoscroll = false;
  autoscrollTopDelayUntil = 0;
  autoscrollIconSynced = false;
  isProgrammaticAutoscroll = false;
  const scrollContent = document.getElementById('chart-scroll-content');
  if(scrollContent) scrollContent.style.transform = 'none';
  if(autoscrollRAF){
    cancelAnimationFrame(autoscrollRAF);
    autoscrollRAF = null;
  }
}

// (2026-07-13) show speed slider on scroll-square hold & fade after 2s; prev: always shown
let speedSliderFadeTimer = null;
function showSpeedSliderTemporarily(ms){
  const sliderWrap = document.getElementById('speed-slider-wrap');
  if(!sliderWrap) return;
  clearTimeout(speedSliderFadeTimer);
  sliderWrap.classList.remove('hidden');
  if(ms > 0){
    speedSliderFadeTimer = setTimeout(()=>{
      const sw = document.getElementById('speed-slider-wrap');
      if(sw) sw.classList.add('hidden');
    }, ms);
  }
}

// (2026-07-13) save per-song speed to database with debounce; prev: un-debounced
let songSpeedDebounceTimer = null;
function setSongScrollSpeed(song, newSpeed, flush = false){
  if(!song) return;
  const clamped = Math.max(1, Math.min(100, Math.round(newSpeed)));
  // (2026-07-13) store scroll speed per device bucket in Firestore; prev: shared single value
  const bucket = getViewerDeviceBucket();
  if(!song.viewerScrollSpeeds || typeof song.viewerScrollSpeeds !== 'object') song.viewerScrollSpeeds = {};
  song.viewerScrollSpeeds[bucket] = clamped;
  song.viewerScrollSpeed = clamped;
  const idx = state.songs.findIndex(s=>s.id===song.id);
  if(idx >= 0) state.songs[idx] = song;
  try{ LocalAdapter.set('song:' + song.id, JSON.stringify(song)); }catch(e){}

  const onScreenSlider = document.getElementById('speed-range-slider');
  if(onScreenSlider && onScreenSlider.value != clamped) onScreenSlider.value = clamped;
  const onScreenVal = document.getElementById('speed-slider-val');
  if(onScreenVal) onScreenVal.textContent = clamped;
  const adjSlider = document.getElementById('adj-speed-slider');
  if(adjSlider && adjSlider.value != clamped) adjSlider.value = clamped;
  const adjVal = document.getElementById('adj-speed-val');
  if(adjVal) adjVal.textContent = clamped;

  clearTimeout(songSpeedDebounceTimer);
  if(flush){
    Store.saveSong(song).catch(()=>{});
  } else {
    songSpeedDebounceTimer = setTimeout(()=>{
      Store.saveSong(song).catch(()=>{});
    }, 300);
  }
}

// (2026-07-13) update per-song speed via setSongScrollSpeed; prev: un-debounced
function wireSpeedSquare(el, song, direction){
  if(!el) return;
  let intervalId = null;
  const startHold = (e)=>{
    if(e.cancelable) e.preventDefault();
    el.classList.add('is-pressed');
    showSpeedSliderTemporarily(0);
    setSongScrollSpeed(song, getSongScrollSpeed(song) + direction * 3);
    clearInterval(intervalId);
    intervalId = setInterval(()=>{
      setSongScrollSpeed(song, getSongScrollSpeed(song) + direction * 2);
    }, 120);
  };
  const endHold = ()=>{
    if(el.classList.contains('is-pressed')){
      showSpeedSliderTemporarily(2000);
      setSongScrollSpeed(song, getSongScrollSpeed(song), true);
    }
    el.classList.remove('is-pressed');
    clearInterval(intervalId);
  };
  el.addEventListener('touchstart', startHold, {passive:false});
  el.addEventListener('touchend', endHold, {passive:true});
  el.addEventListener('touchcancel', endHold, {passive:true});
  el.addEventListener('mousedown', startHold);
  el.addEventListener('mouseup', endHold);
  el.addEventListener('mouseleave', endHold);
}

// (2026-07-13) scale chart-wrap font-size for all texts; prev: body only
function wirePinchZoom(chartWrap, chartBody, song){
  const target = chartWrap || document.getElementById('chart-wrap') || document.querySelector('.viewer-body');
  if(!target) return;
  let startDist = null, startSize = null;

  const getDist = (t)=>{
    if(!t || t.length < 2) return null;
    return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  };

  const getCurSize = ()=> parseFloat(chartWrap.style.fontSize) || parseFloat(chartBody ? chartBody.style.fontSize : '') || getActiveViewerFontSize(song);

  const saveFinalSize = async ()=>{
    const finalSize = Math.round(getCurSize());
    // (2026-07-13) save pinch font size to active mode; prev: always viewerFontSize
    setActiveViewerFontSize(song, finalSize);
    await Store.saveSong(song);
    const idx = state.songs.findIndex(s=>s.id===song.id);
    if(idx>=0) state.songs[idx] = song;
  };

  target.addEventListener('touchstart', e=>{
    if(e.touches && e.touches.length === 2){
      if(e.cancelable) e.preventDefault();
      startDist = getDist(e.touches);
      startSize = getCurSize();
    } else {
      startDist = null;
      startSize = null;
    }
  }, {passive:false});

  target.addEventListener('touchmove', e=>{
    if(e.touches && e.touches.length === 2){
      if(e.cancelable) e.preventDefault();
      const curDist = getDist(e.touches);
      if(!startDist || !startSize){
        startDist = curDist;
        startSize = getCurSize();
      } else if(curDist && startDist > 0){
        const scale = curDist / startDist;
        const newSize = Math.max(10, Math.min(60, startSize * scale));
        chartWrap.style.fontSize = newSize.toFixed(2) + 'px';
      }
    } else {
      if(startDist){
        saveFinalSize();
        startDist = null;
        startSize = null;
      }
    }
  }, {passive:false});

  target.addEventListener('touchend', async (e)=>{
    if(startDist && (!e.touches || e.touches.length < 2)){
      await saveFinalSize();
      startDist = null;
      startSize = null;
    }
  }, {passive:true});

  target.addEventListener('touchcancel', async ()=>{
    if(startDist){
      await saveFinalSize();
      startDist = null;
      startSize = null;
    }
  }, {passive:true});

  let gestureStartSize = null;
  target.addEventListener('gesturestart', e=>{
    if(e.cancelable) e.preventDefault();
    gestureStartSize = getCurSize();
  }, {passive:false});

  target.addEventListener('gesturechange', e=>{
    if(e.cancelable) e.preventDefault();
    if(gestureStartSize){
      const newSize = Math.max(10, Math.min(60, gestureStartSize * e.scale));
      chartWrap.style.fontSize = newSize.toFixed(2) + 'px';
    }
  }, {passive:false});

  target.addEventListener('gestureend', async e=>{
    if(e.cancelable) e.preventDefault();
    if(gestureStartSize){
      await saveFinalSize();
      gestureStartSize = null;
    }
  }, {passive:false});
}

function startMetronome(bpm, beatsPerBar){
  state.metronomeOn = true;
  metroBeat = 0;
  if(!metroCtx) metroCtx = new (window.AudioContext||window.webkitAudioContext)();
  if(metroCtx.state === 'suspended') metroCtx.resume();
  const interval = 60000/(bpm||90);
  clearInterval(metroTimer);
  const tick = ()=>{
    const t = metroCtx.currentTime;
    const osc = metroCtx.createOscillator();
    const gain = metroCtx.createGain();
    osc.frequency.value = metroBeat===0 ? 1200 : 800;
    gain.gain.setValueAtTime(0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t+0.08);
    osc.connect(gain); gain.connect(metroCtx.destination);
    osc.start(t); osc.stop(t+0.09);
    document.querySelectorAll('.beat-dot').forEach((d,i)=>{
      d.classList.toggle('hit', i===metroBeat);
      d.classList.toggle('accent-hit', i===metroBeat && metroBeat===0);
    });
    metroBeat = (metroBeat+1)%beatsPerBar;
  };
  tick();
  metroTimer = setInterval(tick, interval);
}
function stopMetronome(){ state.metronomeOn=false; clearInterval(metroTimer); }

/* ============================================================
   SLIDE-IN OVERLAY (used for the editor, opened via the FAB)
   ============================================================
   Rather than replacing the whole app view, the editor mounts as a
   full-screen panel that slides in from the right over whatever was
   showing before (list or viewer), and slides back out on close —
   the underlying view is left untouched in the DOM the whole time,
   so closing it is instant with no re-render flicker. */
function mountEditorOverlay(){
  // (2026-07-13) mark body.is-editor-open so FAB & clock pill hide cleanly; prev: overlapped Save
  document.body.classList.add('is-editor-open');
  let overlay = document.getElementById('editor-overlay');
  if(!overlay){
    overlay = document.createElement('div');
    overlay.id = 'editor-overlay';
    overlay.className = 'view-overlay';
    app.appendChild(overlay);
    requestAnimationFrame(()=>{ requestAnimationFrame(()=>{ overlay.classList.add('in'); }); });
  }
  return overlay;
}
function closeEditorOverlay(afterClose){
  const overlay = document.getElementById('editor-overlay');
  if(!overlay){ document.body.classList.remove('is-editor-open'); if(afterClose) afterClose(); return; }
  overlay.style.pointerEvents = 'none';
  overlay.classList.remove('in');
  setTimeout(()=>{
    overlay.remove();
    document.body.classList.remove('is-editor-open');
    if(afterClose) afterClose();
  }, 340);
}

// (2026-07-13) preserve editor origin view for return; prev: forced viewer
// (2026-07-13) guard liturgical dialogue edits to johnpaulinso123@gmail.com; prev: open to all
function canEditLiturgicalDialogues(){
  const em = (typeof firebaseUser !== 'undefined' && firebaseUser && firebaseUser.email) ? firebaseUser.email.toLowerCase().trim() : '';
  return em === 'johnpaulinso123@gmail.com';
}
function openEditor(id, cameFrom){
  if(isPptOnlyUser()){ showToast('All Seasons Choir account is PPT View-Only'); return; }
  if(id){
    const _chkSong = state.songs.find(s => s.id === id);
    if(_chkSong && isUndeletableDialogue(_chkSong) && !canEditLiturgicalDialogues()){
      showToast('Liturgical dialogues can only be edited by the admin account');
      return;
    }
  }
  // (2026-07-13) record current list scroll before opening editor; prev: unrecorded
  const lw = document.getElementById('list-wrap');
  if(lw) state.lastListScroll = lw.scrollTop;
  state.editorCameFrom = cameFrom || (state.view === 'viewer' ? 'viewer' : 'list');
  state.modal = null;
  state.isSavingSong = false;
  document.querySelectorAll('.modal-backdrop, #modal-bg').forEach(el=>el.remove());
  const song = id ? state.songs.find(s=>s.id===id) : null;
  // (2026-07-13) pre-select active folder & mass part on new song; prev: empty []
  const isPersonalDraft = song ? isPersonalSong(song) : (state.libraryMode === 'personal');
  const defaultCats = (!state.filterMassPart && !state.filterFlag && !state.filterSetlistId && state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites' && state.filterCat !== 'Uncategorized') ? [state.filterCat] : [];
  const defaultMassParts = (!isPersonalDraft && state.filterMassPart) ? [state.filterMassPart] : [];
  // (2026-07-13) default new song flag color from opened folder theme; prev: unset flag
  let defaultFlag = state.filterFlag || undefined;
  if(!defaultFlag && defaultCats.length > 0){
    const ftKey = getFolderTheme(defaultCats[0]).key;
    const mappedFlag = ftKey === 'gold' ? 'yellow' : ftKey;
    if(SONG_FLAGS.some(f => f.key === mappedFlag)) defaultFlag = mappedFlag;
  } else if(!defaultFlag && state.filterSetlistId){
    const activeSl = (state.setlists || []).find(sl => String(sl.id) === String(state.filterSetlistId));
    if(activeSl && activeSl.color){
      const mappedFlag = activeSl.color === 'gold' ? 'yellow' : activeSl.color;
      if(SONG_FLAGS.some(f => f.key === mappedFlag)) defaultFlag = mappedFlag;
    }
  }
  state.editingDraft = song ? {...song, introMelody: song.introMelody || ''} : {
    id: uid(), library: isPersonalDraft ? 'personal' : 'mass', title:'', artist:'', key:'C', capo:0, tempo:90, timeSig:'4/4', style:'', instrument:'',
    introMelody: '', categories: defaultCats, massParts: defaultMassParts, flag: defaultFlag, favorite:false, transposeOffset:0, dateAdded: Date.now(), body:''
  };
  if(!state.editingDraft.categories){
    state.editingDraft.categories = state.editingDraft.category ? [state.editingDraft.category] : [];
  }
  state.view = 'editor';
  mountEditorOverlay();
  renderEditor();
}
// (2026-07-13) trigger input event on insertAtCursor for undo history; prev: silent
function insertAtCursor(textarea, text){
  const start = textarea.selectionStart, end = textarea.selectionEnd;
  textarea.value = textarea.value.slice(0,start) + text + textarea.value.slice(end);
  const newPos = start + text.length;
  textarea.selectionStart = textarea.selectionEnd = newPos;
  textarea.focus();
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderEditor(){
  const d = state.editingDraft;
  const timeSigs = ['4/4','3/4','6/8','2/4','12/8','5/4'];
  const timeOptions = timeSigs.map(t=>`<option value="${t}" ${d.timeSig===t?'selected':''}>${t}</option>`).join('') + `<option value="custom" ${!timeSigs.includes(d.timeSig)?'selected':''}>Custom…</option>`;
  const isExisting = !!state.songs.find(s=>s.id===d.id);
  // (2026-07-13) only hide delete for lit dialogues in editor; prev: all Misal Romano
  const isLitDialogue = isUndeletableDialogue(d);
  // (2026-07-13) separate author list for Personal vs Mass songs in editor; prev: shared
  const isPersonalDraft = isPersonalSong(d);
  const knownArtists = isPersonalDraft ? getAllKnownPersonalArtists() : getAllKnownArtists();
  const currentArtist = (d.artist || (isPersonalDraft ? '' : getEffectiveSongArtist(d)) || '').trim();
  const isKnown = knownArtists.includes(currentArtist);
  const isCustom = !!(currentArtist && !isKnown);
  const artistOptions = [
    { value: '', label: 'None / Unknown' },
    ...knownArtists.map(a => ({ value: a, label: a })),
    ...(currentArtist && !knownArtists.includes(currentArtist) ? [{ value: currentArtist, label: currentArtist }] : [])
  ];
  const sectionNames = ['Verse','Chorus','Bridge','Intro','Outro','Pre-Chorus'];
  // (2026-07-13) edit/copy/export live transposed chords with chip & reversible save; prev: base only
  const editTransposeSemi = Number(d.transposeOffset) || 0;
  const editTransposeLabel = editTransposeSemi ? (editTransposeSemi > 0 ? '+' + editTransposeSemi : String(editTransposeSemi)) : '';
  const editDisplayBody = editTransposeSemi ? transposeBody(d.body || '', editTransposeSemi, !!d.preferFlats) : (d.body || '');
  // (2026-07-13) compute transposed display key for editor Key field; prev: raw base key
  const editBaseKey = (d.key || detectKeyFromBody(d.body || '') || '').trim();
  const editDisplayKey = (editTransposeSemi && editBaseKey && typeof transposeChord === 'function')
    ? transposeChord(editBaseKey, editTransposeSemi, !!d.preferFlats)
    : editBaseKey;
  const container = document.getElementById('editor-overlay') || app;

  container.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" id="btn-cancel">${iconBack()}</button>
      <h1 style="flex:1;">${isExisting ? 'Edit song' : 'New song'}</h1>
      <!-- (2026-07-13) undo and redo buttons on top right left of delete; prev: chord chart -->
      <div style="display:inline-flex;align-items:center;gap:4px;">
        <button type="button" class="icon-btn" id="btn-editor-undo" title="Undo (Ctrl+Z)" disabled>
          ${iconUndo()}
        </button>
        <button type="button" class="icon-btn" id="btn-editor-redo" title="Redo (Ctrl+Y)" disabled>
          ${iconRedo()}
        </button>
        ${isExisting && !isLitDialogue ? `<button class="icon-btn" id="btn-delete" style="color:var(--danger)">${iconTrash()}</button>` : ''}
      </div>
    </div>
    <div class="editor">
      <!-- (2026-07-13) clean title & uppercase input; prev: raw title -->
      <div class="field" id="field-title"><label>Title <span class="req">*</span></label><input id="f-title" value="${escapeHtml(cleanSongTitleForDisplay(d.title)).toUpperCase()}" placeholder="Song title" style="text-transform:uppercase;"/></div>
      <!-- (2026-07-13) typeable main dropdown combobox for artist; prev: separate input -->
      <div class="field" id="field-artist-wrap">
        <label>Artist</label>
        ${renderCustomDropdown({
          id: 'f-artist',
          value: currentArtist,
          options: artistOptions,
          editable: true,
          placeholder: 'None / Unknown'
        })}
      </div>
      <div class="field-row">
        <!-- (2026-07-13) fallback to detected key in editor; prev: d.key -->
        <!-- (2026-07-13) live transposed Key field with Auto detect button; prev: static input -->
        <div class="field">
          <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span>Key${editTransposeLabel ? ` <span class="editor-transpose-chip">${editTransposeLabel}</span>` : ''}</span>
            <button type="button" id="btn-auto-detect-key" style="background:rgba(92,162,240,0.14);border:1px solid rgba(92,162,240,0.35);color:var(--accent);border-radius:6px;padding:1px 7px;font-size:10px;font-weight:800;cursor:pointer;text-transform:uppercase;">Auto</button>
          </label>
          <input id="f-key" value="${escapeHtml(editDisplayKey)}" placeholder="e.g. G, Bbm"/>
        </div>
        <div class="field"><label>Capo</label><input id="f-capo" type="number" value="${d.capo}" /></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Tempo (BPM)</label><input id="f-tempo" type="number" value="${d.tempo}"/></div>
        <div class="field">
          <label>Time signature</label>
          <!-- (2026-07-13) custom dropdown for editor time signature; prev: select -->
          ${renderCustomDropdown({
            id: 'f-timesig',
            value: timeSigs.includes(d.timeSig) ? d.timeSig : 'custom',
            options: [
              ...timeSigs.map(t=>({ value: t, label: t })),
              { value: 'custom', label: 'Custom…' }
            ]
          })}
        </div>
      </div>
      <div class="field" id="custom-timesig-wrap" style="display:${timeSigs.includes(d.timeSig)?'none':'block'}">
        <label>Custom time signature</label><input id="f-timesig-custom" value="${escapeHtml(timeSigs.includes(d.timeSig)?'':d.timeSig)}" placeholder="e.g. 7/8"/>
      </div>
      <div class="field-row">
        <div class="field"><label>Style / genre</label><input id="f-style" value="${escapeHtml(d.style)}" placeholder="e.g. Ballad, Rock, Hymn"/></div>
        <div class="field"><label>Instrument / voice</label><input id="f-instrument" value="${escapeHtml(d.instrument)}" placeholder="e.g. Guitar, Piano, Vocal"/></div>
      </div>
      <!-- (2026-07-13) manual YouTube practice / lyrics video URL field in editor; prev: none -->
      <div class="field" style="margin-bottom:12px;">
        <label>YouTube Practice / Reference Link (optional)</label>
        <input id="f-reference-url" type="url" value="${escapeHtml(d.referenceUrl || '')}" placeholder="https://youtube.com/watch?v=... (auto lyrics video search if empty)"/>
      </div>
      <!-- (2026-07-13) song flag selector palette in editor; prev: none -->
      <div class="field" style="margin-bottom:12px;">
        <label style="display:flex;align-items:center;justify-content:space-between;">
          <span>Song Flag</span>
          <button type="button" class="btn-text-link" id="ed-clear-flag" style="font-size:11px;color:var(--text-dim);background:none;border:none;cursor:pointer;padding:0;">No Flag</button>
        </label>
        <div style="display:flex;align-items:center;gap:8px;padding:4px 0;overflow-x:auto;">
          ${SONG_FLAGS.map(f=>{
            const curFlag = d.flag || (getSongFlag(d)?.key);
            const isSel = curFlag === f.key;
            return `<button type="button" class="flag-swatch-btn ${isSel?'selected':''}" data-editor-flag="${f.key}" title="${f.name}" style="background-color:${f.color};color:${f.color};"></button>`;
          }).join('')}
        </div>
      </div>
      <!-- (2026-07-13) large intro melody textarea with live staff preview; prev: 56px no preview -->
      <div class="field" style="margin-bottom:14px;">
        <label style="display:flex;align-items:center;justify-content:space-between;">
          <span style="font-weight:700;color:var(--accent);">&#9835; Intro Melody Notes (Staff)</span>
          <span style="font-size:11px;color:var(--text-dim);text-transform:none;">1 line = 1 staff &middot; e.g. e a b g d &nbsp; g</span>
        </label>
        <textarea id="f-intro-melody" rows="4" placeholder="e a b g d   g&#10;e a b g d   g" style="font-family:'JetBrains Mono',monospace;font-size:13px;padding:9px 12px;resize:vertical;min-height:110px;height:110px;background:var(--bg-elev);border:1px solid var(--line);border-radius:8px;color:var(--text);width:100%;box-sizing:border-box;">${escapeHtml(d.introMelody || '')}</textarea>
        <div class="hint" style="font-size:11px;color:var(--text-dim);margin-top:3px;">Type note letters separated by spaces. If you add 2 lines, 2 separate staffs will be drawn over the intro.</div>
        <div id="f-intro-melody-preview" style="margin-top:8px;background:var(--bg-elev2);border:1px dashed var(--line);border-radius:8px;padding:8px 12px;">${renderIntroMelodySection(d.introMelody)}</div>
      </div>
      ${isPersonalDraft ? '' : `
      <div class="field" id="field-massparts">
        <label>Mass Part <span class="req">*</span></label>
        <div class="cat-toggle-wrap" id="mp-toggle-wrap">
          ${state.massParts.map(c=>`<div class="cat-toggle mp-toggle ${((d.massParts||[]).includes(c))?'selected':''}" data-mp="${escapeHtml(c)}">${escapeHtml(c)}</div>`).join('')}
        </div>
      </div>`}
      <div class="field">
        <label>${isPersonalDraft ? 'Personal Folders' : 'Folders / seasons'}</label>
        <div class="cat-toggle-wrap" id="cat-toggle-wrap">
          ${(isPersonalDraft ? (state.personalCategories || []) : state.categories).map(c=>{
            const ct = getFolderTheme(c);
            const isSel = (d.categories||[]).includes(c);
            const st = isSel ? `background:${ct.dim};border-color:${ct.accent};color:${ct.accent};` : `border-color:${ct.dim};`;
            return `<div class="cat-toggle ${isSel?'selected':''}" data-cat="${escapeHtml(c)}" style="${st}"><span class="chip-dot" style="background:${ct.swatch};margin-right:6px;"></span>${escapeHtml(c)}</div>`;
          }).join('')}
        </div>
      </div>
      <div class="field">
        <!-- (2026-07-13) show transpose offset chip in editor chord chart header; prev: none -->
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <div style="display:flex;align-items:center;gap:7px;">
            <label style="margin:0;">Chord chart</label>
            ${editTransposeLabel ? `<span class="editor-transpose-chip" title="Transposed ${editTransposeLabel} — edits save cleanly to original key">${editTransposeLabel}</span>` : ''}
          </div>
          <button type="button" class="quick-chip" id="btn-upload-img-lyrics" style="background:var(--accent);color:#111318;border-color:transparent;font-weight:800;padding:5px 11px;">Upload Img Lyrics</button>
        </div>
        <div class="quick-insert-row">
          <button type="button" class="quick-chip divider-chip" id="ins-divider">+ Divider</button>
          ${sectionNames.map(s=>`<button type="button" class="quick-chip section-chip" data-ins-section="${s}">${s}</button>`).join('')}
          <button type="button" class="quick-chip priest-chip" data-ins-section="Priest">Priest</button>
          <button type="button" class="quick-chip response-chip" data-ins-section="Response">Response</button>
          <!-- (2026-07-13) Men/Women/All line-prefix quick buttons; prev: section header insert -->
          <button type="button" class="quick-chip" data-ins-voice="men" style="color:#bfdbfe;border-color:rgba(147,197,253,0.45);">Men</button>
          <button type="button" class="quick-chip" data-ins-voice="women" style="color:#fbcfe8;border-color:rgba(249,168,212,0.45);">Women</button>
          <button type="button" class="quick-chip" data-ins-voice="all" style="color:#e5e7eb;border-color:rgba(255,255,255,0.28);">All</button>
          <!-- (2026-07-13) quick-insert arrangement cue chips; prev: none -->
          <button type="button" class="quick-chip" data-ins-cue="Main A" style="color:#60a5fa;border-color:rgba(96,165,250,0.4);">Main A</button>
          <button type="button" class="quick-chip" data-ins-cue="Main B" style="color:#60a5fa;border-color:rgba(96,165,250,0.4);">Main B</button>
          <button type="button" class="quick-chip" data-ins-cue="Rise Up" style="color:#4ade80;border-color:rgba(74,222,128,0.4);">Rise Up</button>
          <button type="button" class="quick-chip" data-ins-cue="Rise Down" style="color:#fbbf24;border-color:rgba(251,191,36,0.4);">Rise Down</button>
          <button type="button" class="quick-chip" data-ins-cue="Fill" style="color:#4ade80;border-color:rgba(74,222,128,0.4);">Fill</button>
          <button type="button" class="quick-chip" data-ins-cue="End" style="color:#f87171;border-color:rgba(248,113,113,0.4);">End</button>
        </div>
        <!-- (2026-07-13) synchronized chord highlight & hidden > backdrop; prev: plain textarea -->
        <div class="chord-editor-shell" id="chord-editor-shell">
          <div class="chord-editor-backdrop" id="f-body-backdrop" aria-hidden="true"></div>
          <textarea id="f-body" placeholder="Put the chord line directly above its lyric line, e.g.&#10;>  G          C      G&#10;Amazing grace, how sweet the sound">${escapeHtml(encodeEditorVoiceMarkers(editDisplayBody))}</textarea>
        </div>
        <div class="hint">Type <b>--</b> or <b>==</b> then space/enter for a divider. Wrap chords like <b>&gt; G D Em</b> for yellow inline chords.</div>
      </div>
      <!-- (2026-07-13) polished Export & Copy card with Copy/PNG/PDF/DOCX/PPT; prev: basic row -->
      <div class="field" style="margin-top:8px;">
        <div class="export-panel-card">
          <div class="export-panel-head">
            <div style="display:flex;align-items:center;gap:7px;">
              <label style="margin:0;">Export &amp; Copy</label>
              ${editTransposeLabel ? `<span class="editor-transpose-chip">${editTransposeLabel}</span>` : ''}
            </div>
            <div class="export-seg-toggle" id="ed-export-mode-wrap" role="group" aria-label="Export Content Mode">
              <button type="button" class="export-seg-btn is-active" data-export-mode="chords">With Chords</button>
              <button type="button" class="export-seg-btn" data-export-mode="lyrics">Lyrics Only</button>
            </div>
          </div>
          <div class="export-actions-grid">
            <button type="button" class="export-action-btn is-copy" id="ed-copy-text" title="Copy text using selected mode">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span>Copy</span>
            </button>
            <button type="button" class="export-action-btn" id="ed-export-png" title="Download PNG image">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
              <span>PNG</span>
            </button>
            <button type="button" class="export-action-btn" id="ed-export-pdf" title="Export Printable PDF">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>
              <span>PDF</span>
            </button>
            <button type="button" class="export-action-btn" id="ed-export-word" title="Download Word Document">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13l1.5 5 1.5-4 1.5 4 1.5-5"/></svg>
              <span>DOCX</span>
            </button>
            <button type="button" class="export-action-btn" id="ed-export-ppt" title="Preview and export PPT slides">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M12 18v4"/><path d="M8 22h8"/></svg>
              <span>PPT</span>
            </button>
          </div>
        </div>
      </div>
    </div>
    <div class="save-bar">
      <button class="btn btn-secondary" id="btn-cancel2">Cancel</button>
      <button class="btn btn-primary" id="btn-save">Save</button>
    </div>
    ${modalHtml()}
  `;

  // (2026-07-13) swipe close & dirty changes confirmation; prev: immediate close
  const getEditorSnapshot = ()=>{
    return JSON.stringify({
      title: (document.getElementById('f-title')?.value || '').trim(),
      // (2026-07-13) snapshot typed or selected artist from dropdown; prev: complex
      artist: (document.getElementById('f-artist')?.value || '').trim(),
      key: (document.getElementById('f-key')?.value || '').trim(),
      capo: (document.getElementById('f-capo')?.value || '0').trim(),
      tempo: (document.getElementById('f-tempo')?.value || '90').trim(),
      timeSig: document.getElementById('f-timesig')?.value === 'custom' ? (document.getElementById('f-timesig-custom')?.value || '').trim() : (document.getElementById('f-timesig')?.value || '4/4'),
      style: (document.getElementById('f-style')?.value || '').trim(),
      instrument: (document.getElementById('f-instrument')?.value || '').trim(),
      introMelody: (document.getElementById('f-intro-melody')?.value || '').trim(),
      referenceUrl: (document.getElementById('f-reference-url')?.value || '').trim(),
      body: document.getElementById('f-body')?.value || '',
      flag: d.flag || 'none',
      categories: [...(d.categories || [])].sort().join(','),
      massParts: [...(d.massParts || [])].sort().join(',')
    });
  };

  const initialSnapshot = getEditorSnapshot();
  const isEditorDirty = ()=> getEditorSnapshot() !== initialSnapshot;

  // (2026-07-13) persistent unsaved dirty check & back handler; prev: local only
  const attemptClose = ()=>{
    if(isEditorDirty()){
      showConfirmModal({
        title: 'Unsaved Changes',
        message: 'You have unsaved changes. Discard them and leave?',
        confirmText: 'Discard',
        danger: true,
        onConfirm: ()=>{
          window.handleEditorCancel = null;
          closeEditorOverlay(()=>{
            state.view = state.editorCameFrom === 'viewer' ? 'viewer' : 'list';
            render();
          });
        }
      });
      return;
    }
    window.handleEditorCancel = null;
    closeEditorOverlay(()=>{
      state.view = state.editorCameFrom === 'viewer' ? 'viewer' : 'list';
      render();
    });
  };

  window.handleEditorCancel = attemptClose;
  document.getElementById('btn-cancel').onclick = attemptClose;
  document.getElementById('btn-cancel2').onclick = attemptClose;

  const overlay = document.getElementById('editor-overlay');
  if(overlay){
    let touchStartX = 0, touchStartY = 0, touchStartTime = 0, isSwipeActive = false;
    overlay.addEventListener('touchstart', (e)=>{
      if(e.touches.length !== 1) return;
      if(e.target.closest('input, textarea, select, button, .cat-toggle, [data-editor-flag]')) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
      isSwipeActive = true;
    }, {passive:true});

    overlay.addEventListener('touchmove', (e)=>{
      if(!isSwipeActive || e.touches.length !== 1) return;
      const dy = Math.abs(e.touches[0].clientY - touchStartY);
      const dx = Math.abs(e.touches[0].clientX - touchStartX);
      if(dy > dx * 1.5 && dy > 15){
        isSwipeActive = false;
      }
    }, {passive:true});

    overlay.addEventListener('touchend', (e)=>{
      if(!isSwipeActive) return;
      isSwipeActive = false;
      const dt = Date.now() - touchStartTime;
      const dx = e.changedTouches[0].clientX - touchStartX;
      if(dt < 600 && (dx < -60 || dx > 70)){
        attemptClose();
      }
    }, {passive:true});
  }
  // (2026-07-13) instant optimistic editor flag select; prev: full renderEditor()
  document.querySelectorAll('[data-editor-flag]').forEach(btn=>{
    btn.onclick = ()=>{
      d.flag = btn.dataset.editorFlag;
      document.querySelectorAll('[data-editor-flag]').forEach(b=>b.classList.toggle('selected', b === btn));
    };
  });
  const edClearFlag = document.getElementById('ed-clear-flag');
  if(edClearFlag) edClearFlag.onclick = ()=>{
    d.flag = 'none';
    d.title = cleanSongTitleForDisplay(d.title);
    document.querySelectorAll('[data-editor-flag]').forEach(b=>b.classList.remove('selected'));
  };
  // (2026-07-13) live update staff preview on intro melody input; prev: value only
  const edIntroMelody = document.getElementById('f-intro-melody');
  if(edIntroMelody){
    edIntroMelody.oninput = (e)=>{
      d.introMelody = e.target.value;
      const prevEl = document.getElementById('f-intro-melody-preview');
      if(prevEl) prevEl.innerHTML = renderIntroMelodySection(d.introMelody);
    };
  }
  // (2026-07-13) wire custom dropdown for time signature & artist; prev: select
  wireCustomDropdowns(container);
  const timeSigEl = document.getElementById('f-timesig');
  if(timeSigEl){
    timeSigEl.onchange = e=>{
      document.getElementById('custom-timesig-wrap').style.display = e.target.value==='custom' ? 'block':'none';
    };
  }
  // (2026-07-13) apply folder theme colors to editor folder chips; prev: default accent
  document.querySelectorAll('.cat-toggle[data-cat]').forEach(el=>{
    el.onclick = ()=>{
      const c = el.dataset.cat;
      const ct = getFolderTheme(c);
      d.categories = d.categories || [];
      const idx = d.categories.indexOf(c);
      const nowSel = idx < 0;
      if(idx>=0) d.categories.splice(idx,1); else d.categories.push(c);
      el.classList.toggle('selected', nowSel);
      el.style.background = nowSel ? ct.dim : '';
      el.style.borderColor = nowSel ? ct.accent : ct.dim;
      el.style.color = nowSel ? ct.accent : '';
    };
  });
  // (2026-07-13) track manual edits so live title auto-detect respects user overrides; prev: none
  let mpManuallyEdited = isExisting || (d.massParts && d.massParts.length > 0);
  let artistManuallyEdited = isExisting || !!((d.artist || '').trim());
  const fArtistEl = document.getElementById('f-artist');
  if(fArtistEl){
    fArtistEl.addEventListener('input', ()=>{ artistManuallyEdited = !!fArtistEl.value.trim(); });
    fArtistEl.addEventListener('change', ()=>{ artistManuallyEdited = !!fArtistEl.value.trim(); });
  }
  document.querySelectorAll('.mp-toggle').forEach(el=>{
    el.onclick = ()=>{
      mpManuallyEdited = true;
      const c = el.dataset.mp;
      d.massParts = d.massParts || [];
      const idx = d.massParts.indexOf(c);
      if(idx>=0) d.massParts.splice(idx,1); else d.massParts.push(c);
      el.classList.toggle('selected');
      if(d.massParts.length>0) document.getElementById('mp-toggle-wrap').classList.remove('invalid');
    };
  });
  // (2026-07-13) uppercase title + live auto-detect author & mass part chips; prev: uppercase only
  const fTitle = document.getElementById('f-title');
  if(fTitle){
    fTitle.addEventListener('input', (e)=>{
      const start = fTitle.selectionStart;
      const end = fTitle.selectionEnd;
      fTitle.value = fTitle.value.toUpperCase();
      fTitle.setSelectionRange(start, end);
      const rawTitle = fTitle.value.trim();
      if(rawTitle) document.getElementById('field-title').classList.remove('invalid');
      // Auto-detect composer (e.g. "th mass" -> Fr. Rudy Villanueva)
      if(!isPersonalDraft && fArtistEl && !artistManuallyEdited){
        const inferredArtist = inferSongArtist(rawTitle, '');
        if(inferredArtist){
          fArtistEl.value = inferredArtist;
          d.artist = inferredArtist;
        }
      }
      // Auto-detect mass part chip from title
      if(!isPersonalDraft && !mpManuallyEdited){
        let inferredParts = inferMassPartFromGsmaTitle(rawTitle);
        if(inferredParts.length === 0 && rawTitle){
          const lowerT = rawTitle.toLowerCase();
          const matchedCustom = (state.massParts || []).find(mp => mp && mp !== 'Other' && lowerT.includes(mp.toLowerCase()));
          if(matchedCustom) inferredParts = [matchedCustom];
        }
        if(inferredParts.length > 0){
          d.massParts = inferredParts.slice();
          document.querySelectorAll('.mp-toggle').forEach(chip=>{
            chip.classList.toggle('selected', d.massParts.includes(chip.dataset.mp));
          });
          const mpWrap = document.getElementById('mp-toggle-wrap');
          if(mpWrap) mpWrap.classList.remove('invalid');
        }
      }
    });
  }
  // (2026-07-13) artist input is directly editable by default; prev: dropdown wiring
  const bodyEl = document.getElementById('f-body');
  // (2026-07-13) sync yellow chord backdrop, hidden > & 2-step backspace reveal; prev: none
  const bodyBackdrop = document.getElementById('f-body-backdrop');
  // (2026-07-13) auto-detect key from chords live & on button click; prev: save-only fallback
  const keyInputEl = document.getElementById('f-key');
  const autoKeyBtn = document.getElementById('btn-auto-detect-key');
  let keyManuallyEdited = !!(editDisplayKey);
  if(keyInputEl){
    keyInputEl.addEventListener('input', ()=>{ keyManuallyEdited = !!keyInputEl.value.trim(); });
  }
  const runAutoKeyDetect = (showFeedback)=>{
    if(!keyInputEl) return;
    const det = detectKeyFromBody(bodyEl.value || '');
    if(det){
      keyInputEl.value = det;
      if(showFeedback) showToast('Detected Key: ' + det);
    } else if(showFeedback){
      showToast('No chords found to detect key');
    }
  };
  if(autoKeyBtn) autoKeyBtn.onclick = ()=> runAutoKeyDetect(true);
  let autoKeyTimer = null;
  bodyEl.addEventListener('input', ()=>{
    if(!keyManuallyEdited){
      clearTimeout(autoKeyTimer);
      autoKeyTimer = setTimeout(()=>{ runAutoKeyDetect(false); }, 350);
    }
  });
  let revealedGtLine = -1;
  let revealedVoiceLine = -1;
  const VOICE_PREF_ED_RE = /^(\s*)((?:M|B|Men|Boys|Male|W|G|F|Women|Girls|Female|A|All|Both):)(\s*)(.*)$/i;
  const getCaretLineInfo = ()=>{
    const pos = bodyEl.selectionStart || 0;
    const text = bodyEl.value || '';
    const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
    const lineEndIdx = text.indexOf('\n', pos);
    const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
    const lineIdx = text.slice(0, lineStart).split('\n').length - 1;
    return { pos, lineStart, lineEnd, lineIdx, lineText: text.slice(lineStart, lineEnd) };
  };
  const renderChordEditorBackdrop = ()=>{
    if(!bodyBackdrop) return;
    const raw = bodyEl.value || '';
    const lines = raw.split('\n');
    // (2026-07-13) tint Men/Women lines in editor backdrop; prev: chords only
    let edVoice = null;
    const html = lines.map((ln, idx) => {
      const m = ln.match(/^(\s*)(>)(.*)$/);
      if(m){
        const lead = m[1], rest = m[3];
        const showGt = (idx === revealedGtLine);
        const gtCls = showGt ? 'ced-visible-gt' : 'ced-hidden-gt';
        return `<span class="ced-chord-line">${escapeHtml(lead)}<span class="${gtCls}">&gt;</span>${escapeHtml(rest)}</span>`;
      }
      const vHdr = detectVoiceBlockHeader(ln);
      if(vHdr === 'men'){ edVoice = 'men'; return `<span class="ced-voice-men">${escapeHtml(ln)}</span>`; }
      if(vHdr === 'women'){ edVoice = 'women'; return `<span class="ced-voice-women">${escapeHtml(ln)}</span>`; }
      if(vHdr === 'all'){ edVoice = null; return escapeHtml(ln); }
      if(classifyLine(ln) === 'section'){ edVoice = null; return escapeHtml(ln); }
      // (2026-07-13) render start & mid-line zero-width voice spans in editor backdrop; prev: start only
      if(/[\u200B\u200C\u200D]/.test(ln)){
        return renderInlineVoiceHtml(ln, edVoice, escapeHtml, true);
      }
      const vpM = VOICE_PREF_ED_RE.exec(ln);
      if(vpM){
        const isMen = /^(?:M|B|Men|Boys|Male):$/i.test(vpM[2]);
        const isWomen = /^(?:W|G|F|Women|Girls|Female):$/i.test(vpM[2]);
        const vCls = isMen ? 'ced-voice-men' : (isWomen ? 'ced-voice-women' : '');
        return vCls ? `<span class="${vCls}">${escapeHtml(ln)}</span>` : escapeHtml(ln);
      }
      if(edVoice === 'men') return `<span class="ced-voice-men">${escapeHtml(ln)}</span>`;
      if(edVoice === 'women') return `<span class="ced-voice-women">${escapeHtml(ln)}</span>`;
      return escapeHtml(ln);
    }).join('\n') + '\n';
    bodyBackdrop.innerHTML = html;
    bodyBackdrop.scrollTop = bodyEl.scrollTop;
    bodyBackdrop.scrollLeft = bodyEl.scrollLeft;
  };
  renderChordEditorBackdrop();
  // (2026-07-13) keep backdrop height/scroll pixel-locked to #f-body; prev: drifted on resize/selection
  const syncBackdropMetrics = ()=>{
    if(!bodyBackdrop) return;
    bodyBackdrop.style.height = bodyEl.offsetHeight + 'px';
    bodyBackdrop.scrollTop = bodyEl.scrollTop;
    bodyBackdrop.scrollLeft = bodyEl.scrollLeft;
  };
  syncBackdropMetrics();
  if(typeof ResizeObserver !== 'undefined'){
    try{ new ResizeObserver(syncBackdropMetrics).observe(bodyEl); }catch(e){}
  }
  bodyEl.addEventListener('scroll', syncBackdropMetrics);
  // (2026-07-13) auto-prefix > on pasted plain chord lines in #f-body; prev: pasted as white lyrics
  bodyEl.addEventListener('paste', (e)=>{
    const rawPaste = e.clipboardData && e.clipboardData.getData('text/plain');
    if(!rawPaste || !rawPaste.trim()) return;
    const pasteLines = rawPaste.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const isPlainChordCandidate = (ln)=>{
      const tr = ln.trim();
      if(!tr || tr.startsWith('>') || tr.startsWith('<>')) return false;
      if(/^[=\-_]{3,}$/.test(tr) || /^\[.+\]$/.test(tr) || /^\(.+\)$/.test(tr)) return false;
      if(/^(Intro|Verse|Chorus|Bridge|Outro|Pre-Chorus|Interlude|Ending|Refrain|Coda|Tag|Instrumental)[\s:0-9IVX.]*$/i.test(tr)) return false;
      if(isMelodyNoteLine(tr)) return false;
      const toks = tr.split(/\s+/).filter(Boolean);
      if(toks.length === 0) return false;
      const realCh = toks.filter(isRealChordToken).length;
      const chordish = toks.filter(tokenLooksLikeChord).length;
      if(realCh === 0) return false;
      if(toks.length === 1 && toks[0] === 'A') return /^\s+A|A\s+$/.test(ln) || pasteLines.length > 1;
      return (chordish / toks.length) >= 0.6;
    };
    let autoCount = 0;
    const formattedLines = pasteLines.map((ln, idx)=>{
      if(isPlainChordCandidate(ln)){
        // Avoid false positive on standalone "A" if no other chord lines exist in this paste
        if(ln.trim() === 'A' && pasteLines.filter((x, j) => j !== idx && isPlainChordCandidate(x)).length === 0) return ln;
        autoCount++;
        return '>' + ln;
      }
      return ln;
    });
    if(autoCount > 0){
      e.preventDefault();
      const formatted = formattedLines.join('\n');
      insertAtCursor(bodyEl, formatted);
      renderChordEditorBackdrop();
      syncBackdropMetrics();
      if(!keyManuallyEdited) runAutoKeyDetect(false);
      showToast('Auto-formatted ' + autoCount + ' chord line' + (autoCount === 1 ? '' : 's'));
    }
  });
  bodyEl.addEventListener('input', ()=>{
    const info = getCaretLineInfo();
    const m = info.lineText.match(/^(\s*)>(.*)$/);
    if(m){
      const afterGt = m[2];
      // (2026-07-13) auto-hide > on 2+ spaces or chord typed directly after >; prev: 2+ spaces only
      if(/^\s{2,}/.test(afterGt) || /^\s*\S/.test(afterGt)){
        if(revealedGtLine === info.lineIdx) revealedGtLine = -1;
      } else if(afterGt.length <= 1 && info.pos <= info.lineStart + m[1].length + 2){
        revealedGtLine = info.lineIdx;
      }
    } else if(revealedGtLine === info.lineIdx){
      revealedGtLine = -1;
    }
    // (2026-07-13) auto-convert start & mid-line M:/W:/F:/A: to zero-width markers; prev: start only
    if(!isUndoRedoing){
      INLINE_VOICE_TAG_RE.lastIndex = 0;
      if(INLINE_VOICE_TAG_RE.test(bodyEl.value)){
        const curPos = bodyEl.selectionStart || 0;
        const beforeCur = bodyEl.value.slice(0, curPos);
        const encodedBefore = encodeEditorVoiceMarkers(beforeCur);
        const encodedAll = encodeEditorVoiceMarkers(bodyEl.value);
        if(encodedAll !== bodyEl.value){
          bodyEl.value = encodedAll;
          const nextPos = encodedBefore.length;
          bodyEl.setSelectionRange(nextPos, nextPos);
        }
      }
    }
    renderChordEditorBackdrop();
  });
  bodyEl.addEventListener('keydown', (e)=>{
    if(e.key === 'Backspace' && bodyEl.selectionStart === bodyEl.selectionEnd){
      const info = getCaretLineInfo();
      const m = info.lineText.match(/^(\s*)>(.*)$/);
      if(m && revealedGtLine !== info.lineIdx){
        const gtAbsPos = info.lineStart + m[1].length;
        // (2026-07-13) only intercept backspace right after >; prev: intercepted chord chars
        const afterGtStart = gtAbsPos + 1;
        if(info.pos === afterGtStart){
          e.preventDefault();
          revealedGtLine = info.lineIdx;
          bodyEl.setSelectionRange(afterGtStart, afterGtStart);
          renderChordEditorBackdrop();
        }
      } else {
        // (2026-07-13) reveal M:/W:/A: on backspace after any start or mid-line zero-width marker; prev: start only
        const prevCh = info.pos > 0 ? bodyEl.value[info.pos - 1] : '';
        if(prevCh === ZW_MEN || prevCh === ZW_WOMEN || prevCh === ZW_ALL){
          e.preventDefault();
          const zwPos = info.pos - 1;
          const tag = prevCh === ZW_MEN ? 'M:' : (prevCh === ZW_WOMEN ? 'W:' : 'A:');
          bodyEl.value = bodyEl.value.slice(0, zwPos) + tag + bodyEl.value.slice(zwPos + 1);
          bodyEl.setSelectionRange(zwPos + tag.length, zwPos + tag.length);
          renderChordEditorBackdrop();
          pushHistoryState();
        }
      }
    }
  });
  // (2026-07-13) preserve textarea & editor scroll on Men/Women/All tap; prev: jumped scroll
  document.querySelectorAll('[data-ins-voice]').forEach(btn => {
    btn.onmousedown = (e)=>{ e.preventDefault(); };
    btn.onclick = (e)=>{
      e.preventDefault();
      const mode = btn.dataset.insVoice;
      const prevBodyTop = bodyEl.scrollTop;
      const prevBodyLeft = bodyEl.scrollLeft;
      const edScroller = bodyEl.closest('.editor-wrap, .editor-body, #editor-overlay');
      const prevEdTop = edScroller ? edScroller.scrollTop : 0;
      const val = bodyEl.value || '';
      const selStart = bodyEl.selectionStart || 0;
      const selEnd = bodyEl.selectionEnd || selStart;
      const blockStart = val.lastIndexOf('\n', selStart - 1) + 1;
      const endNl = val.indexOf('\n', selEnd);
      const blockEnd = endNl === -1 ? val.length : endNl;
      const selectedBlock = val.slice(blockStart, blockEnd);
      const lines = selectedBlock.split('\n');
      const isMulti = lines.length > 1;
      const updatedLines = lines.map(ln => {
        if(isMulti && (!ln.trim() || /^\s*>/.test(ln))) return ln;
        const stripped = ln
          .replace(/^(\s*)[\u200B\u200C\u200D]/, '$1')
          .replace(/^(\s*)(?:M|B|Men|Boys|Male|W|F|G|Women|Girls|Female|A|All|Both):\s*/i, '$1');
        if(mode === 'men') return stripped.replace(/^(\s*)/, '$1' + ZW_MEN);
        if(mode === 'women') return stripped.replace(/^(\s*)/, '$1' + ZW_WOMEN);
        return stripped;
      });
      const replacement = updatedLines.join('\n');
      bodyEl.value = val.slice(0, blockStart) + replacement + val.slice(blockEnd);
      const newCaret = blockStart + (updatedLines[0].match(/^\s*[\u200B\u200C]?/) || [''])[0].length;
      try{ bodyEl.focus({ preventScroll: true }); }catch(err){ bodyEl.focus(); }
      bodyEl.setSelectionRange(newCaret, newCaret);
      bodyEl.scrollTop = prevBodyTop;
      bodyEl.scrollLeft = prevBodyLeft;
      if(edScroller) edScroller.scrollTop = prevEdTop;
      renderChordEditorBackdrop();
      pushHistoryState();
      updateUndoRedoButtons();
      requestAnimationFrame(()=>{
        bodyEl.scrollTop = prevBodyTop;
        bodyEl.scrollLeft = prevBodyLeft;
        if(edScroller) edScroller.scrollTop = prevEdTop;
        if(bodyBackdrop){ bodyBackdrop.scrollTop = prevBodyTop; bodyBackdrop.scrollLeft = prevBodyLeft; }
      });
    };
  });
  document.querySelectorAll('[data-ins-cue]').forEach(btn => {
    btn.onclick = ()=>{
      const cue = btn.dataset.insCue;
      if(!cue) return;
      const start = bodyEl.selectionStart || 0;
      const end = bodyEl.selectionEnd || start;
      const val = bodyEl.value;
      const prefix = (start > 0 && !/\s/.test(val[start - 1])) ? ' ' : '';
      const insert = prefix + cue + ' ';
      bodyEl.value = val.slice(0, start) + insert + val.slice(end);
      const nextPos = start + insert.length;
      bodyEl.focus();
      bodyEl.setSelectionRange(nextPos, nextPos);
      bodyEl.dispatchEvent(new Event('input', { bubbles: true }));
    };
  });
  // (2026-07-13) wire editor undo/redo history stack; prev: none
  const btnUndo = document.getElementById('btn-editor-undo');
  const btnRedo = document.getElementById('btn-editor-redo');
  const history = [{ text: bodyEl.value, selStart: bodyEl.selectionStart, selEnd: bodyEl.selectionEnd }];
  let historyIdx = 0;
  let isUndoRedoing = false;
  let typingTimer = null;

  // (2026-07-13) enable Undo immediately when body changed before debounce; prev: historyIdx only
  function updateUndoRedoButtons(){
    const canUndo = historyIdx > 0 || (bodyEl && history[historyIdx] && bodyEl.value !== history[historyIdx].text);
    if(btnUndo){
      btnUndo.disabled = !canUndo;
      btnUndo.style.opacity = !canUndo ? '0.35' : '1';
      btnUndo.style.pointerEvents = !canUndo ? 'none' : 'auto';
    }
    if(btnRedo){
      btnRedo.disabled = historyIdx >= history.length - 1;
      btnRedo.style.opacity = historyIdx >= history.length - 1 ? '0.35' : '1';
      btnRedo.style.pointerEvents = historyIdx >= history.length - 1 ? 'none' : 'auto';
    }
  }

  function pushHistoryState(){
    if(isUndoRedoing) return;
    const currentText = bodyEl.value;
    if(history[historyIdx] && history[historyIdx].text === currentText) return;
    history.splice(historyIdx + 1);
    history.push({ text: currentText, selStart: bodyEl.selectionStart, selEnd: bodyEl.selectionEnd });
    if(history.length > 60) history.shift();
    historyIdx = history.length - 1;
    updateUndoRedoButtons();
  }

  function performUndo(){
    clearTimeout(typingTimer);
    if(bodyEl.value !== (history[historyIdx] && history[historyIdx].text)){
      pushHistoryState();
    }
    if(historyIdx > 0){
      isUndoRedoing = true;
      historyIdx--;
      const st = history[historyIdx];
      bodyEl.value = st.text;
      bodyEl.selectionStart = st.selStart;
      bodyEl.selectionEnd = st.selEnd;
      bodyEl.focus();
      isUndoRedoing = false;
      // (2026-07-13) refresh syntax backdrop on Undo/Redo; prev: backdrop stayed stale
      renderChordEditorBackdrop();
      updateUndoRedoButtons();
    }
  }

  function performRedo(){
    clearTimeout(typingTimer);
    if(historyIdx < history.length - 1){
      isUndoRedoing = true;
      historyIdx++;
      const st = history[historyIdx];
      bodyEl.value = st.text;
      bodyEl.selectionStart = st.selStart;
      bodyEl.selectionEnd = st.selEnd;
      bodyEl.focus();
      isUndoRedoing = false;
      renderChordEditorBackdrop();
      updateUndoRedoButtons();
    }
  }

  bodyEl.addEventListener('input', ()=>{
    clearTimeout(typingTimer);
    typingTimer = setTimeout(pushHistoryState, 350);
    updateUndoRedoButtons();
  });

  if(btnUndo) btnUndo.onclick = (e)=>{ e.preventDefault(); performUndo(); };
  if(btnRedo) btnRedo.onclick = (e)=>{ e.preventDefault(); performRedo(); };

  bodyEl.addEventListener('keydown', (e)=>{
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'){
      e.preventDefault();
      if(e.shiftKey) performRedo();
      else performUndo();
    } else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y'){
      e.preventDefault();
      performRedo();
    }
  });

  updateUndoRedoButtons();

  // (2026-07-13) wire Upload Img Lyrics OCR & printable exports in editor; prev: Adjustments
  const uploadImgLyricsBtn = document.getElementById('btn-upload-img-lyrics');
  if(uploadImgLyricsBtn){
    uploadImgLyricsBtn.onclick = ()=>{
      if(typeof window.openLyricsImageScanner === 'function'){
        window.openLyricsImageScanner(bodyEl);
      }
    };
  }
  const getLiveEditorExportSong = ()=>{
    // (2026-07-13) #f-key already reflects transpose offset; prev: double-transposed
    const effKey = (document.getElementById('f-key')?.value || editDisplayKey || '').trim();
    return {
      ...d,
      title: (document.getElementById('f-title')?.value || d.title || 'Untitled Song').trim(),
      artist: (document.getElementById('f-artist')?.value || d.artist || '').trim(),
      key: effKey ? (editTransposeLabel ? effKey + ' (' + editTransposeLabel + ')' : effKey) : '',
      transposeOffset: 0,
      body: decodeEditorVoiceMarkers(bodyEl ? bodyEl.value : editDisplayBody)
    };
  };
  // (2026-07-13) wire segmented Chords/Lyrics mode & unified Copy button; prev: checkbox
  let editorExportLyricsOnly = false;
  document.querySelectorAll('#ed-export-mode-wrap .export-seg-btn').forEach(btn => {
    btn.onclick = ()=>{
      editorExportLyricsOnly = (btn.dataset.exportMode === 'lyrics');
      document.querySelectorAll('#ed-export-mode-wrap .export-seg-btn').forEach(b => {
        b.classList.toggle('is-active', b === btn);
      });
    };
  });
  const isExportLyricsOnly = ()=> editorExportLyricsOnly;
  const edCopyBtn = document.getElementById('ed-copy-text');
  if(edCopyBtn){
    edCopyBtn.onclick = async ()=>{
      const live = getLiveEditorExportSong();
      const lyricsOnly = isExportLyricsOnly();
      const text = lyricsOnly
        ? (typeof window.extractSongLyricsOnlyText === 'function' ? window.extractSongLyricsOnlyText(live) : (live.body || ''))
        : String(live.body || '').replace(/^\s*>\s?/gm, '').trim();
      if(!text.trim()){ showToast('Nothing to copy'); return; }
      try{
        if(navigator.clipboard && navigator.clipboard.writeText){
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;opacity:0;';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        showToast(lyricsOnly ? 'Copied lyrics only' : 'Copied with chords');
      }catch(err){
        showToast('Could not copy text');
      }
    };
  }
  const edExportPng = document.getElementById('ed-export-png');
  if(edExportPng) edExportPng.onclick = ()=>{ if(typeof window.exportSongAsPng === 'function') window.exportSongAsPng(getLiveEditorExportSong(), { lyricsOnly: isExportLyricsOnly() }); };
  const edExportPdf = document.getElementById('ed-export-pdf');
  if(edExportPdf) edExportPdf.onclick = ()=>{ if(typeof window.exportSongAsPdf === 'function') window.exportSongAsPdf(getLiveEditorExportSong(), { lyricsOnly: isExportLyricsOnly() }); };
  const edExportWord = document.getElementById('ed-export-word');
  if(edExportWord) edExportWord.onclick = ()=>{ if(typeof window.exportSongAsWord === 'function') window.exportSongAsWord(getLiveEditorExportSong(), { lyricsOnly: isExportLyricsOnly() }); };
  const edExportPpt = document.getElementById('ed-export-ppt');
  if(edExportPpt) edExportPpt.onclick = ()=>{
    if(typeof window.openPptExportModal === 'function'){
      window.openPptExportModal(getLiveEditorExportSong(), {
        buildSlides: typeof buildPptSlides === 'function' ? buildPptSlides : null,
        initialLines: state.pptLinesPerSlide || 2,
        initialTheme: state.pptTheme || 'dark'
      });
    }
  };
  document.getElementById('ins-divider').onclick = ()=> insertAtCursor(bodyEl, '\n' + '='.repeat(40) + '\n');
  document.querySelectorAll('[data-ins-section]').forEach(el=>{
    el.onclick = ()=> insertAtCursor(bodyEl, '\n' + el.dataset.insSection + '\n');
  });
  // Auto-expand --, ==, === typed then space/enter into a full-width divider line
  bodyEl.addEventListener('keydown', (e)=>{
    if(e.key===' ' || e.key==='Enter'){
      const pos = bodyEl.selectionStart;
      const before = bodyEl.value.slice(0,pos);
      const m = /(^|\n)(--|==|===)$/.exec(before);
      if(m){
        e.preventDefault();
        const start = pos - m[2].length;
        const divider = '='.repeat(40);
        bodyEl.value = bodyEl.value.slice(0,start) + divider + bodyEl.value.slice(pos);
        bodyEl.selectionStart = bodyEl.selectionEnd = start + divider.length;
      }
    }
  });
  const delBtn = document.getElementById('btn-delete');
  // (2026-07-13) only block deleting lit dialogues in editor; prev: all Misal Romano
  if(delBtn) delBtn.onclick = ()=>{
    if(isUndeletableDialogue(d)){
      showToast('Liturgical dialogues cannot be deleted');
      return;
    }
    const songTitle = cleanSongTitleForDisplay(d.title) || 'this song';
    // (2026-07-13) move song to trash on editor delete; prev: permanent delete
    showConfirmModal({
      title: 'Delete Song',
      message: `Move "${songTitle}" to trash?`,
      confirmText: 'Move to Trash',
      danger: true,
      onConfirm: async ()=>{
        const trashId = await moveToTrash('song', d);
        await markSongAsDeleted(d);
        await Store.deleteSong(d.id);
        state.songs = state.songs.filter(s=>s.id!==d.id);
        state.currentId = null;
        closeEditorOverlay(()=>{ state.view='list'; render(); });
        // (2026-07-13) add Undo button on trash snackbar; prev: plain toast
        showToast(`Moved "${songTitle}" to trash`, {
          undo: async ()=>{ if(trashId){ await restoreFromTrash(trashId); render(); } }
        });
      }
    });
  };
  // (2026-07-13) instant optimistic save & background sync; prev: await freeze
  document.getElementById('btn-save').onclick = ()=>{
    if(state.isSavingSong) return;
    const saveBtn = document.getElementById('btn-save');
    let hasError = false;
    const titleVal = document.getElementById('f-title').value.trim();
    const titleField = document.getElementById('field-title');
    if(!titleVal){
      titleField.classList.add('invalid');
      titleField.classList.remove('shake'); void titleField.offsetWidth; titleField.classList.add('shake');
      hasError = true;
    } else {
      titleField.classList.remove('invalid');
    }
    const mpWrap = document.getElementById('mp-toggle-wrap');
    if(!isPersonalSong(d)){
      if(!d.massParts || d.massParts.length===0){
        if(mpWrap) mpWrap.classList.add('invalid');
        const mpField = document.getElementById('field-massparts');
        if(mpField){ mpField.classList.remove('shake'); void mpField.offsetWidth; mpField.classList.add('shake'); }
        hasError = true;
      } else if(mpWrap){
        mpWrap.classList.remove('invalid');
      }
    }
    if(hasError){
      const targetEl = titleVal ? document.getElementById('field-massparts') : titleField;
      if(targetEl && targetEl.scrollIntoView) targetEl.scrollIntoView({behavior:'smooth', block:'center'});
      return;
    }

    state.isSavingSong = true;
    if(saveBtn){
      saveBtn.disabled = true;
      saveBtn.style.opacity = '0.65';
      saveBtn.textContent = 'Saving...';
    }

    const timeSel = document.getElementById('f-timesig').value;
    const timeVal = timeSel==='custom' ? (document.getElementById('f-timesig-custom').value.trim()||'4/4') : timeSel;
    // (2026-07-13) save explicit editor flag & folders; prev: re-assigned by title
    const song = {
      ...d,
      flag: d.flag !== undefined && d.flag !== null ? d.flag : ((getSongFlag(d)?.key) || 'none'),
      introMelody: (document.getElementById('f-intro-melody')?.value || '').trim(),
      referenceUrl: (document.getElementById('f-reference-url')?.value || '').trim(),
      // (2026-07-13) preserve introMelodyCollapsed & hideCueCard; prev: intro only
      introMelodyCollapsed: !!d.introMelodyCollapsed,
      hideCueCard: !!d.hideCueCard,
      // (2026-07-13) mark userEdited so liturgical dialogue edits persist in DB; prev: none
      userEdited: true,
      title: d.isLiturgical ? titleVal : cleanSongTitleForDisplay(titleVal).toUpperCase(),
      // (2026-07-13) read artist value directly from typeable dropdown; prev: complex
      library: isPersonalSong(d) ? 'personal' : 'mass',
      artist: (function(){
        const raw = (document.getElementById('f-artist')?.value || '').trim();
        if(isPersonalSong(d)){
          if(raw) registerPersonalArtist(raw);
          return raw;
        }
        const finalA = raw || inferSongArtist(titleVal, document.getElementById('f-body').value) || '';
        if(finalA) registerKnownArtist(finalA);
        return finalA;
      })(),
      // (2026-07-13) auto-detect key & reverse-transpose to base key on save; prev: raw key
      key: (function(){
        const entered = (document.getElementById('f-key').value || '').trim();
        const detected = detectKeyFromBody(document.getElementById('f-body').value || '') || '';
        const chosen = entered || detected;
        if(!chosen) return '';
        return (editTransposeSemi && typeof transposeChord === 'function')
          ? transposeChord(chosen, -editTransposeSemi, !!d.preferFlats)
          : chosen;
      })(),
      capo: +document.getElementById('f-capo').value || 0,
      tempo: +document.getElementById('f-tempo').value || 90,
      timeSig: timeVal,
      style: document.getElementById('f-style').value.trim(),
      instrument: document.getElementById('f-instrument').value.trim(),
      categories: d.categories || [],
      massParts: d.massParts || [],
      // (2026-07-13) reverse-transpose edited chords back to base key while keeping offset; prev: raw
      transposeOffset: editTransposeSemi,
      // (2026-07-13) decode zero-width voice markers back to M:/W: on save; prev: raw textarea
      body: (function(){
        const decoded = decodeEditorVoiceMarkers(document.getElementById('f-body').value);
        return editTransposeSemi ? transposeBody(decoded, -editTransposeSemi, !!d.preferFlats) : decoded;
      })(),
    };
    if(song.artist){
      if(isPersonalSong(song)) registerPersonalArtist(song.artist);
      else registerKnownArtist(song.artist);
    }
    const idx = state.songs.findIndex(s=>s.id===song.id);
    // (2026-07-13) capture previous song snapshot for Save Undo snackbar; prev: none
    const prevSongSnap = idx >= 0 ? JSON.parse(JSON.stringify(state.songs[idx])) : null;
    const changedParts = [];
    if(prevSongSnap){
      if(prevSongSnap.title !== song.title) changedParts.push('title');
      if(prevSongSnap.artist !== song.artist) changedParts.push('artist');
      if(prevSongSnap.key !== song.key) changedParts.push('key');
      if(prevSongSnap.body !== song.body) changedParts.push('lyrics/chords');
      if(JSON.stringify(prevSongSnap.categories||[]) !== JSON.stringify(song.categories||[])) changedParts.push('folders');
      if(JSON.stringify(prevSongSnap.massParts||[]) !== JSON.stringify(song.massParts||[])) changedParts.push('mass parts');
      if(prevSongSnap.flag !== song.flag) changedParts.push('flag');
    }
    const cleanT = cleanSongTitleForDisplay(song.title);
    const saveMsg = prevSongSnap
      ? (changedParts.length ? `Updated ${changedParts.slice(0,3).join(', ')} in "${cleanT}"` : `Saved "${cleanT}"`)
      : `Created "${cleanT}"`;
    if(idx>=0) state.songs[idx] = song; else state.songs.push(song);
    state.currentId = song.id;
    try{ LocalAdapter.set('song:' + song.id, JSON.stringify(song)).catch(()=>{}); }catch(e){}

    Store.saveSong(song).catch(e=>console.error('Background save failed:', e)).finally(()=>{
      state.isSavingSong = false;
    });

    // (2026-07-13) clear back cancel handler on editor save; prev: none
    window.handleEditorCancel = null;
    closeEditorOverlay(()=>{
      state.view = state.editorCameFrom === 'viewer' ? 'viewer' : 'list';
      render();
      showToast(saveMsg, {
        undo: async ()=>{
          if(prevSongSnap){
            const curI = state.songs.findIndex(s => s.id === prevSongSnap.id);
            if(curI >= 0) state.songs[curI] = prevSongSnap; else state.songs.push(prevSongSnap);
            try{ LocalAdapter.set('song:' + prevSongSnap.id, JSON.stringify(prevSongSnap)).catch(()=>{}); }catch(e){}
            await Store.saveSong(prevSongSnap).catch(()=>{});
            render();
            showToast(`Undid changes to "${cleanSongTitleForDisplay(prevSongSnap.title)}"`);
          } else {
            state.songs = state.songs.filter(s => s.id !== song.id);
            await Store.deleteSong(song.id).catch(()=>{});
            if(state.currentId === song.id){ state.currentId = null; state.view = 'list'; }
            render();
            showToast(`Removed "${cleanT}"`);
          }
        }
      });
    });
  };
  // (2026-07-13) wire confirmation & cue modals in editor; prev: unwired stuck modal
  wireModal();
}

/* ============================================================
   SETLISTS / MASS PLANS
   ============================================================
   A setlist is an ordered sequence of items — song references and
   custom section labels (e.g. "Entrance Songs", "Kyrie", "Gloria") —
   built for a specific Mass. A setlist can be a reusable Template
   (no date) or a dated instance tied to an actual Mass; templates can
   be duplicated into a new dated plan without disturbing the original.
   Reordering uses up/down controls rather than drag-and-drop, since
   that's reliable across every phone without extra libraries. */

function newSetlistItemId(){ return 'i' + uid(); }

// (2026-07-13) match folders ui for setlists with drag reorder & hide/unhide; prev: simple list
// (2026-07-13) Mass Lineup quick-share code/link encoder & importer; prev: none
function encodeMassLineupCode(sl){
  const payload = {
    n: sl.name || 'Sunday Mass Lineup',
    d: sl.date || '',
    c: sl.color || 'purple',
    p: state.psalmActiveSlot || 0,
    i: (sl.items || []).map(it => {
      if(it.type === 'section') return { s: it.label || '' };
      const song = state.songs.find(x => x.id === it.songId);
      return { id: it.songId, t: song ? cleanSongTitleForDisplay(song.title) : '' };
    })
  };
  return 'CBP1:' + btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}
// (2026-07-13) block lineup code import for allseasonschoir members; prev: allowed
async function importMassLineupCode(rawInput){
  if(isPptOnlyUser()) return;
  const str = String(rawInput || '').trim();
  const match = str.match(/CBP1:[A-Za-z0-9+/=_-]+/) || (str.includes('lineup=') ? [decodeURIComponent((str.split('lineup=')[1] || '').split('&')[0])] : null);
  const code = match ? match[0] : str;
  const b64 = code.replace(/^CBP1:/, '').trim();
  const data = JSON.parse(decodeURIComponent(escape(atob(b64))));
  if(!data || !Array.isArray(data.i)) throw new Error('Invalid lineup code');
  const norm = (x)=> String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const items = [];
  for(const row of data.i){
    if(typeof row.s === 'string'){
      items.push({ type: 'section', label: row.s });
    } else {
      let found = state.songs.find(x => x.id === row.id);
      if(!found && row.t){
        const nt = norm(row.t);
        found = state.songs.find(x => norm(cleanSongTitleForDisplay(x.title)) === nt);
      }
      if(found) items.push({ type: 'song', songId: found.id });
    }
  }
  if(typeof data.p === 'number' && data.p >= 0) state.psalmActiveSlot = data.p;
  const newSl = {
    id: uid(),
    name: data.n || 'Shared Mass Lineup',
    date: data.d || '',
    color: data.c || 'purple',
    isTemplate: false,
    enabledInChips: true,
    items,
    dateModified: Date.now()
  };
  state.setlists.unshift(newSl);
  LocalAdapter.save('setlist:' + newSl.id, newSl);
  await Store.saveSetlist(newSl).catch(()=>{});
  state.activeSetlistId = newSl.id;
  state.view = 'setlist-editor';
  showToast('Imported "' + newSl.name + '" (' + items.filter(x=>x.type==='song').length + ' songs)');
  render();
}
function openShareLineupModal(sl){
  const old = document.getElementById('lineup-share-modal');
  if(old) old.remove();
  const code = encodeMassLineupCode(sl);
  const baseUrl = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.origin + location.pathname + '?lineup=' + encodeURIComponent(code)) : code;
  const modal = document.createElement('div');
  modal.id = 'lineup-share-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(5,8,16,0.78);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="width:min(92vw,460px);background:var(--bg-elev);border:1px solid var(--line);border-radius:16px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,0.65);">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
        <div style="font-weight:800;font-size:15px;color:var(--text);">Share Mass Lineup</div>
        <button type="button" class="icon-btn" id="btn-close-share-sl" style="width:30px;height:30px;">${iconClose()}</button>
      </div>
      <div style="font-size:12px;color:var(--text-dim);margin-bottom:10px;">Includes all songs, Mass sections, and active Psalm slot (P${(state.psalmActiveSlot||0)+1}).</div>
      <textarea readonly id="share-lineup-box" rows="3" style="width:100%;box-sizing:border-box;background:var(--bg-elev2);border:1px solid var(--line);border-radius:10px;color:var(--text);font-family:'JetBrains Mono',monospace;font-size:11px;padding:9px;resize:none;">${escapeHtml(code)}</textarea>
      <div style="display:flex;gap:8px;margin-top:12px;">
        <button type="button" class="btn btn-primary" id="btn-copy-lineup-link" style="flex:1;">Copy Share Link</button>
        <button type="button" class="btn btn-secondary" id="btn-copy-lineup-code" style="flex:1;">Copy Code</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e)=>{ if(e.target === modal) modal.remove(); });
  modal.querySelector('#btn-close-share-sl').onclick = ()=> modal.remove();
  modal.querySelector('#btn-copy-lineup-link').onclick = ()=>{
    navigator.clipboard?.writeText(baseUrl).then(()=> showToast('Share link copied')).catch(()=> showToast('Copy from box above'));
  };
  modal.querySelector('#btn-copy-lineup-code').onclick = ()=>{
    navigator.clipboard?.writeText(code).then(()=> showToast('Lineup code copied')).catch(()=> showToast('Copy from box above'));
  };
}
// (2026-07-13) block lineup import modal for allseasonschoir members; prev: allowed
function openImportLineupModal(){
  if(isPptOnlyUser()) return;
  const old = document.getElementById('lineup-import-modal');
  if(old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'lineup-import-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(5,8,16,0.78);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="width:min(92vw,460px);background:var(--bg-elev);border:1px solid var(--line);border-radius:16px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,0.65);">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
        <div style="font-weight:800;font-size:15px;color:var(--text);">Import Shared Mass Lineup</div>
        <button type="button" class="icon-btn" id="btn-close-imp-sl" style="width:30px;height:30px;">${iconClose()}</button>
      </div>
      <textarea id="import-lineup-input" rows="3" placeholder="Paste CBP1:... lineup code or shared link here..." style="width:100%;box-sizing:border-box;background:var(--bg-elev2);border:1px solid var(--line);border-radius:10px;color:var(--text);font-family:'JetBrains Mono',monospace;font-size:11.5px;padding:9px;resize:none;"></textarea>
      <div style="display:flex;gap:8px;margin-top:12px;">
        <button type="button" class="btn btn-primary" id="btn-run-imp-sl" style="flex:1;">Import Lineup</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e)=>{ if(e.target === modal) modal.remove(); });
  modal.querySelector('#btn-close-imp-sl').onclick = ()=> modal.remove();
  modal.querySelector('#btn-run-imp-sl').onclick = async ()=>{
    const val = modal.querySelector('#import-lineup-input').value;
    try{ await importMassLineupCode(val); modal.remove(); }
    catch(err){ showToast('Invalid lineup code'); }
  };
}
function renderSetlistsView(){
  if(isPptOnlyUser()){ state.view = 'list'; return renderListView(); }
  const renderPreviewChips = ()=>{
    const active = state.setlists.filter(sl => sl.enabledInChips !== false);
    if(!active.length){
      return `<div style="font-size:12px;color:var(--text-dim);font-style:italic;padding:4px 0;">No setlists in chips row. Tap the eye icon below to show.</div>`;
    }
    // (2026-07-13) render custom theme color on setlist rows; prev: fixed purple
    return active.map(sl=>{
      const st = FOLDER_THEMES[sl.color || 'purple'] || FOLDER_THEMES.purple;
      return `<div class="chip" style="background:${st.dim};border-color:${st.accent};color:${st.accent};font-size:12px;padding:4px 10px;flex-shrink:0;">
        <span class="chip-dot" style="background:${st.swatch};margin-right:5px;"></span>${escapeHtml(sl.name)}
      </div>`;
    }).join('');
  };

  const rows = state.setlists.map(sl=>{
    const st = FOLDER_THEMES[sl.color || 'purple'] || FOLDER_THEMES.purple;
    const songCount = (sl.items||[]).filter(it=>it.type==='song').length;
    const isChip = sl.enabledInChips !== false;
    const subLabel = sl.isTemplate ? 'Template' : (sl.date ? escapeHtml(sl.date) : 'No date');
    return `
      <div class="song-row setlist-manage-row" data-setlist-id="${sl.id}" style="display:flex;align-items:center;gap:12px;padding:12px 14px;background:var(--bg-elev);border:1px solid var(--line);border-radius:14px;margin-bottom:8px;touch-action:pan-y;">
        <span style="display:flex;align-items:center;width:22px;height:22px;color:${st.accent};flex-shrink:0;">${iconSetlist()}</span>
        <div class="setlist-row-clickable" data-open-setlist="${sl.id}" style="flex:1;min-width:0;cursor:pointer;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-weight:700;font-size:15px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(sl.name)}</span>
            <span class="chip-dot" style="background:${st.swatch};flex-shrink:0;"></span>
          </div>
          <div style="font-size:12px;color:var(--text-dim);margin-top:2px;">${songCount} song${songCount===1?'':'s'} &middot; ${subLabel}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <button class="icon-btn" data-toggle-sl-chip="${sl.id}" title="${isChip ? 'Hide from chips row' : 'Show in chips row'}" style="width:30px;height:30px;padding:5px;opacity:${isChip ? '1' : '0.45'};color:${isChip ? '#c084fc' : 'var(--text-dim)'};">${isChip ? iconEye() : iconEyeOff()}</button>
          <button class="icon-btn" data-edit-setlist="${sl.id}" title="Edit setlist" style="width:30px;height:30px;padding:5px;opacity:0.8;">${iconEdit()}</button>
          <button class="icon-btn" data-delete-setlist="${sl.id}" title="Delete setlist" style="width:30px;height:30px;padding:5px;opacity:0.8;color:var(--danger);">${iconTrash()}</button>
          <span class="song-drag-handle setlist-drag-handle" data-setlist-drag-handle="1" title="Hold and drag to reorder chips" style="cursor:grab;touch-action:none;padding:6px;display:flex;align-items:center;color:var(--text-dim);user-select:none;">${iconDragBars()}</span>
        </div>
      </div>`;
  }).join('');

  app.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" id="btn-back-setlists">${iconBack()}</button>
      <h1>Setlists / Mass Plans</h1>
      <button class="icon-btn" id="btn-import-lineup-code" title="Import Shared Mass Lineup Code" style="color:var(--accent);font-size:12px;font-weight:800;width:auto;padding:0 10px;">Import Code</button>
      <button class="icon-btn" id="btn-top-add-setlist" title="New Setlist" style="color:#a855f7;">${iconSetlist()}</button>
    </div>
    <div class="list-wrap" id="setlists-page-wrap" style="padding:14px 16px 80px;">
      <div style="margin-bottom:12px;">
        <div style="font-size:11px;font-weight:700;color:var(--text-dim);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:6px;">Setlist Chips Order Preview</div>
        <div id="setlists-live-chips" style="display:flex;gap:6px;overflow-x:auto;padding-bottom:6px;scrollbar-width:none;">
          ${renderPreviewChips()}
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px;">
        <span style="font-size:12px;color:var(--text-dim);display:flex;align-items:center;gap:4px;">
          Hold &amp; drag <span style="display:inline-flex;color:var(--text);">${iconDragBars()}</span> to reorder chips &amp; setlists
        </span>
        <span style="font-size:11.5px;color:#c084fc;font-weight:700;">${state.setlists.length} Setlists</span>
      </div>
      <div id="setlists-drag-list">
        ${rows.length ? rows : '<div class="empty-state">No setlists created yet. Tap + to add one.</div>'}
      </div>
    </div>
    <button class="fab" id="fab-add-setlist-page" title="New Setlist">+</button>
    ${modalHtml()}
  `;

  document.getElementById('btn-back-setlists').onclick = ()=>{ state.view='list'; render(); };
  const addSetlist = ()=>{ state.modal = {type:'new-setlist'}; renderSetlistsView(); };
  const impLineupBtn = document.getElementById('btn-import-lineup-code');
  if(impLineupBtn) impLineupBtn.onclick = ()=> openImportLineupModal();
  const topAdd = document.getElementById('btn-top-add-setlist');
  if(topAdd) topAdd.onclick = addSetlist;
  const fabAdd = document.getElementById('fab-add-setlist-page');
  if(fabAdd) fabAdd.onclick = addSetlist;

  // (2026-07-13) long-press setlist row opens Edit/Color/Duplicate modal; prev: click only
  document.querySelectorAll('[data-open-setlist]').forEach(el=>{
    let lpTimer = null, lpFired = false;
    const cancelLp = ()=>{ if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; } };
    el.onpointerdown = ()=>{
      lpFired = false;
      cancelLp();
      lpTimer = setTimeout(()=>{
        lpTimer = null; lpFired = true;
        state.modal = { type: 'rename-setlist', id: el.dataset.openSetlist };
        render();
      }, 420);
    };
    el.onpointerup = cancelLp;
    el.onpointercancel = cancelLp;
    el.onpointermove = cancelLp;
    el.oncontextmenu = (e)=>{ e.preventDefault(); cancelLp(); state.modal = { type: 'rename-setlist', id: el.dataset.openSetlist }; render(); };
    el.onclick = ()=>{
      if(lpFired){ lpFired = false; return; }
      state.filterFlag = null;
      state.filterMassPart = null;
      state.filterCat = null;
      state.filterSetlistId = el.dataset.openSetlist;
      state.view = 'list';
      render();
    };
  });

  document.querySelectorAll('[data-toggle-sl-chip]').forEach(btn=>{
    btn.onclick = async (e)=>{
      e.stopPropagation();
      const id = btn.dataset.toggleSlChip;
      const target = state.setlists.find(s=>s.id===id);
      if(!target) return;
      target.enabledInChips = !(target.enabledInChips !== false);
      LocalAdapter.save('setlist:'+target.id, target);
      Store.saveSetlist(target).catch(err=>console.warn(err));
      showToast(target.enabledInChips ? 'Setlist added to chips' : 'Setlist hidden from chips');
      renderSetlistsView();
    };
  });

  document.querySelectorAll('[data-edit-setlist]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      state.currentSetlistId = btn.dataset.editSetlist;
      state.view = 'setlist-editor';
      render();
    };
  });

  document.querySelectorAll('[data-delete-setlist]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      const id = btn.dataset.deleteSetlist;
      const sl = state.setlists.find(s=>s.id===id);
      if(!sl) return;
      // (2026-07-13) move setlist to trash on delete; prev: permanent delete
      showConfirmModal({
        title: 'Delete Setlist',
        message: `Move setlist "${sl.name}" to trash?`,
        confirmText: 'Move to Trash',
        danger: true,
        onConfirm: async ()=>{
          await moveToTrash('setlist', sl);
          state.setlists = state.setlists.filter(s=>s.id!==id);
          LocalAdapter.delete('setlist:'+id);
          Store.deleteSetlist(id).catch(err=>console.warn(err));
          if(state.filterSetlistId === id) state.filterSetlistId = null;
          showToast(`Moved "${sl.name}" to trash`);
          renderSetlistsView();
        }
      });
    };
  });

  wireSetlistDragSorting();
  wireModal();
}

// (2026-07-13) wire drag reordering for setlist rows & chips; prev: none
function wireSetlistDragSorting(){
  const listWrap = document.getElementById('setlists-drag-list');
  const previewWrap = document.getElementById('setlists-live-chips');
  if(!listWrap) return;

  const updatePreviewChips = ()=>{
    if(!previewWrap) return;
    const currentIds = Array.from(listWrap.querySelectorAll('.setlist-manage-row')).map(r=>r.dataset.setlistId);
    const active = currentIds.map(id=>state.setlists.find(s=>s.id===id)).filter(s=>s && s.enabledInChips !== false);
    if(!active.length){
      previewWrap.innerHTML = `<div style="font-size:12px;color:var(--text-dim);font-style:italic;padding:4px 0;">No setlists in chips row. Tap the eye icon below to show.</div>`;
      return;
    }
    previewWrap.innerHTML = active.map(sl=>{
      return `<div class="chip" style="background:rgba(168,85,247,0.18);border-color:#a855f7;color:#c084fc;font-size:12px;padding:4px 10px;flex-shrink:0;">
        <span class="chip-dot" style="background:#a855f7;margin-right:5px;"></span>${escapeHtml(sl.name)}
      </div>`;
    }).join('');
  };

  listWrap.querySelectorAll('.setlist-manage-row').forEach(el=>{
    const handle = el.querySelector('[data-setlist-drag-handle]');
    if(!handle) return;

    const startDrag = (startEvt)=>{
      startEvt.stopPropagation();
      if(startEvt.cancelable) startEvt.preventDefault();

      el.classList.add('is-dragging');
      if(navigator.vibrate) navigator.vibrate(12);

      let currentY = (startEvt.touches && startEvt.touches[0]) ? startEvt.touches[0].clientY : startEvt.clientY;
      let dragging = true;

      const updateDomOrder = (clientY)=>{
        const siblings = Array.from(listWrap.querySelectorAll('.setlist-manage-row'));
        for(const sib of siblings){
          if(sib === el) continue;
          const r = sib.getBoundingClientRect();
          const mid = r.top + r.height / 2;
          if(clientY < mid){
            listWrap.insertBefore(el, sib);
            updatePreviewChips();
            return;
          }
        }
        listWrap.appendChild(el);
        updatePreviewChips();
      };

      const onMove = (moveEvt)=>{
        if(!dragging) return;
        if(moveEvt.cancelable) moveEvt.preventDefault();
        currentY = (moveEvt.touches && moveEvt.touches[0]) ? moveEvt.touches[0].clientY : moveEvt.clientY;
        updateDomOrder(currentY);
      };

      const onEnd = ()=>{
        if(!dragging) return;
        dragging = false;
        el.classList.remove('is-dragging');
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', onEnd);
        window.removeEventListener('touchcancel', onEnd);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onEnd);

        const newOrder = Array.from(listWrap.querySelectorAll('.setlist-manage-row')).map(r=>r.dataset.setlistId);
        const map = new Map(state.setlists.map(s=>[s.id, s]));
        state.setlists = newOrder.map(id=>map.get(id)).filter(Boolean);
        LocalAdapter.save('meta:setlistOrder', newOrder);
        Store.saveSetlistOrder(newOrder).catch(err=>console.warn(err));
        showToast('Setlist & chips order saved');
      };

      window.addEventListener('touchmove', onMove, {passive:false});
      window.addEventListener('touchend', onEnd);
      window.addEventListener('touchcancel', onEnd);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onEnd);
    };

    handle.addEventListener('touchstart', startDrag, {passive:false});
    handle.addEventListener('mousedown', startDrag);
  });
}

// (2026-07-13) dedicated folders page with 3-line drag sorting; prev: none
function renderFoldersView(){
  if(isPptOnlyUser()){ state.view = 'list'; return renderListView(); }
  const renderPreviewChips = ()=>{
    return state.categories.map(c=>{
      const ct = getFolderTheme(c);
      return `<div class="chip" style="background:${ct.dim};border-color:${ct.accent};color:${ct.accent};font-size:12px;padding:4px 10px;flex-shrink:0;">
        <span class="chip-dot" style="background:${ct.swatch};margin-right:5px;"></span>${escapeHtml(c)}
      </div>`;
    }).join('');
  };

  const rows = state.categories.map(c=>{
    // (2026-07-13) use unique non-personal folder count; prev: raw filter
    const count = countUniqueFolderSongs(c);
    const ct = getFolderTheme(c);
    return `
      <div class="song-row folder-manage-row" data-cat="${escapeHtml(c)}" style="display:flex;align-items:center;gap:12px;padding:13px 14px;background:var(--bg);border-bottom:1px solid var(--line);margin:0;touch-action:pan-y;">
        <span style="display:flex;align-items:center;width:22px;height:22px;color:${ct.swatch};flex-shrink:0;">${iconFolder()}</span>
        <div class="folder-row-clickable" data-open-cat="${escapeHtml(c)}" style="flex:1;min-width:0;cursor:pointer;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-weight:700;font-size:15px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(c)}</span>
            <span class="chip-dot" style="background:${ct.swatch};flex-shrink:0;"></span>
          </div>
          <div style="font-size:12px;color:var(--text-dim);margin-top:2px;">${count} song${count===1?'':'s'} &middot; ${ct.label} Theme</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <button class="icon-btn" data-edit-folder-cat="${escapeHtml(c)}" title="Edit folder & songs" style="width:30px;height:30px;padding:5px;opacity:0.8;">${iconEdit()}</button>
          <button class="icon-btn" data-delete-folder-cat="${escapeHtml(c)}" title="Delete folder" style="width:30px;height:30px;padding:5px;opacity:0.8;color:var(--danger);">${iconTrash()}</button>
          <span class="song-drag-handle folder-drag-handle" data-folder-drag-handle="1" title="Hold and drag to reorder chips" style="cursor:grab;touch-action:none;padding:6px;display:flex;align-items:center;color:var(--text-dim);user-select:none;">${iconDragBars()}</span>
        </div>
      </div>`;
  }).join('');

  app.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" id="btn-back-folders">${iconBack()}</button>
      <h1>Folders / Seasons</h1>
      <button class="icon-btn" id="btn-top-add-folder" title="New Folder" style="color:var(--accent);">${iconFolder()}</button>
    </div>
    <div class="list-wrap" id="folders-page-wrap" style="padding:14px 16px 80px;">
      <div style="margin-bottom:12px;">
        <div style="font-size:11px;font-weight:700;color:var(--text-dim);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:6px;">Folder Chips Order Preview</div>
        <div id="folders-live-chips" style="display:flex;gap:6px;overflow-x:auto;padding-bottom:6px;scrollbar-width:none;">
          ${renderPreviewChips()}
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px;">
        <span style="font-size:12px;color:var(--text-dim);display:flex;align-items:center;gap:4px;">
          Hold &amp; drag <span style="display:inline-flex;color:var(--text);">${iconDragBars()}</span> to reorder chips &amp; folders
        </span>
        <span style="font-size:11.5px;color:var(--accent);font-weight:700;">${state.categories.length} Folders</span>
      </div>
      <div id="folders-drag-list">
        ${rows.length ? rows : '<div class="empty-state">No folders created yet. Tap + to add one.</div>'}
      </div>
    </div>
    <button class="fab" id="fab-add-folder-page" title="Add Folder">+</button>
    ${modalHtml()}
  `;

  document.getElementById('btn-back-folders').onclick = ()=>{ state.view='list'; render(); };
  const addFolder = ()=>{ state.modal = {type:'categories'}; renderFoldersView(); };
  const topAdd = document.getElementById('btn-top-add-folder');
  if(topAdd) topAdd.onclick = addFolder;
  const fabAdd = document.getElementById('fab-add-folder-page');
  if(fabAdd) fabAdd.onclick = addFolder;

  // (2026-07-13) long-press folder row opens edit/duplicate modal; prev: edit icon only
  document.querySelectorAll('[data-open-cat]').forEach(el=>{
    let lpTimer = null, lpFired = false;
    const cancelLp = ()=>{ if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; } };
    el.onpointerdown = ()=>{
      lpFired = false;
      cancelLp();
      lpTimer = setTimeout(()=>{
        lpTimer = null; lpFired = true;
        state.modal = { type: 'edit-folder', folder: el.dataset.openCat, search: '' };
        render();
      }, 420);
    };
    el.onpointerup = cancelLp;
    el.onpointercancel = cancelLp;
    el.onpointermove = cancelLp;
    el.oncontextmenu = (e)=>{ e.preventDefault(); cancelLp(); state.modal = { type: 'edit-folder', folder: el.dataset.openCat, search: '' }; render(); };
    el.onclick = ()=>{
      if(lpFired){ lpFired = false; return; }
      state.libraryMode = 'mass';
      try{ localStorage.setItem('ui:libraryMode', 'mass'); }catch(e){}
      state.filterArtist = null;
      state.filterSetlistId = null;
      state.filterFlag = null;
      state.filterMassPart = null;
      state.filterCat = el.dataset.openCat;
      state.view = 'list';
      render();
    };
  });

  document.querySelectorAll('[data-edit-folder-cat]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      const folderName = btn.dataset.editFolderCat;
      state.modal = { type: 'edit-folder', folder: folderName, search: '' };
      renderFoldersView();
    };
  });

  // (2026-07-13) double confirmation & move folder to trash; prev: single permanent delete
  window.confirmAndTrashFolder = (cat, onDone)=>{
    showConfirmModal({
      title: 'Move Folder to Trash?',
      message: `Move folder "${cat}" to Trash? Songs inside won't be deleted.`,
      confirmText: 'Continue',
      danger: true,
      onConfirm: ()=>{
        setTimeout(()=>{
          showConfirmModal({
            title: 'Confirm Move to Trash',
            message: `Are you sure you want to move "${cat}" to the Trash Bin? You can still restore it from Trash later.`,
            confirmText: 'Move to Trash',
            danger: true,
            onConfirm: async ()=>{
              const affected = state.songs.filter(s=>(s.categories||[]).includes(cat));
              const trashId = await moveToTrash('folder', { name: cat, songIds: affected.map(s=>s.id) });
              state.categories = state.categories.filter(c=>c!==cat);
              LocalAdapter.save('categories', state.categories);
              Store.saveCategories(state.categories).catch(err=>console.warn(err));
              for(const s of affected){
                s.categories = s.categories.filter(c=>c!==cat);
                LocalAdapter.save('song:'+s.id, s);
                Store.saveSong(s).catch(err=>console.warn(err));
              }
              if(state.filterCat===cat) state.filterCat = 'All';
              if(typeof onDone === 'function') onDone();
              showToast(`Moved folder "${cat}" to trash`, {
                undo: async ()=>{ if(trashId){ await restoreFromTrash(trashId); render(); } }
              });
            }
          });
        }, 60);
      }
    });
  };
  document.querySelectorAll('[data-delete-folder-cat]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      window.confirmAndTrashFolder(btn.dataset.deleteFolderCat, ()=> renderFoldersView());
    };
  });

  wireFolderDragSorting();
  wireModal();
}

// (2026-07-13) wire drag reordering for folder rows & chips; prev: none
function wireFolderDragSorting(){
  const listWrap = document.getElementById('folders-drag-list');
  const previewWrap = document.getElementById('folders-live-chips');
  if(!listWrap) return;

  const updatePreviewChips = ()=>{
    if(!previewWrap) return;
    const currentCats = Array.from(listWrap.querySelectorAll('.folder-manage-row')).map(r=>r.dataset.cat);
    previewWrap.innerHTML = currentCats.map(c=>{
      const ct = getFolderTheme(c);
      return `<div class="chip" style="background:${ct.dim};border-color:${ct.accent};color:${ct.accent};font-size:12px;padding:4px 10px;flex-shrink:0;">
        <span class="chip-dot" style="background:${ct.swatch};margin-right:5px;"></span>${escapeHtml(c)}
      </div>`;
    }).join('');
  };

  listWrap.querySelectorAll('.folder-manage-row').forEach(el=>{
    const handle = el.querySelector('[data-folder-drag-handle]');
    if(!handle) return;

    const startDrag = (startEvt)=>{
      startEvt.stopPropagation();
      if(startEvt.cancelable) startEvt.preventDefault();

      el.classList.add('is-dragging');
      if(navigator.vibrate) navigator.vibrate(12);

      let currentY = (startEvt.touches && startEvt.touches[0]) ? startEvt.touches[0].clientY : startEvt.clientY;
      let dragging = true;

      const updateDomOrder = (clientY)=>{
        const siblings = Array.from(listWrap.querySelectorAll('.folder-manage-row'));
        for(const sib of siblings){
          if(sib === el) continue;
          const r = sib.getBoundingClientRect();
          const mid = r.top + r.height / 2;
          if(clientY < mid){
            listWrap.insertBefore(el, sib);
            updatePreviewChips();
            return;
          }
        }
        listWrap.appendChild(el);
        updatePreviewChips();
      };

      const onMove = (moveEvt)=>{
        if(!dragging) return;
        if(moveEvt.cancelable) moveEvt.preventDefault();
        currentY = (moveEvt.touches && moveEvt.touches[0]) ? moveEvt.touches[0].clientY : moveEvt.clientY;
        updateDomOrder(currentY);
      };

      const onEnd = ()=>{
        if(!dragging) return;
        dragging = false;
        el.classList.remove('is-dragging');
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', onEnd);
        window.removeEventListener('touchcancel', onEnd);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onEnd);

        const newOrder = Array.from(listWrap.querySelectorAll('.folder-manage-row')).map(r=>r.dataset.cat);
        state.categories = newOrder;
        LocalAdapter.save('categories', state.categories);
        Store.saveCategories(state.categories).catch(err=>console.warn(err));
        showToast('Folder & chips order saved');
      };

      window.addEventListener('touchmove', onMove, {passive:false});
      window.addEventListener('touchend', onEnd);
      window.addEventListener('touchcancel', onEnd);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onEnd);
    };

    handle.addEventListener('touchstart', startDrag, {passive:false});
    handle.addEventListener('mousedown', startDrag);
  });
}


// (2026-07-13) full settings view with accidental preference config; prev: wake lock only
function renderSettingsView() {
  syncWakeLock();
  const keepScreenPref = (typeof localStorage !== 'undefined' && localStorage.getItem('cbp_keep_screen')) || 'viewer';
  const cueAccidentalsPref = getCueAccidentalsPref();
  const userDisplay = firebaseUser ? (firebaseUser.displayName || firebaseUser.email || 'Director') : 'Guest';
  const userSub = firebaseUser ? (firebaseUser.email || (firebaseUser.isAnonymous ? 'Guest Account' : '')) : 'Local Storage Mode';

  app.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" id="btn-back-from-settings">${iconBack()}</button>
      <h1>App Settings</h1>
    </div>
    <div class="list-wrap settings-page-wrap" style="padding:16px 20px 80px;">
      
      <!-- Account Card -->
      <div class="settings-section-card" style="display:flex;align-items:center;gap:14px;padding:16px;background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;margin-bottom:18px;">
        <!-- (2026-07-13) add no-referrer & fallback on settings avatar; prev: bare img -->
        <div style="width:48px;height:48px;border-radius:50%;background:var(--bg-elev2);border:1.5px solid var(--accent);display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:800;color:var(--text);flex-shrink:0;overflow:hidden;">
          ${firebaseUser && firebaseUser.photoURL ? `<img src="${escapeHtml(firebaseUser.photoURL)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.textContent='${escapeHtml((userDisplay[0]||'C').toUpperCase())}'" style="width:100%;height:100%;border-radius:50%;object-fit:cover;"/>` : escapeHtml((userDisplay[0]||'C').toUpperCase())}
        </div>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:800;font-size:15px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(userDisplay)}</div>
          <div style="font-size:12px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(userSub)}</div>
          <div style="font-size:11px;color:var(--accent);font-weight:700;margin-top:2px;">&#9729; Database Sync Active</div>
        </div>
        ${Store.mode==='firebase' ? `
          <button class="btn btn-secondary" id="btn-settings-signout" style="padding:6px 12px;font-size:12px;min-height:32px;">Sign Out</button>
        ` : `
          <button class="btn btn-primary" id="btn-settings-signin" style="padding:6px 12px;font-size:12px;min-height:32px;">Sign In</button>
        `}
      </div>

      <!-- Appearance -->
      <div class="letter-divider" style="margin-top:8px;">APPEARANCE & THEME</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:18px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <div style="font-weight:700;font-size:14px;color:var(--text);">Color Appearance</div>
            <div style="font-size:12px;color:var(--text-dim);margin-top:2px;">Switch between Dark theme and Light high-contrast theme</div>
          </div>
          <div style="display:flex;background:var(--bg-elev2);border:1px solid var(--line);border-radius:12px;padding:3px;gap:2px;">
            <button id="btn-theme-dark" class="setting-toggle-btn ${state.theme==='dark'?'active':''}" style="border:none;background:${state.theme==='dark'?'var(--accent)':'transparent'};color:${state.theme==='dark'?'#000':'var(--text)'};font-weight:700;font-size:12px;padding:6px 12px;border-radius:9px;cursor:pointer;">&#9789; Dark</button>
            <button id="btn-theme-light" class="setting-toggle-btn ${state.theme==='light'?'active':''}" style="border:none;background:${state.theme==='light'?'var(--accent)':'transparent'};color:${state.theme==='light'?'#000':'var(--text)'};font-weight:700;font-size:12px;padding:6px 12px;border-radius:9px;cursor:pointer;">&#9728; Light</button>
          </div>
        </div>
      </div>

      <!-- (2026-07-13) PPT Parish & Choir Logo switcher & cloud uploader in Settings; prev: hardcoded -->
      <div class="letter-divider">PPT PARISH &amp; CHOIR LOGOS</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:18px;">
        ${(function(){
          const logos = getPptLogosState();
          return `
            <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;line-height:1.45;">
              Choose which Parish logo appears on the top-left and which Choir logo appears inside the top-right bookmark in PPT mode. Uploaded logos are saved and synced across your devices.
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <div style="font-weight:800;font-size:13px;color:var(--text);">Top-Left Parish / Church Logo</div>
              ${!isPptOnlyUser() ? '<button type="button" class="btn btn-secondary" id="btn-add-parish-logo" style="padding:5px 11px;font-size:11.5px;min-height:30px;">+ Add Parish</button>' : ''}
            </div>
            <div class="logo-mgr-grid" style="margin-bottom:16px;">
              ${logos.parishes.map(p => `
                <div class="logo-mgr-card ${logos.activeParishId === p.id ? 'is-selected' : ''}" data-select-parish="${escapeHtml(p.id)}">
                  ${(!p.isDefault && !isPptOnlyUser()) ? `<button type="button" class="logo-mgr-del" data-del-parish="${escapeHtml(p.id)}" title="Delete parish logo">&times;</button>` : ''}
                  <img class="logo-mgr-thumb" src="${escapeHtml(p.logoData)}" alt="" />
                  <div class="logo-mgr-name">${escapeHtml(p.name)}</div>
                  ${logos.activeParishId === p.id ? '<span class="logo-mgr-badge">Active</span>' : ''}
                </div>
              `).join('')}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <div style="font-weight:800;font-size:13px;color:var(--text);">Top-Right Choir Bookmark Logo</div>
              ${!isPptOnlyUser() ? '<button type="button" class="btn btn-secondary" id="btn-add-choir-logo" style="padding:5px 11px;font-size:11.5px;min-height:30px;">+ Add Choir</button>' : ''}
            </div>
            <div class="logo-mgr-grid">
              ${logos.choirs.map(c => `
                <div class="logo-mgr-card ${logos.activeChoirId === c.id ? 'is-selected' : ''}" data-select-choir="${escapeHtml(c.id)}">
                  ${(!c.isDefault && !isPptOnlyUser()) ? `<button type="button" class="logo-mgr-del" data-del-choir="${escapeHtml(c.id)}" title="Delete choir logo">&times;</button>` : ''}
                  <div class="logo-mgr-bookmark-thumb"><img src="${escapeHtml(c.logoData)}" alt="" /></div>
                  <div class="logo-mgr-name">${escapeHtml(c.name)}</div>
                  ${logos.activeChoirId === c.id ? '<span class="logo-mgr-badge">Active</span>' : ''}
                </div>
              `).join('')}
            </div>
          `;
        })()}
      </div>

      <!-- (2026-07-13) Mass responses language (Bisaya/English) & Homily presider settings; prev: none -->
      <div class="letter-divider">MASS RESPONSES &amp; HOMILY (PPT &amp; CUES)</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:18px;">
        <!-- (2026-07-13) compact sliding Bisaya/English toggle in Settings; prev: two large buttons -->
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
          <div style="min-width:0;">
            <div style="font-size:13.5px;font-weight:700;color:var(--text);">Responses &amp; Cues Language</div>
            <div style="font-size:11.5px;color:var(--text-dim);margin-top:2px;">Mass Part names stay in English</div>
          </div>
          <div class="mass-lang-toggle" id="settings-mass-lang-toggle" data-lang="${getMassLang()==='english'?'english':'bisaya'}" role="group" aria-label="Mass responses language">
            <span class="mass-lang-thumb" aria-hidden="true"></span>
            <button type="button" class="mass-lang-opt" data-lang-opt="bisaya">Bisaya</button>
            <button type="button" class="mass-lang-opt" data-lang-opt="english">English</button>
          </div>
        </div>
        <div style="font-size:11.5px;font-weight:700;color:var(--text-dim);letter-spacing:0.4px;text-transform:uppercase;margin-bottom:6px;">Homily Slide Subtitle (Presider)</div>
        <input type="text" class="input" id="input-homily-presider" value="${escapeHtml(getHomilyPresider())}" placeholder="Presided by Rev. Fr. ..." style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;background:var(--bg-elev2);border:1px solid var(--line);color:var(--text);font-size:13px;" />
      </div>

      <!-- Display & Battery Optimization -->
      <div class="letter-divider">SCREEN WAKE LOCK (STAGE & BATTERY)</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:18px;">
        <div style="font-size:12.5px;color:var(--text-dim);margin-bottom:12px;line-height:1.45;">
          Prevents tablet from turning off during rehearsal or Mass. Preserves battery by releasing wake lock in lists and when minimized.
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--text);cursor:pointer;padding:8px 10px;border-radius:10px;background:var(--bg-elev2);">
            <input type="radio" name="opt_wake_lock" value="viewer" ${keepScreenPref==='viewer'?'checked':''} style="accent-color:var(--accent);">
            <div style="flex:1;">
              <span style="font-weight:700;">Viewer Only (Recommended)</span>
              <div style="font-size:11.5px;color:var(--text-dim);">Screen stays awake only when reading sheet music. Maximum battery life.</div>
            </div>
          </label>
          <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--text);cursor:pointer;padding:8px 10px;border-radius:10px;background:var(--bg-elev2);">
            <input type="radio" name="opt_wake_lock" value="always" ${keepScreenPref==='always'?'checked':''} style="accent-color:var(--accent);">
            <div style="flex:1;">
              <span style="font-weight:700;">Always Awake</span>
              <div style="font-size:11.5px;color:var(--text-dim);">Never turns off while app is open.</div>
            </div>
          </label>
          <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--text);cursor:pointer;padding:8px 10px;border-radius:10px;background:var(--bg-elev2);">
            <input type="radio" name="opt_wake_lock" value="off" ${keepScreenPref==='off'?'checked':''} style="accent-color:var(--accent);">
            <div style="flex:1;">
              <span style="font-weight:700;">System Default</span>
              <div style="font-size:11.5px;color:var(--text-dim);">Follows tablet OS sleep timeout.</div>
            </div>
          </label>
        </div>
      </div>

      <!-- (2026-07-13) accidental preference settings card; prev: none -->
      <div class="letter-divider">LITURGICAL CUE ACCIDENTALS</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:18px;">
        <div style="font-size:12.5px;color:var(--text-dim);margin-bottom:12px;line-height:1.45;">
          Choose whether liturgical cue chords and notes display flats (e.g. Bb, Eb) or sharps (e.g. A#, D#).
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--text);cursor:pointer;padding:8px 10px;border-radius:10px;background:var(--bg-elev2);">
            <input type="radio" name="opt_cue_accidentals" value="flats" ${cueAccidentalsPref==='flats'?'checked':''} style="accent-color:var(--accent);">
            <div style="flex:1;">
              <span style="font-weight:700;">Flats (Bb, Eb, Ab) &bull; Default</span>
              <div style="font-size:11.5px;color:var(--text-dim);">Spells cue notes using flats (e.g. Bb instead of A#). Standard for liturgical music.</div>
            </div>
          </label>
          <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--text);cursor:pointer;padding:8px 10px;border-radius:10px;background:var(--bg-elev2);">
            <input type="radio" name="opt_cue_accidentals" value="sharps" ${cueAccidentalsPref==='sharps'?'checked':''} style="accent-color:var(--accent);">
            <div style="flex:1;">
              <span style="font-weight:700;">Sharps (A#, D#, G#)</span>
              <div style="font-size:11.5px;color:var(--text-dim);">Spells cue notes and chords using sharp accidentals.</div>
            </div>
          </label>
        </div>
      </div>

      <!-- Liturgical & Folder Config -->
      <div class="letter-divider">ORGANIZATION & MASS PARTS</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:8px 16px;margin-bottom:18px;">
        <div class="dropdown-item" id="btn-settings-sort-folders" style="padding:12px 0;border-bottom:1px solid var(--line);cursor:pointer;">
          <span class="dropdown-icon">&#128193;</span>
          <div style="flex:1;">
            <div style="font-weight:700;font-size:13.5px;color:var(--text);">Folder Order & Sorting</div>
            <div class="dropdown-subtext">Reorder categories and customize folder colors</div>
          </div>
          <span style="color:var(--text-dim);">&rsaquo;</span>
        </div>
        <div class="dropdown-item" id="btn-settings-sort-massparts" style="padding:12px 0;cursor:pointer;">
          <span class="dropdown-icon">&#10022;</span>
          <div style="flex:1;">
            <div style="font-weight:700;font-size:13.5px;color:var(--text);">Mass Parts Order</div>
            <div class="dropdown-subtext">Manage fixed liturgical order and custom parts</div>
          </div>
          <span style="color:var(--text-dim);">&rsaquo;</span>
        </div>
      </div>

      <!-- About / Device Info -->
      <div class="letter-divider">APP INFO & TABLET SPECS</div>
      <div class="settings-card" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:18px;padding:16px;font-size:12.5px;color:var(--text-dim);line-height:1.6;">
        <div><strong>App:</strong> Choir Book Pro v2.4 (Tablet Optimized)</div>
        <div><strong>Screen View:</strong> ${window.innerWidth} x ${window.innerHeight} (${window.screen ? window.screen.width + ' x ' + window.screen.height : 'Tablet'})</div>
        <div><strong>Platform:</strong> ${window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() ? 'Android Native APK' : 'Web App / PWA'}</div>
        <div><strong>Songs Loaded:</strong> ${state.songs.length} &middot; <strong>Folders:</strong> ${state.categories.length}</div>
      </div>

    </div>
  `;

  document.getElementById('btn-back-from-settings').onclick = ()=>{
    state.view = 'list';
    render();
  };

  const btnDark = document.getElementById('btn-theme-dark');
  const btnLight = document.getElementById('btn-theme-light');
  if(btnDark) btnDark.onclick = ()=>{ setTheme('dark'); renderSettingsView(); };
  if(btnLight) btnLight.onclick = ()=>{ setTheme('light'); renderSettingsView(); };

  // (2026-07-13) wire sliding Bisaya/English pill toggle in Settings; prev: two separate buttons
  const settingsLangToggle = document.getElementById('settings-mass-lang-toggle');
  if(settingsLangToggle){
    settingsLangToggle.querySelectorAll('[data-lang-opt]').forEach(btn=>{
      btn.onclick = (e)=>{
        e.stopPropagation();
        const nextLang = btn.dataset.langOpt;
        if(getMassLang() === nextLang) return;
        setMassLang(nextLang);
        settingsLangToggle.setAttribute('data-lang', nextLang);
        showToast('Mass responses: ' + (nextLang === 'english' ? 'English' : 'Bisaya'));
      };
    });
  }
  const presInp = document.getElementById('input-homily-presider');
  if(presInp) presInp.oninput = (e)=>{ setHomilyPresider(e.target.value); };
  document.querySelectorAll('input[name="opt_wake_lock"]').forEach(el=>{
    el.onchange = (e)=>{
      try{ localStorage.setItem('cbp_keep_screen', e.target.value); }catch(err){}
      syncWakeLock();
      showToast('Wake lock preference updated');
    };
  });

  // (2026-07-13) wire accidental preference change; prev: none
  document.querySelectorAll('input[name="opt_cue_accidentals"]').forEach(el=>{
    el.onchange = (e)=>{
      try{ localStorage.setItem('cbp_cue_accidentals', e.target.value); }catch(err){}
      showToast(`Cue accidentals set to ${e.target.value === 'flats' ? 'Flats (Bb)' : 'Sharps (A#)'}`);
    };
  });

  // (2026-07-13) wire PPT Parish & Choir Logo select, upload & delete in Settings; prev: none
  const addParishBtn = document.getElementById('btn-add-parish-logo');
  if(addParishBtn) addParishBtn.onclick = ()=> openUploadPptLogoModal('parish');
  const addChoirBtn = document.getElementById('btn-add-choir-logo');
  if(addChoirBtn) addChoirBtn.onclick = ()=> openUploadPptLogoModal('choir');
  document.querySelectorAll('[data-select-parish]').forEach(el=>{
    el.onclick = async ()=>{
      const id = el.getAttribute('data-select-parish');
      const st = getPptLogosState();
      if(st.activeParishId === id) return;
      st.activeParishId = id;
      state.pptLogos = normalizePptLogosState(st);
      await Store.savePptLogos(state.pptLogos).catch(()=>{});
      showToast('Active Parish logo updated');
      renderSettingsView();
    };
  });
  document.querySelectorAll('[data-select-choir]').forEach(el=>{
    el.onclick = async ()=>{
      const id = el.getAttribute('data-select-choir');
      const st = getPptLogosState();
      if(st.activeChoirId === id) return;
      st.activeChoirId = id;
      state.pptLogos = normalizePptLogosState(st);
      await Store.savePptLogos(state.pptLogos).catch(()=>{});
      showToast('Active Choir logo updated');
      renderSettingsView();
    };
  });
  document.querySelectorAll('[data-del-parish]').forEach(btn=>{
    btn.onclick = async (e)=>{
      e.stopPropagation();
      const id = btn.getAttribute('data-del-parish');
      const st = getPptLogosState();
      st.parishes = st.parishes.filter(p => p.id !== id);
      if(st.activeParishId === id) st.activeParishId = 'default_shrine';
      state.pptLogos = normalizePptLogosState(st);
      await Store.savePptLogos(state.pptLogos).catch(()=>{});
      showToast('Parish logo removed');
      renderSettingsView();
    };
  });
  document.querySelectorAll('[data-del-choir]').forEach(btn=>{
    btn.onclick = async (e)=>{
      e.stopPropagation();
      const id = btn.getAttribute('data-del-choir');
      const st = getPptLogosState();
      st.choirs = st.choirs.filter(c => c.id !== id);
      if(st.activeChoirId === id) st.activeChoirId = 'default_choir';
      state.pptLogos = normalizePptLogosState(st);
      await Store.savePptLogos(state.pptLogos).catch(()=>{});
      showToast('Choir logo removed');
      renderSettingsView();
    };
  });
  const sortFold = document.getElementById('btn-settings-sort-folders');
  if(sortFold) sortFold.onclick = ()=>{ state.modal = { type:'sort-folders' }; render(); };

  const sortMp = document.getElementById('btn-settings-sort-massparts');
  if(sortMp) sortMp.onclick = ()=>{ state.modal = { type:'massparts' }; render(); };

  // (2026-07-13) wire settings signout to performUserSignOut; prev: auth signOut
  const signoutBtn = document.getElementById('btn-settings-signout');
  if(signoutBtn) signoutBtn.onclick = async ()=>{
    await performUserSignOut();
  };

  const signinBtn = document.getElementById('btn-settings-signin');
  if(signinBtn) signinBtn.onclick = ()=>{
    state.view = 'auth';
    render();
  };
}

function currentSetlist(){ return state.setlists.find(s=>s.id===state.currentSetlistId); }

// (2026-07-13) modern setlist editor cards, numbers & padding; prev: flat
function renderSetlistEditor(){
  const sl = currentSetlist();
  if(!sl){ state.view='setlists'; return renderSetlistsView(); }

  let songCount = 0;
  const itemRows = sl.items.map((item, idx)=>{
    const isFirst = idx===0, isLast = idx===sl.items.length-1;
    if(item.type==='section'){
      return `
        <div class="setlist-section-card" data-section-idx="${idx}" style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:rgba(224,142,66,0.1);border:1px solid rgba(224,142,66,0.3);border-left:4px solid var(--accent);border-radius:12px;margin:14px 0 8px;">
          <span style="display:flex;align-items:center;color:var(--accent);flex-shrink:0;">${iconForMassPart(item.label)}</span>
          <div style="flex:1;min-width:0;font-weight:800;font-size:12.5px;letter-spacing:0.6px;text-transform:uppercase;color:var(--accent);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.label)}</div>
          <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
            <button class="icon-btn" data-move-up="${idx}" ${isFirst?'disabled':''} title="Move Up" style="width:28px;height:28px;padding:4px;color:var(--accent);opacity:${isFirst?0.3:0.9};">${iconArrowUp()}</button>
            <button class="icon-btn" data-move-down="${idx}" ${isLast?'disabled':''} title="Move Down" style="width:28px;height:28px;padding:4px;color:var(--accent);opacity:${isLast?0.3:0.9};">${iconArrowDown()}</button>
            <button class="icon-btn" data-rename-section="${idx}" title="Rename Section" style="width:28px;height:28px;padding:4px;color:var(--accent);opacity:0.9;">${iconEdit()}</button>
            <button class="icon-btn" data-remove-item="${idx}" title="Remove Section" style="width:28px;height:28px;padding:4px;color:var(--danger);opacity:0.9;">${iconTrash()}</button>
          </div>
        </div>`;
    }
    songCount++;
    const song = state.songs.find(s=>s.id===item.songId);
    const title = song ? cleanSongTitleForDisplay(song.title) : '(song removed)';
    const vf = song ? getSongFlag(song) : null;
    const effArtist = song ? (getEffectiveSongArtist(song) || song.artist || '') : '';
    const effKey = song ? transposeKeyLabel(getEffectiveSongKey(song), song.transposeOffset||0) : '';
    const subParts = [];
    if(effArtist && effArtist.toLowerCase() !== 'unknown') subParts.push(escapeHtml(effArtist));
    if(effKey && effKey !== '—') subParts.push(`Key ${escapeHtml(effKey)}`);
    const sub = subParts.join(' &middot; ');

    return `
      <div class="song-row setlist-song-card" data-song-item-idx="${idx}" style="display:flex;align-items:center;gap:12px;padding:12px 14px;background:var(--bg-elev);border:1px solid var(--line);border-radius:14px;margin-bottom:8px;touch-action:manipulation;">
        <span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:var(--bg-elev2);border:1px solid var(--line);font-size:11px;font-weight:800;color:var(--text-dim);flex-shrink:0;">${songCount}</span>
        <div style="flex:1;min-width:0;cursor:pointer;">
          <div style="display:flex;align-items:center;gap:6px;">
            ${vf ? `<span class="song-flag-pill" style="background-color:${vf.color};"></span>` : ''}
            <span style="font-weight:700;font-size:14.5px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(title)}</span>
          </div>
          ${sub ? `<div style="font-size:12px;color:var(--text-dim);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sub}</div>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
          <button class="icon-btn" data-move-up="${idx}" ${isFirst?'disabled':''} title="Move Up" style="width:28px;height:28px;padding:4px;color:var(--text-dim);opacity:${isFirst?0.3:0.9};">${iconArrowUp()}</button>
          <button class="icon-btn" data-move-down="${idx}" ${isLast?'disabled':''} title="Move Down" style="width:28px;height:28px;padding:4px;color:var(--text-dim);opacity:${isLast?0.3:0.9};">${iconArrowDown()}</button>
          <button class="icon-btn" data-remove-item="${idx}" title="Remove Song" style="width:28px;height:28px;padding:4px;color:var(--danger);opacity:0.9;">${iconTrash()}</button>
        </div>
      </div>`;
  }).join('');

  app.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" id="btn-back">${iconBack()}</button>
      <h1 style="font-size:16px;font-weight:800;">${escapeHtml(sl.name)}</h1>
      <button class="icon-btn" id="btn-share-setlist" title="Share Mass Lineup Link/Code" style="color:var(--accent);"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg></button>
      <button class="icon-btn" id="btn-rename-setlist" title="Rename Plan">${iconEdit()}</button>
      <button class="icon-btn" id="btn-delete-setlist" title="Delete Plan" style="color:var(--danger);">${iconTrash()}</button>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 16px 6px;flex-shrink:0;">
      <!-- (2026-07-13) add toggle chip button in setlist editor; prev: template only -->
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="background:var(--bg-elev2);border:1px solid var(--line);border-radius:8px;padding:3px 10px;font-size:11px;font-weight:700;color:var(--accent);letter-spacing:0.3px;">${sl.isTemplate ? 'Template' : `Date: ${escapeHtml(sl.date||'No Date')}`}</span>
        <button type="button" class="chip ${sl.enabledInChips !== false ? 'active' : ''}" id="btn-toggle-chip-editor" style="font-size:11px;padding:3px 10px;cursor:pointer;border-color:rgba(168,85,247,0.5);${sl.enabledInChips !== false ? 'background:rgba(168,85,247,0.25);color:#c084fc;font-weight:700;' : ''}">
          <span style="margin-right:4px;">${iconSetlist()}</span>${sl.enabledInChips !== false ? '✓ In Folder Chips' : '+ Add to Chips'}
        </button>
      </div>
      <span style="font-size:12px;color:var(--text-dim);font-weight:600;">${sl.items.filter(i=>i.type!=='section').length} song(s) &middot; ${sl.items.filter(i=>i.type==='section').length} section(s)</span>
    </div>
    <div class="list-wrap" style="padding:6px 14px 100px;flex:1;overflow-y:auto;">
      <!-- (2026-07-13) improve setlist empty card & mass outline fill; prev: plain text -->
      ${sl.items.length ? itemRows : `
        <div class="empty-state-card" style="margin:28px 16px;padding:32px 20px;text-align:center;background:var(--bg-elev);border:1px dashed var(--line);border-radius:18px;">
          <div style="width:52px;height:52px;border-radius:16px;background:var(--accent-dim);color:var(--accent);display:inline-flex;align-items:center;justify-content:center;margin-bottom:14px;">
            ${iconMusic()}
          </div>
          <div style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:6px;">Plan is Empty</div>
          <div style="font-size:13px;color:var(--text-dim);line-height:1.5;max-width:280px;margin:0 auto 18px;">Add songs and section headers, or quickly populate the standard Mass parts outline.</div>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-empty-add-song" style="font-weight:700;">+ Add Songs</button>
            <button class="btn btn-secondary" id="btn-empty-quick-mass" style="font-weight:700;">+ Fill Mass Outline</button>
          </div>
        </div>
      `}
    </div>
    <div class="save-bar" style="display:flex;gap:10px;padding:12px 16px;background:var(--bg-elev);border-top:1px solid var(--line);flex-shrink:0;">
      <button class="btn btn-secondary" id="btn-add-section" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:13.5px;font-weight:700;border-radius:14px;min-height:44px;padding:8px 12px;">+ Section</button>
      <button class="btn btn-primary" id="btn-add-song" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:13.5px;font-weight:700;border-radius:14px;min-height:44px;padding:8px 14px;">+ Song</button>
      ${sl.isTemplate ? '<button class="btn btn-secondary" id="btn-duplicate-dated" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;font-weight:700;border-radius:14px;min-height:44px;padding:8px 10px;">Use for a date…</button>' : ''}
    </div>
    ${modalHtml()}
  `;

  // (2026-07-13) wire toggle chip button in setlist editor; prev: none
  const toggleChipEditor = document.getElementById('btn-toggle-chip-editor');
  if(toggleChipEditor){
    toggleChipEditor.onclick = async ()=>{
      sl.enabledInChips = !(sl.enabledInChips !== false);
      await Store.saveSetlist(sl);
      renderSetlistEditor();
    };
  }
  document.getElementById('btn-back').onclick = ()=>{ state.view='setlists'; state.currentSetlistId=null; render(); };
  const shareSlBtn = document.getElementById('btn-share-setlist');
  if(shareSlBtn) shareSlBtn.onclick = ()=> openShareLineupModal(sl);
  document.getElementById('btn-rename-setlist').onclick = ()=>{ state.modal = {type:'rename-setlist', id: sl.id}; renderSetlistEditor(); };
  // (2026-07-13) confirm modal for setlist deletion; prev: window.confirm
  document.getElementById('btn-delete-setlist').onclick = ()=>{
    // (2026-07-13) move setlist to trash on editor delete; prev: hard delete
    showConfirmModal({
      title: 'Delete Setlist',
      message: `Move "${sl.name}" to trash?`,
      confirmText: 'Move to Trash',
      danger: true,
      onConfirm: async ()=>{
        await moveToTrash('setlist', sl);
        await Store.deleteSetlist(sl.id);
        LocalAdapter.delete('setlist:'+sl.id);
        state.setlists = state.setlists.filter(s=>s.id!==sl.id);
        state.currentSetlistId = null;
        state.view = 'setlists';
        showToast(`Moved "${sl.name}" to trash`);
        render();
      }
    });
  };
  document.getElementById('btn-add-section').onclick = ()=>{ state.modal = {type:'add-section', setlistId: sl.id}; renderSetlistEditor(); };
  document.getElementById('btn-add-song').onclick = ()=>{ state.modal = {type:'add-song-to-setlist', setlistId: sl.id, search:'', folder:'All'}; renderSetlistEditor(); };
  const emptyAddSong = document.getElementById('btn-empty-add-song');
  if(emptyAddSong) emptyAddSong.onclick = ()=>{ state.modal = {type:'add-song-to-setlist', setlistId: sl.id, search:'', folder:'All'}; renderSetlistEditor(); };
  const emptyQuickMass = document.getElementById('btn-empty-quick-mass');
  if(emptyQuickMass){
    emptyQuickMass.onclick = async ()=>{
      const standardParts = ['Entrance', 'Kyrie', 'Gloria', 'Responsorial Psalm', 'Gospel Acclamation', 'Offertory', 'Sanctus', 'Memorial Acclamation', 'Great Amen', 'Our Father', 'Lamb of God', 'Communion', 'Recessional'];
      sl.items = standardParts.map(p => ({ type: 'section', id: newSetlistItemId(), label: p }));
      await Store.saveSetlist(sl);
      renderSetlistEditor();
    };
  }
  const dupBtn = document.getElementById('btn-duplicate-dated');
  if(dupBtn) dupBtn.onclick = ()=>{ state.modal = {type:'duplicate-setlist', id: sl.id}; renderSetlistEditor(); };

  const persist = async ()=>{ await Store.saveSetlist(sl); renderSetlistEditor(); };
  document.querySelectorAll('[data-move-up]').forEach(el=>{
    el.onclick = ()=>{
      const i = +el.dataset.moveUp;
      if(i>0){ [sl.items[i-1], sl.items[i]] = [sl.items[i], sl.items[i-1]]; persist(); }
    };
  });
  document.querySelectorAll('[data-move-down]').forEach(el=>{
    el.onclick = ()=>{
      const i = +el.dataset.moveDown;
      if(i<sl.items.length-1){ [sl.items[i+1], sl.items[i]] = [sl.items[i], sl.items[i+1]]; persist(); }
    };
  });
  document.querySelectorAll('[data-remove-item]').forEach(el=>{
    el.onclick = ()=>{ sl.items.splice(+el.dataset.removeItem, 1); persist(); };
  });
  document.querySelectorAll('[data-rename-section]').forEach(el=>{
    el.onclick = ()=>{
      const idx = +el.dataset.renameSection;
      state.modal = {type:'rename-section', setlistId: sl.id, itemIdx: idx};
      renderSetlistEditor();
    };
  });
  document.querySelectorAll('[data-song-item-idx]').forEach(el=>{
    el.onclick = (e)=>{
      if(e.target.closest('[data-move-up],[data-move-down],[data-remove-item]')) return;
      const idx = +el.dataset.songItemIdx;
      const item = sl.items[idx];
      if(item && item.songId && state.songs.find(s=>s.id===item.songId)){
        openViewer(item.songId, sl.id);
      }
    };
  });
  wireModal();
}


// (2026-07-13) dedicated liturgical SVG icons for Mass Parts; prev: text only
function iconForMassPart(name){
  const n = (name || '').toLowerCase().trim();
  if(n === 'entrance') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>`;
  }
  if(n === 'kyrie') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M6 8h12"/><circle cx="12" cy="8" r="2.5" fill="none"/></svg>`;
  }
  if(n === 'gloria') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"/></svg>`;
  }
  if(n === 'responsorial psalm' || n.includes('psalm')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
  }
  if(n === 'gospel acclamation' || n.includes('gospel') || n.includes('alleluia')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><line x1="12" y1="6" x2="12" y2="12"/><line x1="9.5" y1="8.5" x2="14.5" y2="8.5"/></svg>`;
  }
  if(n === 'offertory') {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12v10H4V12"/><path d="M2 7h20v5H2z"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>`;
  }
  if(n === 'sanctus' || n.includes('holy')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/><line x1="12" y1="2" x2="12" y2="4"/></svg>`;
  }
  if(n === 'memorial acclamation' || n.includes('memorial')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>`;
  }
  if(n === 'great amen' || n.includes('amen')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/></svg>`;
  }
  if(n === 'our father' || n.includes('father') || n.includes('amahan')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a9 9 0 0 1 9 9c0 4-3 7-9 11C6 18 3 15 3 11a9 9 0 0 1 9-9z"/><path d="M12 6v6M9 9h6"/></svg>`;
  }
  if(n === 'lamb of god' || n.includes('lamb') || n.includes('kordero')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/><line x1="12" y1="7" x2="12" y2="13"/><line x1="9" y1="9.5" x2="15" y2="9.5"/></svg>`;
  }
  if(n === 'communion' || n.includes('kalawat')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14v4c0 3.87-3.13 7-7 7s-7-3.13-7-7V4z"/><path d="M12 15v5"/><path d="M8 20h8"/><circle cx="12" cy="2.5" r="1.5" fill="currentColor"/></svg>`;
  }
  if(n === 'recessional' || n.includes('exit') || n.includes('ending') || n.includes('panapos')) {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>`;
}

// (2026-07-13) left-align sidebar top labels & keep folder rows clean; prev: space-between
// (2026-07-13) count unique non-personal songs in folder (no duplicates); prev: raw filter
function countUniqueFolderSongs(cat){
  const seen = new Set();
  for(const s of (state.songs || [])){
    if(!s || isPersonalSong(s)) continue;
    if((s.categories || []).includes(cat)) seen.add(s.id);
  }
  return seen.size;
}
function sidebarHtml(){
  const isSyncLoading = state.loading && (!state.songs || !state.songs.length);
  const countShimmer = '<span class="skeleton-shimmer" style="width:18px;height:12px;border-radius:4px;display:inline-block;"></span>';
  const folderItems = state.categories.map(c=>{
    const count = isSyncLoading ? countShimmer : countUniqueFolderSongs(c);
    const ct = getFolderTheme(c);
    return `
      <div class="side-item folder-item-row" data-goto-folder="${escapeHtml(c)}" style="display:flex;align-items:center;justify-content:space-between;padding:10px 8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow:hidden;">
          <span style="display:inline-flex;align-items:center;width:15px;height:15px;color:${ct.swatch};opacity:0.9;" title="Saved in database">${iconFolder()}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(c)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex:0 0 auto;">
          <span class="side-count">${count}</span>
          <button class="icon-btn folder-act-btn" data-rename-folder="${escapeHtml(c)}" title="Edit folder name, color & songs" style="width:24px;height:24px;padding:3px;opacity:0.7;">${iconEdit()}</button>
          <button class="icon-btn folder-act-btn" data-del-folder="${escapeHtml(c)}" title="Delete folder from database" style="width:24px;height:24px;padding:3px;opacity:0.7;color:var(--danger);">${iconTrash()}</button>
        </div>
      </div>`;
  }).join('');
  const orderedParts = [...state.massParts].sort((a,b)=>{
    const ia = DEFAULT_MASS_PARTS.indexOf(a);
    const ib = DEFAULT_MASS_PARTS.indexOf(b);
    if(ia >= 0 && ib >= 0) return ia - ib;
    if(ia >= 0) return -1;
    if(ib >= 0) return 1;
    return 0;
  });
  const massPartItems = orderedParts.map(mp=>{
    const count = isSyncLoading ? countShimmer : state.songs.filter(s=>(s.massParts||[]).includes(mp)).length;
    const isSelected = state.filterMassPart === mp;
    // (2026-07-13) add liturgical icons to mass part items; prev: text only
    return `
      <div class="side-item ${isSelected?'selected':''}" data-goto-masspart="${escapeHtml(mp)}" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;">
        <span style="display:flex;align-items:center;flex-shrink:0;color:var(--chord);opacity:0.95;">${iconForMassPart(mp)}</span>
        <span style="flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(mp)}</span>
        <span class="side-count">${count}</span>
      </div>`;
  }).join('');
  return `
    <div class="sidebar-backdrop ${state.sidebarOpen?'active':''}" id="sidebar-backdrop">
      <div class="sidebar" id="sidebar">
        <div class="sidebar-head">
          <!-- (2026-07-13) show app logo left of My Songbook in sidebar; prev: text only -->
          <div class="sidebar-brand" style="display:flex;align-items:center;gap:9px;font-weight:800;font-size:16px;min-width:0;"><img src="./icons/icon-192.png" alt="My Songbook" class="sidebar-app-logo" style="width:24px;height:24px;border-radius:6px;object-fit:cover;flex-shrink:0;"/><span>My Songbook</span></div>
          <button class="icon-btn" id="btn-close-sidebar">${iconClose()}</button>
        </div>
        <div class="side-item ${!state.filterFlag && !state.filterMassPart && state.filterCat==='All'?'selected':''}" data-goto-all="1" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;">${iconMusic()}</span><span style="flex:1;text-align:left;">All Songs</span></div>
        <div class="side-item ${!state.filterFlag && !state.filterMassPart && state.filterCat==='Favorites'?'selected':''}" data-goto-fav="1" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;color:var(--chord);">${iconStar(true)}</span><span style="flex:1;text-align:left;">Favorites</span></div>
        <!-- (2026-07-13) sidebar flags page link with flagged songs badge; prev: none -->
        <div class="side-item ${state.filterFlag?'selected':''}" data-goto-flags="1" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;"><span class="song-flag-pill" style="background-color:#ef4444;width:13px;height:17px;margin:0 1px 0 0;"></span></span><span style="flex:1;text-align:left;">Flags</span><span class="side-count">${isSyncLoading ? countShimmer : state.songs.filter(s=>getSongFlag(s)).length}</span></div>
        <div class="side-item" data-goto-setlists="1" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;">${iconSetlist()}</span><span style="flex:1;text-align:left;">Setlists / Mass Plans</span><span class="side-count">${isSyncLoading ? countShimmer : state.setlists.length}</span></div>
        <!-- (2026-07-13) sidebar link for folders page; prev: none -->
        <div class="side-item ${state.view==='folders'?'selected':''}" data-goto-folders="1" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;">${iconFolder()}</span><span style="flex:1;text-align:left;">Folders / Seasons</span><span class="side-count">${isSyncLoading ? countShimmer : state.categories.length}</span></div>
        <div class="side-section-label" data-goto-folders="1" style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;" title="Open Folders page"><span>FOLDERS / SEASONS</span><span style="font-size:9.5px;color:var(--accent);font-weight:700;letter-spacing:0.5px;">&#9729; Database &rsaquo;</span></div>
        ${folderItems}
        <div class="side-item side-add" id="side-add-folder"><span>+ New folder</span></div>
        <div class="side-section-label">BROWSE BY MASS PART</div>
        ${massPartItems}
        <div class="side-item side-add" id="side-add-masspart"><span>+ New Mass Part</span></div>
        <!-- (2026-07-13) show Other / Personal Songs only for master accounts; prev: all users -->
        ${canAccessPersonalLibrary() ? (
          '<div class="side-section-label" style="margin-top:10px;">OTHER / PERSONAL SONGS</div>' +
          '<div class="side-item ' + (state.libraryMode==='personal' && !state.filterFlag && state.filterCat==='All'?'selected':'') + '" id="side-goto-personal-all" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;">' +
            '<span style="display:flex;align-items:center;flex-shrink:0;color:var(--accent);">' + iconMusic() + '</span>' +
            '<span style="flex:1;text-align:left;">All Other Songs</span>' +
            '<span class="side-count">' + (state.songs||[]).filter(isPersonalSong).length + '</span>' +
          '</div>' +
          '<div class="side-item ' + (state.libraryMode==='personal' && !state.filterFlag && state.filterCat==='Favorites'?'selected':'') + '" id="side-goto-personal-fav" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;">' +
            '<span style="display:flex;align-items:center;flex-shrink:0;color:var(--chord);">' + iconStar(true) + '</span>' +
            '<span style="flex:1;text-align:left;">Favorites</span>' +
            '<span class="side-count">' + (state.songs||[]).filter(s=>isPersonalSong(s) && s.favorite).length + '</span>' +
          '</div>' +
          '<div class="side-item ' + (state.libraryMode==='personal' && !state.filterFlag && (state.filterCat==='Artists' || state.filterArtist)?'selected':'') + '" id="side-goto-personal-artists" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;">' +
            // (2026-07-13) full 18x18 artist SVG icon matching Favorites/Flags; prev: tiny note char
            '<span style="display:flex;align-items:center;flex-shrink:0;color:var(--accent);"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2c-3.33 0-10 1.67-10 5v2h20v-2c0-3.33-6.67-5-10-5z"/></svg></span>' +
            '<span style="flex:1;text-align:left;">Artists</span>' +
            '<span class="side-count">' + getAllKnownPersonalArtists().length + '</span>' +
          '</div>' +
          '<div class="side-item ' + (state.libraryMode==='personal' && state.filterFlag?'selected':'') + '" id="side-goto-personal-flags" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;">' +
            '<span style="display:flex;align-items:center;flex-shrink:0;"><span class="song-flag-pill" style="background-color:#ef4444;width:13px;height:17px;margin:0 1px 0 0;"></span></span>' +
            '<span style="flex:1;text-align:left;">Flags</span>' +
            '<span class="side-count">' + (state.songs||[]).filter(s=>isPersonalSong(s) && getSongFlag(s)).length + '</span>' +
          '</div>' +
          (state.personalCategories || []).map(pc => {
            const pCount = (state.songs||[]).filter(s=>isPersonalSong(s) && (s.categories||[]).includes(pc)).length;
            const pSel = state.libraryMode==='personal' && !state.filterFlag && state.filterCat===pc;
            const pct = getFolderTheme(pc);
            return '<div class="side-item ' + (pSel?'selected':'') + '" data-goto-personal-cat="' + escapeHtml(pc) + '" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;">' +
              '<span class="chip-dot" style="background:' + pct.swatch + ';width:8px;height:8px;flex-shrink:0;"></span>' +
              '<span style="flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(pc) + '</span>' +
              '<span class="side-count">' + pCount + '</span>' +
              '<button type="button" class="icon-btn folder-act-btn" data-del-personal-folder="' + escapeHtml(pc) + '" title="Delete personal folder" style="width:24px;height:24px;color:var(--text-dim);">' + iconTrash() + '</button>' +
            '</div>';
          }).join('') +
          '<div class="side-item side-add" id="side-add-personal-folder"><span>+ New personal folder</span></div>'
        ) : ''}
        <!-- (2026-07-13) hide sidebar import/export for allseasonschoir members; prev: rendered -->
        ${isPptOnlyUser() ? '' : `
        <div class="side-item side-add" id="side-import-gsma" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;">${iconImport()}</span><span style="flex:1;text-align:left;">Import .gsma / .gsm</span><input type="file" id="gsma-file-input" style="display:none;"/></div>
        <div class="side-item side-add" id="side-export-gsma" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;">${iconExport()}</span><span style="flex:1;text-align:left;">Export .gsma</span></div>`}
        <!-- (2026-07-13) move trash bin below export in sidebar; prev: above folders -->
        <div class="side-item ${state.modal&&state.modal.type==='trash-bin'?'selected':''}" id="side-goto-trash" style="display:flex;align-items:center;justify-content:flex-start;gap:10px;"><span style="display:flex;align-items:center;flex-shrink:0;color:var(--text-dim);">${iconTrash()}</span><span style="flex:1;text-align:left;">Trash Bin</span><span class="side-count" id="side-trash-count">${(state.trash||[]).length}</span></div>
        <div style="flex:1"></div>
        <div class="sidebar-foot">
          ${Store.mode==='firebase' ? `<div class="hint">Signed in &middot; syncing to your account</div><button class="btn btn-secondary" id="btn-signout" style="margin-top:8px;">Sign out</button>` :
            (FIREBASE_READY ? `<button class="btn btn-primary" id="btn-signin-from-sidebar" style="margin-top:4px;">Sign in with Google</button>` :
            `<div class="hint">Local/offline storage mode</div>`)}
        </div>
      </div>
    </div>`;
}
function wireSidebar(){
  const backdrop = document.getElementById('sidebar-backdrop');
  const sidebar = document.getElementById('sidebar');
  if(!backdrop || !sidebar) return;

  // (2026-07-13) persistent sidebar handling in landscape; prev: drawer close
  const closeSidebar = (callback)=>{
    if(isTabletOrDesktopHorizontal()){
      if(callback) callback();
      return;
    }
    state.sidebarOpen = false;
    backdrop.classList.remove('active');
    if(callback){
      setTimeout(callback, 280);
    }
  };

  backdrop.onclick = (e)=>{
    if(isTabletOrDesktopHorizontal()) return;
    if(e.target===backdrop){ closeSidebar(); }
  };
  const closeSidebarBtn = document.getElementById('btn-close-sidebar');
  if(closeSidebarBtn){
    closeSidebarBtn.onclick = ()=>{
      if(isTabletOrDesktopHorizontal()){
        state.sidebarCollapsed = true;
        try{ localStorage.setItem('cbp_sidebar_collapsed', 'true'); }catch(e){}
        app.classList.add('sidebar-collapsed');
        return;
      }
      closeSidebar();
    };
  }

  /* Touch swipe left gesture to close sidebar */
  let startX = 0, currentX = 0;
  sidebar.addEventListener('touchstart', (e)=>{ startX = e.touches[0].clientX; }, {passive:true});
  sidebar.addEventListener('touchmove', (e)=>{
    currentX = e.touches[0].clientX;
    const diff = currentX - startX;
    if(diff < 0) sidebar.style.transform = `translateX(${diff}px)`;
  }, {passive:true});
  sidebar.addEventListener('touchend', ()=>{
    sidebar.style.transform = '';
    if(currentX > 0 && currentX < startX - 45){
      if(isTabletOrDesktopHorizontal()){
        state.sidebarCollapsed = true;
        try{ localStorage.setItem('cbp_sidebar_collapsed', 'true'); }catch(e){}
        app.classList.add('sidebar-collapsed');
      } else {
        closeSidebar();
      }
    }
  }, {passive:true});

  // (2026-07-13) switch to mass mode when clicking mass sidebar items; prev: stayed personal
  document.querySelector('[data-goto-all]').onclick = ()=>{ closeSidebar(()=>{ state.libraryMode='mass'; try{localStorage.setItem('ui:libraryMode','mass');}catch(e){} state.filterArtist=null; state.filterSetlistId=null; state.filterFlag=null; state.filterCat='All'; state.filterMassPart=null; renderListView(); }); };
  document.querySelector('[data-goto-fav]').onclick = ()=>{ closeSidebar(()=>{ state.libraryMode='mass'; try{localStorage.setItem('ui:libraryMode','mass');}catch(e){} state.filterArtist=null; state.filterSetlistId=null; state.filterFlag=null; state.filterCat='Favorites'; state.filterMassPart=null; renderListView(); }); };
  // (2026-07-13) wire sidebar navigation to flags page; prev: none
  const sideFlagsBtn = document.querySelector('[data-goto-flags]');
  if(sideFlagsBtn){
    sideFlagsBtn.onclick = ()=>{ closeSidebar(()=>{ state.libraryMode='mass'; try{localStorage.setItem('ui:libraryMode','mass');}catch(e){} state.filterArtist=null; state.filterSetlistId=null; state.filterFlag='all'; state.filterCat=null; state.filterMassPart=null; renderListView(); }); };
  }
  document.querySelector('[data-goto-setlists]').onclick = ()=>{ closeSidebar(()=>{ state.filterFlag=null; state.view='setlists'; render(); }); };
  // (2026-07-13) wire sidebar navigation to folders page; prev: none
  document.querySelectorAll('[data-goto-folders]').forEach(btn=>{
    btn.onclick = ()=>{ closeSidebar(()=>{ state.filterFlag=null; state.view='folders'; render(); }); };
  });
  // (2026-07-13) wire sidebar trash bin button click; prev: none
  const sideTrashBtn = document.getElementById('side-goto-trash');
  if(sideTrashBtn){
    sideTrashBtn.onclick = ()=>{
      closeSidebar(()=>{
        state.modal = { type: 'trash-bin', filterType: 'all' };
        render();
      });
    };
  }
  // (2026-07-13) wire sidebar folder edit modal; prev: inline swatches
  // (2026-07-13) switch to mass mode on mass folder click; prev: kept personal libraryMode
  document.querySelectorAll('[data-goto-folder]').forEach(el=>{
    let lpTimer = null, lpFired = false;
    const cancelLp = ()=>{ if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; } };
    el.onpointerdown = (e)=>{
      if(e.target.closest('[data-rename-folder],[data-del-folder]')) return;
      lpFired = false; cancelLp();
      lpTimer = setTimeout(()=>{
        lpTimer = null; lpFired = true;
        closeSidebar(()=>{ state.modal = { type: 'edit-folder', folder: el.dataset.gotoFolder, search: '' }; render(); });
      }, 420);
    };
    el.onpointerup = cancelLp; el.onpointercancel = cancelLp; el.onpointermove = cancelLp;
    el.oncontextmenu = (e)=>{ e.preventDefault(); cancelLp(); closeSidebar(()=>{ state.modal = { type: 'edit-folder', folder: el.dataset.gotoFolder, search: '' }; render(); }); };
    el.onclick = (e)=>{
      if(lpFired){ lpFired = false; return; }
      if(e.target.closest('[data-rename-folder],[data-del-folder]')) return;
      closeSidebar(()=>{ state.libraryMode='mass'; try{localStorage.setItem('ui:libraryMode','mass');}catch(e){} state.filterArtist=null; state.filterSetlistId=null; state.filterFlag=null; state.filterCat = el.dataset.gotoFolder; state.filterMassPart=null; renderListView(); });
    };
  });
  document.querySelectorAll('[data-rename-folder]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      const folderName = btn.dataset.renameFolder;
      closeSidebar(()=>{
        state.modal = { type: 'edit-folder', folder: folderName, search: '' };
        render();
      });
    };
  });
  // (2026-07-13) double confirmation & trash for sidebar folder delete; prev: single confirm
  document.querySelectorAll('[data-del-folder]').forEach(btn=>{
    btn.onclick = (e)=>{
      e.stopPropagation();
      const cat = btn.dataset.delFolder;
      closeSidebar(()=>{
        if(typeof window.confirmAndTrashFolder === 'function'){
          window.confirmAndTrashFolder(cat, ()=> render());
        } else {
          showConfirmModal({
            title: 'Move Folder to Trash?',
            message: `Move folder "${cat}" to Trash? Songs inside won't be deleted.`,
            confirmText: 'Continue',
            danger: true,
            onConfirm: ()=>{
              setTimeout(()=>{
                showConfirmModal({
                  title: 'Confirm Move to Trash',
                  message: `Are you sure you want to move "${cat}" to the Trash Bin?`,
                  confirmText: 'Move to Trash',
                  danger: true,
                  onConfirm: async ()=>{
                    const affected = state.songs.filter(s=>(s.categories||[]).includes(cat));
                    const trashId = await moveToTrash('folder', { name: cat, songIds: affected.map(s=>s.id) });
                    state.categories = state.categories.filter(c=>c!==cat);
                    await Store.saveCategories(state.categories);
                    for(const s of affected){ s.categories = s.categories.filter(c=>c!==cat); await Store.saveSong(s); }
                    if(state.filterCat===cat) state.filterCat = 'All';
                    render();
                    showToast(`Moved folder "${cat}" to trash`, { undo: async ()=>{ if(trashId){ await restoreFromTrash(trashId); render(); } } });
                  }
                });
              }, 60);
            }
          });
        }
      });
    };
  });
  // (2026-07-13) switch to mass mode on mass part click; prev: kept personal libraryMode
  document.querySelectorAll('[data-goto-masspart]').forEach(el=>{
    el.onclick = ()=>{ closeSidebar(()=>{ state.libraryMode='mass'; try{localStorage.setItem('ui:libraryMode','mass');}catch(e){} state.filterArtist=null; state.filterSetlistId=null; state.filterFlag=null; state.filterMassPart = el.dataset.gotoMasspart; renderListView(); }); };
  });
  document.getElementById('side-add-folder').onclick = ()=>{ closeSidebar(()=>{ state.modal={type:'categories'}; renderListView(); }); };
  document.getElementById('side-add-masspart').onclick = ()=>{ closeSidebar(()=>{ state.modal={type:'massparts'}; renderListView(); }); };
  // (2026-07-13) wire Personal Songs sidebar navigation & folder management; prev: none
  const setLibraryMode = (mode)=>{
    state.libraryMode = mode === 'personal' ? 'personal' : 'mass';
    try{ localStorage.setItem('ui:libraryMode', state.libraryMode); }catch(e){}
  };
  document.querySelectorAll('[data-goto-all], [data-goto-fav], [data-goto-flags], [data-goto-cat], [data-goto-folder], [data-goto-masspart]').forEach(el => {
    el.addEventListener('click', ()=>{ setLibraryMode('mass'); }, true);
  });
  window.promptNewPersonalFolder = ()=>{
    const name = window.prompt('New personal folder name (e.g. Pop, OPM, Acoustic, Wedding):');
    if(!name || !name.trim()) return;
    const clean = name.trim();
    if(!Array.isArray(state.personalCategories)) state.personalCategories = [];
    if(!state.personalCategories.some(c => c.toLowerCase() === clean.toLowerCase())){
      state.personalCategories.push(clean);
      LocalAdapter.save('meta:personalCategories', state.personalCategories);
      Store.savePersonalCategories(state.personalCategories).catch(()=>{});
      showToast(`Created folder "${clean}"`);
    }
    setLibraryMode('personal');
    state.filterSetlistId = null;
    state.filterMassPart = null;
    state.filterFlag = null;
    state.filterCat = clean;
    renderListView();
  };
  const sidePersonalAll = document.getElementById('side-goto-personal-all');
  if(sidePersonalAll) sidePersonalAll.onclick = ()=>{
    closeSidebar(()=>{
      setLibraryMode('personal');
      state.filterSetlistId = null;
      state.filterMassPart = null;
      state.filterFlag = null;
      state.filterCat = 'All';
      renderListView();
    });
  };
  // (2026-07-13) wire Favorites item inside Other / Personal Songs sidebar; prev: none
  const sidePersonalFav = document.getElementById('side-goto-personal-fav');
  if(sidePersonalFav) sidePersonalFav.onclick = ()=>{
    closeSidebar(()=>{
      setLibraryMode('personal');
      state.filterSetlistId = null;
      state.filterMassPart = null;
      state.filterFlag = null;
      state.filterCat = 'Favorites';
      renderListView();
    });
  };
  // (2026-07-13) wire Artists item in Other / Personal Songs sidebar; prev: none
  const sidePersonalArtists = document.getElementById('side-goto-personal-artists');
  if(sidePersonalArtists) sidePersonalArtists.onclick = ()=>{
    closeSidebar(()=>{
      setLibraryMode('personal');
      state.filterSetlistId = null;
      state.filterMassPart = null;
      state.filterFlag = null;
      state.filterArtist = null;
      state.filterCat = 'Artists';
      renderListView();
    });
  };
  const sidePersonalFlags = document.getElementById('side-goto-personal-flags');
  if(sidePersonalFlags) sidePersonalFlags.onclick = ()=>{
    closeSidebar(()=>{
      setLibraryMode('personal');
      state.filterSetlistId = null;
      state.filterMassPart = null;
      state.filterFlag = 'all';
      renderListView();
    });
  };
  document.querySelectorAll('[data-goto-personal-cat]').forEach(el => {
    el.onclick = (e)=>{
      if(e.target && e.target.closest('[data-del-personal-folder]')) return;
      const pc = el.dataset.gotoPersonalCat;
      closeSidebar(()=>{
        setLibraryMode('personal');
        state.filterSetlistId = null;
        state.filterMassPart = null;
        state.filterFlag = null;
        state.filterCat = pc;
        renderListView();
      });
    };
  });
  document.querySelectorAll('[data-del-personal-folder]').forEach(btn => {
    btn.onclick = (e)=>{
      e.stopPropagation();
      const pc = btn.dataset.delPersonalFolder;
      closeSidebar(()=>{
        showConfirmModal({
          title: 'Move Personal Folder to Trash?',
          message: `Move folder "${pc}" to Trash? Songs inside won't be deleted.`,
          confirmText: 'Continue',
          danger: true,
          onConfirm: ()=>{
            setTimeout(()=>{
              showConfirmModal({
                title: 'Confirm Move to Trash',
                message: `Are you sure you want to move "${pc}" to the Trash Bin?`,
                confirmText: 'Move to Trash',
                danger: true,
                onConfirm: async ()=>{
                  const affected = state.songs.filter(s=>isPersonalSong(s) && (s.categories||[]).includes(pc));
                  const trashId = await moveToTrash('folder', { name: pc, songIds: affected.map(s=>s.id) });
                  state.personalCategories = (state.personalCategories || []).filter(c=>c!==pc);
                  LocalAdapter.save('meta:personalCategories', state.personalCategories);
                  Store.savePersonalCategories(state.personalCategories).catch(()=>{});
                  for(const s of affected){
                    s.categories = (s.categories||[]).filter(c=>c!==pc);
                    LocalAdapter.save('song:'+s.id, s);
                    Store.saveSong(s).catch(()=>{});
                  }
                  if(state.filterCat === pc) state.filterCat = 'All';
                  render();
                  showToast(`Moved folder "${pc}" to trash`, { undo: async ()=>{ if(trashId){ await restoreFromTrash(trashId); render(); } } });
                }
              });
            }, 60);
          }
        });
      });
    };
  });
  const sideAddPersonalFolder = document.getElementById('side-add-personal-folder');
  if(sideAddPersonalFolder) sideAddPersonalFolder.onclick = ()=>{
    closeSidebar(()=>{ window.promptNewPersonalFolder(); });
  };
  // (2026-07-13) shared .gsma/.gsm import runner for picker & Android Open-With; prev: inline
  const importBtn = document.getElementById('side-import-gsma');
  const fileInput = document.getElementById('gsma-file-input');
  // (2026-07-13) block sidebar import handler for allseasonschoir; prev: unguarded
  if(importBtn && fileInput && !isPptOnlyUser()){
    importBtn.onclick = ()=> { if(isPptOnlyUser()) return; fileInput.click(); };
    fileInput.onchange = async (e)=>{
      const file = e.target.files[0];
      if(!file) return;
      fileInput.value = '';
      const reader = new FileReader();
      reader.onload = async (ev)=>{
        closeSidebar(()=>{
          if(typeof window.importGsmaText === 'function'){
            window.importGsmaText(ev.target.result, file.name);
          }
        });
      };
      reader.onerror = ()=> showToast('Could not read file.');
      reader.readAsText(file);
    };
  }
  // (2026-07-13) wire sidebar export gsma button; prev: none
  const exportBtn = document.getElementById('side-export-gsma');
  if(exportBtn && !isPptOnlyUser()){
    exportBtn.onclick = ()=>{ if(isPptOnlyUser()) return;
      closeSidebar(()=>{
        state.modal = { type: 'export-gsma' };
        render();
      });
    };
  }
  // (2026-07-13) wire sidebar signout to performUserSignOut; prev: auth signOut
  const signOutBtn = document.getElementById('btn-signout');
  if(signOutBtn) signOutBtn.onclick = async ()=>{
    closeSidebar(async ()=>{
      await performUserSignOut();
    });
  };
  const signInBtn = document.getElementById('btn-signin-from-sidebar');
  if(signInBtn) signInBtn.onclick = ()=>{ closeSidebar(()=>{ state.view='auth'; render(); }); };
}

// (2026-07-13) overlay modal in editor without re-render; prev: full render()
function showConfirmModal({ title, message, confirmText, danger = true, onConfirm }){
  state.modal = {
    type: 'confirm',
    title: title || 'Delete Song',
    message: message || 'Are you sure? This cannot be undone.',
    confirmText: confirmText || 'Delete',
    danger: danger !== false,
    onConfirm
  };
  if(state.view === 'editor'){
    document.querySelectorAll('.modal-backdrop, #modal-bg').forEach(el=>el.remove());
    const mHtml = modalHtml();
    const overlay = document.getElementById('editor-overlay') || document.body;
    overlay.insertAdjacentHTML('beforeend', mHtml);
    wireModal();
    return;
  }
  render();
}

function modalHtml(){
  if(!state.modal) return '';
  // (2026-07-13) block all edit/manage modals for PPT-only view account; prev: allowed
  if(isPptOnlyUser()){
    const blocked = ['song-context','edit-folder','confirm-rename-folder','categories','sort-folders','massparts','edit-cue','new-setlist','rename-setlist','trash-bin','batch-add-folder','batch-add-setlist','export-gsma','setlist-chips-toggle'];
    if(blocked.includes(state.modal.type)){ state.modal = null; return ''; }
  }
  // (2026-07-13) modal to toggle setlist tabs in folder chips row; prev: none
  if(state.modal.type === 'setlist-chips-toggle'){
    const setlistRows = state.setlists.map(sl=>{
      const isEnabled = sl.enabledInChips !== false;
      const count = (sl.items || []).filter(it=>it.type==='song').length;
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:var(--bg-elev2);border:1px solid var(--line);border-radius:12px;margin-bottom:8px;">
          <div style="flex:1;min-width:0;display:flex;align-items:center;gap:10px;">
            <span style="color:#a855f7;display:flex;align-items:center;flex-shrink:0;">${iconSetlist()}</span>
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:14px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(sl.name)}</div>
              <div style="font-size:11.5px;color:var(--text-dim);margin-top:2px;">${sl.isTemplate ? 'Template' : escapeHtml(sl.date || 'No Date')} &middot; ${count} songs</div>
            </div>
          </div>
          <button type="button" class="btn ${isEnabled ? 'btn-primary' : 'btn-secondary'}" data-toggle-sl-chip-modal="${sl.id}" style="font-size:12px;padding:6px 14px;min-height:34px;flex-shrink:0;${isEnabled ? 'background:#a855f7;border-color:#a855f7;' : ''}">
            ${isEnabled ? '✓ Enabled' : 'Disabled'}
          </button>
        </div>`;
    }).join('');

    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card" style="max-width:440px;width:95%;max-height:85vh;display:flex;flex-direction:column;padding:0;overflow:hidden;border-radius:16px;">
          <div style="padding:16px 18px 12px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;flex-shrink:0;">
            <div>
              <h3 style="margin:0;font-size:16px;font-weight:800;display:flex;align-items:center;gap:6px;">
                <span style="color:#a855f7;">${iconSetlist()}</span> Setlists in Folder Chips
              </h3>
              <div style="font-size:11.5px;color:var(--text-dim);margin-top:2px;">Tap to toggle which setlists appear as tabs after all folders</div>
            </div>
            <button class="icon-btn modal-close" id="modal-x" style="width:32px;height:32px;">${iconClose()}</button>
          </div>
          <div style="padding:14px 16px;overflow-y:auto;flex:1;">
            ${state.setlists.length > 0 ? setlistRows : '<div class="empty-state" style="padding:20px;text-align:center;color:var(--text-dim);">No setlists created yet.</div>'}
          </div>
          <div style="padding:12px 16px;border-top:1px solid var(--line);display:flex;justify-content:flex-end;background:var(--bg-elev);">
            <button class="btn btn-primary" id="btn-done-chips-toggle" style="background:#a855f7;border-color:#a855f7;font-size:13px;padding:8px 18px;">Done</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) edit liturgical cue modal synced with Firestore; prev: none
  if(state.modal.type === 'edit-cue'){
    const { massPartKey, cueDraft } = state.modal;
    const mpOptions = [
      { key: 'entrance', label: 'Entrance (Pasiuna nga Awit)' },
      { key: 'kyrie', label: 'Kyrie (Pasiuna nga Pag-ampo & Kyrie)' },
      { key: 'gloria', label: 'Gloria (Himaya sa Dios)' },
      { key: 'responsorial psalm', label: 'Responsorial Psalm (Salmo)' },
      { key: 'gospel acclamation', label: 'Gospel Acclamation (Aleluya)' },
      { key: 'offertory', label: 'Offertory (Pag-andam sa mga Halad)' },
      { key: 'sanctus', label: 'Sanctus (Santos)' },
      { key: 'memorial acclamation', label: 'Memorial Acclamation' },
      { key: 'great amen', label: 'Great Amen (Dako nga Amen)' },
      { key: 'our father', label: 'Our Father (Amahan Namo)' },
      { key: 'lamb of god', label: 'Lamb of God (Kordero sa Dios)' },
      { key: 'communion', label: 'Communion (Pangalawat)' },
      { key: 'recessional', label: 'Recessional (Panapos nga Awit)' }
    ];
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card" style="max-width:460px;width:95%;max-height:88vh;display:flex;flex-direction:column;padding:0;overflow:hidden;border-radius:16px;">
          <div style="padding:16px 18px 12px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;flex-shrink:0;">
            <div>
              <h3 style="margin:0;font-size:16px;font-weight:800;display:flex;align-items:center;gap:6px;">
                <span style="color:var(--accent);">&#10022;</span> Edit Liturgical Cue
              </h3>
              <div style="font-size:11px;color:var(--text-dim);margin-top:2px;">Updates across all songs &amp; syncs to cloud</div>
            </div>
            <button class="icon-btn modal-close" id="modal-x" style="width:32px;height:32px;">${iconClose()}</button>
          </div>
          <div style="padding:16px 18px;overflow-y:auto;flex:1;-webkit-overflow-scrolling:touch;">
            <div style="margin-bottom:14px;">
              <label style="display:block;font-size:11px;font-weight:800;color:var(--text-dim);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:4px;">Mass Part</label>
              <!-- (2026-07-13) custom dropdown for cue editor mass part; prev: select -->
              ${renderCustomDropdown({
                id: 'cue-edit-part-select',
                value: massPartKey,
                options: mpOptions.map(o=>({ value: o.key, label: o.label }))
              })}
            </div>
            <div style="margin-bottom:16px;">
              <label style="display:block;font-size:11px;font-weight:800;color:var(--text-dim);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:4px;">Cue Card Title</label>
              <input id="cue-edit-title" type="text" value="${escapeHtml(cueDraft.title||'')}" style="width:100%;box-sizing:border-box;padding:8px 12px;background:var(--bg-elev);border:1px solid var(--line);border-radius:8px;color:var(--text);font-size:13px;">
            </div>
            <div style="font-size:11px;font-weight:800;color:var(--text-dim);letter-spacing:0.5px;text-transform:uppercase;margin-bottom:8px;">Dialogue Sequence</div>
            <div id="cue-dialogues-list">
              ${(cueDraft.cues||[]).map((c, i)=>`
                <div class="cue-item-edit-row" data-cue-row="${i}" style="background:var(--bg-elev);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:10px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                    <span style="font-size:10.5px;font-weight:800;color:var(--text-dim);letter-spacing:0.5px;">LINE ${i + 1}</span>
                    <button type="button" class="toolbtn" data-del-cue-item="${i}" style="font-size:11px;color:var(--danger);background:transparent;border:none;cursor:pointer;padding:0 4px;">Delete</button>
                  </div>
                  <div style="margin-bottom:6px;">
                    <span style="display:block;font-size:10.5px;font-weight:700;color:var(--priest);margin-bottom:2px;">Priest</span>
                    <textarea class="cue-input-priest" data-idx="${i}" rows="2" style="width:100%;box-sizing:border-box;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--text);font-size:12.5px;padding:6px;font-family:inherit;resize:vertical;">${escapeHtml(c.priest||'')}</textarea>
                  </div>
                  <div style="margin-bottom:6px;">
                    <span style="display:block;font-size:10.5px;font-weight:700;color:var(--chord);margin-bottom:2px;">Response Chords (optional)</span>
                    <input type="text" class="cue-input-chords" data-idx="${i}" value="${escapeHtml(c.chords||'')}" placeholder="e.g.         D     G      A    D" style="width:100%;box-sizing:border-box;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--chord);font-size:12.5px;padding:6px;font-family:'JetBrains Mono',monospace;">
                  </div>
                  <div>
                    <span style="display:block;font-size:10.5px;font-weight:700;color:var(--response);margin-bottom:2px;">Response</span>
                    <input type="text" class="cue-input-response" data-idx="${i}" value="${escapeHtml(c.response||'')}" placeholder="e.g. Amen" style="width:100%;box-sizing:border-box;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--text);font-size:12.5px;padding:6px;font-family:inherit;">
                  </div>
                </div>
              `).join('')}
            </div>
            <button type="button" class="btn btn-secondary" id="btn-add-cue-line" style="width:100%;min-height:36px;padding:6px 12px;font-size:12px;font-weight:700;margin-bottom:14px;border-style:dashed;">+ Add Dialogue Line</button>
            ${cueDraft.postPrayer ? `
              <div style="background:var(--bg-elev);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:14px;">
                <div style="font-size:10.5px;font-weight:800;color:var(--text-dim);letter-spacing:0.5px;margin-bottom:6px;">AFTER SONG &bull; COLLECT PRAYER</div>
                <div style="margin-bottom:6px;">
                  <span style="display:block;font-size:10.5px;font-weight:700;color:var(--priest);margin-bottom:2px;">Priest</span>
                  <textarea id="cue-input-post-priest" rows="2" style="width:100%;box-sizing:border-box;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--text);font-size:12.5px;padding:6px;font-family:inherit;resize:vertical;">${escapeHtml(cueDraft.postPrayer.priest||'')}</textarea>
                </div>
                <div style="margin-bottom:6px;">
                  <span style="display:block;font-size:10.5px;font-weight:700;color:var(--chord);margin-bottom:2px;">Response Chords (optional)</span>
                  <input type="text" id="cue-input-post-chords" value="${escapeHtml(cueDraft.postPrayer.chords||'')}" style="width:100%;box-sizing:border-box;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--chord);font-size:12.5px;padding:6px;font-family:'JetBrains Mono',monospace;">
                </div>
                <div>
                  <span style="display:block;font-size:10.5px;font-weight:700;color:var(--response);margin-bottom:2px;">Response</span>
                  <input type="text" id="cue-input-post-response" value="${escapeHtml(cueDraft.postPrayer.response||'')}" style="width:100%;box-sizing:border-box;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--text);font-size:12.5px;padding:6px;font-family:inherit;">
                </div>
              </div>
            ` : ''}
          </div>
          <div style="padding:12px 18px 16px;border-top:1px solid var(--line);background:var(--bg-elev);display:flex;gap:10px;justify-content:space-between;flex-shrink:0;">
            <button type="button" class="btn btn-secondary" id="btn-reset-cue" style="flex:0 0 auto;padding:8px 12px;font-size:12px;color:var(--text-dim);" title="Reset to original default">Reset</button>
            <div style="display:flex;gap:8px;flex:1;justify-content:flex-end;">
              <button type="button" class="btn btn-secondary" id="modal-cancel-btn" style="flex:1;max-width:110px;padding:8px 12px;font-size:13px;">Cancel</button>
              <button type="button" class="btn btn-primary" id="btn-save-cue" style="flex:1;max-width:140px;padding:8px 14px;font-size:13px;font-weight:800;">Save Changes</button>
            </div>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) modal confirmation dialog; prev: browser confirm alert
  if(state.modal.type==='confirm'){
    const { title = 'Delete Song', message = 'Are you sure?', confirmText = 'Delete', danger = true } = state.modal;
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card" style="max-width:320px;text-align:center;padding:22px 18px 16px;">
          <h3 style="margin:0 0 8px;font-size:16px;font-weight:800;">${escapeHtml(title)}</h3>
          <p style="margin:0 0 18px;font-size:13px;color:var(--text-dim);line-height:1.45;">${escapeHtml(message)}</p>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button class="btn btn-secondary" id="modal-cancel-btn" style="flex:1;padding:8px;min-height:36px;font-size:13px;">Cancel</button>
            <button class="btn ${danger?'btn-danger':''}" id="modal-confirm-btn" style="flex:1;padding:8px;min-height:36px;font-size:13px;${danger?'background:var(--danger);color:#fff;border:none;font-weight:700;':''}">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      </div>`;
  }
  if(state.modal.type==='chord'){
    const c = parseChord(state.modal.chord);
    if(!c) return `<div class="modal-backdrop center" id="modal-bg"><div class="modal card"><button class="icon-btn modal-close" id="modal-x">${iconClose()}</button><div class="chord-name">${escapeHtml(state.modal.chord)}</div><div class="hint" style="text-align:center">No diagram available for this symbol.</div></div></div>`;
    const shape = getGuitarShape(c.root, c.acc, c.quality);
    const tones = chordTones(c.root, c.acc, c.quality);
    const rootIdx = noteIndex(c.root, c.acc);
    const tab = state.modal.tab || 'piano';
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card">
          <button class="icon-btn modal-close" id="modal-x">${iconClose()}</button>
          <div class="chord-name">${escapeHtml(state.modal.chord)}</div>
          <div class="diagram-tabs">
            <button class="${tab==='guitar'?'active':''}" data-tab="guitar">Guitar</button>
            <button class="${tab==='piano'?'active':''}" data-tab="piano">Piano</button>
          </div>
          ${tab==='guitar' ? buildFretboardSVG(shape.frets, shape.offset) : buildKeyboardSVG(tones, rootIdx)}
        </div>
      </div>`;
  }
  // (2026-07-13) clean folder modal rows & lock massparts to fixed order; prev: inline swatches & mp sort
  if(state.modal.type==='sort-folders' || state.modal.type==='categories'){
    const items = state.categories.map((c, idx)=>{
      const ct = getFolderTheme(c);
      const count = state.songs.filter(s=>(s.categories||[]).includes(c)).length;
      return `
      <div class="cat-item" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 6px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow:hidden;">
          <span style="display:inline-flex;align-items:center;width:16px;height:16px;color:${ct.swatch};flex-shrink:0;">${iconFolder()}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;font-weight:600;color:var(--text);">${escapeHtml(c)}</span>
          <span class="side-count" style="flex-shrink:0;">${count}</span>
        </div>
        <div style="display:flex;align-items:center;gap:3px;flex:0 0 auto;">
          <button class="item-reorder-btn" data-folder-up="${idx}" title="Move Up" ${idx===0?'disabled':''}>&uarr;</button>
          <button class="item-reorder-btn" data-folder-down="${idx}" title="Move Down" ${idx===state.categories.length-1?'disabled':''}>&darr;</button>
          <button class="icon-btn" data-rename-cat="${escapeHtml(c)}" title="Edit folder name, color & songs" style="width:26px;height:26px;padding:3px;opacity:0.85;">${iconEdit()}</button>
          <button class="icon-btn" data-del="${escapeHtml(c)}" title="Delete folder from database" style="width:26px;height:26px;padding:3px;opacity:0.75;color:var(--danger);">${iconTrash()}</button>
        </div>
      </div>`;
    }).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <h3 style="margin:0;">Folders</h3>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-size:10px;font-weight:700;color:var(--accent);letter-spacing:0.5px;">&#9729; Database Synced</span>
              <button class="icon-btn" id="modal-x" style="width:28px;height:28px;">${iconClose()}</button>
            </div>
          </div>
          <div class="sort-actions-bar">
            <button class="sort-chip-btn" id="btn-sort-folders-az">Sort A &rarr; Z</button>
            <button class="sort-chip-btn" id="btn-sort-folders-za">Sort Z &rarr; A</button>
            <button class="sort-chip-btn" id="btn-sort-folders-count">By Song Count</button>
            <!-- (2026-07-13) bulk auto-sort songs into matching folders by title; prev: none -->
            <button class="sort-chip-btn" id="btn-auto-sort-titles" style="color:var(--accent);border-color:var(--accent);font-weight:700;">&#10022; Auto-Sort Songs</button>
          </div>
          <!-- (2026-07-13) taller folder list in categories modal; prev: max-height 280px -->
          <div class="cat-list" style="max-height:56vh;overflow-y:auto;margin-bottom:12px;">
            ${items}
          </div>
          <div class="add-cat-row">
            <input id="new-cat-input" placeholder="New folder name, e.g. Lent Songs"/>
            <button class="btn btn-primary" style="flex:0 0 auto;padding:10px 16px" id="add-cat-btn">Add</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) add edit-folder modal for name, color & songs; prev: none
  if(state.modal.type==='edit-folder'){
    const folder = state.modal.folder;
    const searchQ = (state.modal.search || '').trim().toLowerCase();
    const curColor = (state.folderColors && state.folderColors[folder]) || 'gold';
    const ct = getFolderTheme(folder);
    const swatches = Object.values(FOLDER_THEMES).map(t=>`
      <button class="theme-swatch-btn ${curColor===t.key?'selected':''}" data-edit-folder-color="${t.key}" title="${t.label}" style="background:${t.swatch};"></button>
    `).join('');
    const matchingSongs = state.songs.filter(s=>{
      if(!searchQ) return true;
      return (s.title||'').toLowerCase().includes(searchQ) || (s.artist||'').toLowerCase().includes(searchQ);
    });
    const inCount = state.songs.filter(s=>(s.categories||[]).includes(folder)).length;
    const songItems = matchingSongs.map(s=>{
      const inFolder = (s.categories||[]).includes(folder);
      return `
        <div class="cat-item" data-toggle-folder-song="${escapeHtml(s.id)}" style="display:flex;align-items:center;gap:10px;padding:8px 6px;cursor:pointer;">
          <button type="button" class="song-check-btn ${inFolder?'checked':''}" style="pointer-events:none;">${inFolder?iconCheck():''}</button>
          <div style="flex:1;min-width:0;">
            <div style="font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.title)}</div>
            <div style="font-size:11px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.artist||'Unknown')}</div>
          </div>
        </div>`;
    }).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <h3 style="margin:0;display:flex;align-items:center;gap:8px;color:${ct.swatch};">
              <span style="display:inline-flex;width:18px;height:18px;">${iconFolder()}</span>
              <span>Edit Folder</span>
            </h3>
            <button class="icon-btn" id="modal-x">${iconClose()}</button>
          </div>
          <div class="field" style="margin-bottom:12px;">
            <label>Folder Name</label>
            <div style="display:flex;gap:8px;">
              <input id="edit-folder-name-input" value="${escapeHtml(state.modal.draftName !== undefined ? state.modal.draftName : folder)}" style="padding:8px 12px;font-size:13.5px;"/>
              <button class="btn btn-primary" id="btn-save-folder-name" style="flex:0 0 auto;padding:8px 14px;min-height:38px;font-size:13px;">Rename</button>
            </div>
          </div>
          <!-- (2026-07-13) add Share Lineup beside Duplicate Folder on chip long-press; prev: duplicate only -->
          <div style="display:flex;gap:8px;margin-bottom:12px;">
            <button type="button" class="btn btn-secondary" id="btn-duplicate-folder" style="flex:1;min-height:38px;font-size:12.5px;font-weight:700;">Duplicate Folder</button>
            <button type="button" class="btn btn-primary" id="btn-share-folder-lineup" style="flex:1;min-height:38px;font-size:12.5px;font-weight:700;">Share Lineup</button>
          </div>
          <div class="field" style="margin-bottom:12px;">
            <label>Folder & Chip Color Theme (${escapeHtml(ct.label)})</label>
            <div style="display:flex;align-items:center;gap:8px;padding:4px 0;">
              ${swatches}
            </div>
          </div>
          <div class="field" style="margin-bottom:0;">
            <label style="display:flex;align-items:center;justify-content:space-between;">
              <span>Songs in Folder (${inCount})</span>
              <span style="font-size:10px;color:var(--text-dim);text-transform:none;">Tap to add / remove</span>
            </label>
            <input id="edit-folder-song-search" placeholder="Search songs to add or remove..." value="${escapeHtml(state.modal.search||'')}" style="padding:7px 11px;font-size:12.5px;margin-bottom:8px;"/>
            <div class="cat-list" id="edit-folder-song-list" style="max-height:220px;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:4px;">
              ${songItems || '<div class="empty-state" style="padding:20px;">No matching songs</div>'}
            </div>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) add confirmation modal before renaming folder; prev: direct rename
  if(state.modal.type==='confirm-rename-folder'){
    const oldName = state.modal.folder;
    const newName = state.modal.newName;
    const ct = getFolderTheme(oldName);
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card" style="max-width:340px;">
          <h3 style="margin:0 0 10px;display:flex;align-items:center;gap:8px;color:${ct.swatch};">
            <span style="display:inline-flex;width:18px;height:18px;">${iconFolder()}</span>
            <span>Confirm Rename</span>
          </h3>
          <div style="font-size:13.5px;color:var(--text-dim);line-height:1.5;margin-bottom:18px;">
            ${newName !== oldName
              ? `Rename folder <b style="color:var(--text);">"${escapeHtml(oldName)}"</b> to <b style="color:${ct.swatch};">"${escapeHtml(newName)}"</b>?`
              : `Save changes to folder <b style="color:${ct.swatch};">"${escapeHtml(oldName)}"</b>?`}
          </div>
          <div style="display:flex;gap:10px;">
            <button class="btn btn-secondary" id="btn-cancel-rename-folder" style="min-height:42px;padding:10px;">Cancel</button>
            <button class="btn btn-primary" id="btn-confirm-rename-folder" style="min-height:42px;padding:10px;">Confirm</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) lock Mass Parts modal to fixed Mass order without sort/reorder; prev: sortable
  if(state.modal.type==='massparts'){
    const orderedParts = [...state.massParts].sort((a,b)=>{
      const ia = DEFAULT_MASS_PARTS.indexOf(a);
      const ib = DEFAULT_MASS_PARTS.indexOf(b);
      if(ia >= 0 && ib >= 0) return ia - ib;
      if(ia >= 0) return -1;
      if(ib >= 0) return 1;
      return 0;
    });
    const items = orderedParts.map((c, idx)=>{
      const count = state.songs.filter(s=>(s.massParts||[]).includes(c)).length;
      return `
      <div class="cat-item" style="display:flex;align-items:center;justify-content:space-between;padding:9px 6px;">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;overflow:hidden;">
          <span style="display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;border-radius:6px;background:var(--chord-dim);color:var(--chord);font-size:10.5px;font-weight:800;flex-shrink:0;">${idx+1}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;font-weight:600;">${escapeHtml(c)}</span>
          <span class="side-count" style="flex-shrink:0;">${count}</span>
        </div>
        <div style="display:flex;align-items:center;gap:3px;flex:0 0 auto;">
          <button class="icon-btn" data-rename-mp="${escapeHtml(c)}" title="Rename Mass Part in database" style="width:26px;height:26px;padding:3px;opacity:0.8;">${iconEdit()}</button>
          <button class="icon-btn" data-del-mp="${escapeHtml(c)}" title="Delete Mass Part from database" style="width:26px;height:26px;padding:3px;opacity:0.75;color:var(--danger);">${iconTrash()}</button>
        </div>
      </div>`;
    }).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <h3 style="margin:0;">Mass Parts</h3>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-size:10px;font-weight:700;color:var(--chord);letter-spacing:0.5px;">&#10022; Fixed Mass Order</span>
              <button class="icon-btn" id="modal-x" style="width:28px;height:28px;">${iconClose()}</button>
            </div>
          </div>
          <div style="font-size:11.5px;color:var(--text-dim);margin-bottom:10px;">Follows the standard liturgical sequence of the Mass.</div>
          <div class="cat-list" style="max-height:260px;overflow-y:auto;margin-bottom:12px;">
            ${items}
          </div>
          <div class="add-cat-row">
            <input id="new-mp-input" placeholder="New Mass Part, e.g. Communion"/>
            <button class="btn btn-primary" style="flex:0 0 auto;padding:10px 16px" id="add-mp-btn">Add</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) song-context modal with flags, close X & clean title; prev: stuck modal
  if(state.modal.type==='song-context'){
    const song = state.songs.find(s=>s.id===state.modal.id);
    if(!song) return '';
    // (2026-07-13) preserve folder selections on context open; prev: auto-assigned
    const isExcluded = isSongExcluded(song);
    const scopeLabel = state.filterMassPart || state.filterCat || 'All';
    const curFlag = getSongFlag(song);
    // (2026-07-13) toggle setlist or folder in song-context modal; prev: folder only
    const activeSetlist = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
    const isSetlistContext = !!activeSetlist;
    const setlistToggles = state.setlists.map(sl=>{
      const st = FOLDER_THEMES[sl.color || 'purple'] || FOLDER_THEMES.purple;
      const isSel = Array.isArray(sl.items) && sl.items.some(it => it.type === 'song' && it.songId === song.id);
      const styleAttr = isSel ? `background:${st.dim};border-color:${st.accent};color:${st.accent};` : `border-color:${st.dim};`;
      return `<div class="cat-toggle ${isSel?'selected':''}" data-ctx-setlist="${sl.id}" style="${styleAttr}"><span class="chip-dot" style="background:${st.swatch};margin-right:6px;"></span><span style="display:inline-flex;align-items:center;margin-right:4px;width:12px;height:12px;color:${st.accent};">${iconSetlist()}</span>${escapeHtml(sl.name)}</div>`;
    }).join('');
    // (2026-07-13) include mass parts selection in song-context modal; prev: none
    const allMassParts = (state.massParts && state.massParts.length > 0) ? state.massParts : DEFAULT_MASS_PARTS;
    const mpToggles = allMassParts.map(mp => {
      const isSel = (song.massParts || []).includes(mp);
      return `<div class="cat-toggle mp-toggle ${isSel ? 'selected' : ''}" data-ctx-mp="${escapeHtml(mp)}" style="${isSel ? 'background:var(--chord-dim);border-color:var(--chord);color:var(--chord);' : ''}">${escapeHtml(mp)}</div>`;
    }).join('');
    const folderToggles = state.categories.map(c=>{
      const ct = getFolderTheme(c);
      const isSel = (song.categories||[]).includes(c);
      const st = isSel ? `background:${ct.dim};border-color:${ct.accent};color:${ct.accent};` : `border-color:${ct.dim};`;
      return `<div class="cat-toggle ${isSel?'selected':''}" data-ctx-folder="${escapeHtml(c)}" style="${st}"><span class="chip-dot" style="background:${ct.swatch};margin-right:6px;"></span>${escapeHtml(c)}</div>`;
    }).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal song-context-modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <h3 style="margin:0;display:flex;align-items:center;gap:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:8px;">
              <span id="ctx-flag-pill-wrap">${curFlag ? `<span class="song-flag-pill" style="background-color:${curFlag.color};"></span>` : ''}</span>
              <span>${escapeHtml(cleanSongTitleForDisplay(song.title))}</span>
            </h3>
            <button class="icon-btn" id="modal-x" style="width:28px;height:28px;flex-shrink:0;">${iconClose()}</button>
          </div>
          <!-- (2026-07-13) icon action grid prioritizing Remove from Folder + compact Delete; prev: big Delete -->
          ${(()=>{
            const inActiveFolder = !isSetlistContext && state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites' && state.filterCat !== 'Uncategorized' && (song.categories || []).includes(state.filterCat);
            const icEdit = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
            const icDup = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
            const icRmFolder = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="9" y1="14" x2="15" y2="14"/></svg>';
            const icSkip = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>';
            const icTrash = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
            // (2026-07-13) uniform 50/50 2-column grid with aligned 40px buttons; prev: uneven flex ratios
            const hasRemoveBtn = inActiveFolder || isSetlistContext;
            return `
              <div class="ctx-action-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;width:100%;box-sizing:border-box;">
                ${inActiveFolder ? `
                  <button class="btn btn-secondary" id="ctx-remove-folder" title="Remove from ${escapeHtml(state.filterCat)}" style="flex:none;width:100%;min-width:0;height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;border-color:rgba(251,191,36,0.45);color:#fbbf24;background:rgba(251,191,36,0.08);">${icRmFolder}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Remove</span></button>
                ` : (isSetlistContext ? `
                  <button class="btn btn-secondary" id="ctx-remove-setlist" title="Remove from setlist" style="flex:none;width:100%;min-width:0;height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;border-color:rgba(251,191,36,0.45);color:#fbbf24;background:rgba(251,191,36,0.08);">${icRmFolder}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Remove</span></button>
                ` : '')}
                <button class="btn btn-secondary" id="ctx-edit" style="${hasRemoveBtn ? '' : 'grid-column:1 / -1;'}flex:none;width:100%;min-width:0;height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:13px;">${icEdit}<span>Edit</span></button>
                <button class="btn ${isExcluded?'btn-primary':'btn-secondary'}" id="ctx-toggle-exclude" title="${isExcluded ? 'Include' : 'Skip on Swipe'} in ${escapeHtml(scopeLabel)}" style="flex:none;width:100%;min-width:0;height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;">
                  ${icSkip}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isExcluded ? 'Include' : 'Skip on Swipe'}</span>
                </button>
                <div style="display:flex;gap:8px;width:100%;min-width:0;">
                  <button class="btn btn-secondary" id="ctx-duplicate" title="Duplicate song" style="flex:1;min-width:0;height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;">${icDup}<span>Copy</span></button>
                  ${isUndeletableDialogue(song) ? '' : `
                    <button class="btn btn-danger" id="ctx-delete" title="Move song to Trash" aria-label="Delete song" style="flex:0 0 40px;width:40px;height:40px;padding:0;display:inline-flex;align-items:center;justify-content:center;opacity:0.88;">${icTrash}</button>
                  `}
                </div>
              </div>`;
          })()}
          <div class="field" style="margin-bottom:14px;">
            <label style="display:flex;align-items:center;justify-content:space-between;">
              <span>Song Flag</span>
              ${curFlag ? `<button type="button" class="btn-text-link" id="ctx-clear-flag" style="font-size:11px;color:var(--text-dim);background:none;border:none;cursor:pointer;padding:0;">Clear Flag</button>` : ''}
            </label>
            <div style="display:flex;align-items:center;gap:8px;padding:4px 0;overflow-x:auto;">
              ${SONG_FLAGS.map(f=>{
                const isSel = curFlag && curFlag.key === f.key;
                return `<button type="button" class="flag-swatch-btn ${isSel?'selected':''}" data-ctx-flag="${f.key}" title="${f.name}" style="background-color:${f.color};color:${f.color};"></button>`;
              }).join('')}
            </div>
          </div>
          <div class="field" style="margin-bottom:14px;">
            <label>Mass Part</label>
            <div class="cat-toggle-wrap" style="display:flex;flex-wrap:wrap;gap:6px;">${mpToggles}</div>
            <div class="hint">Assign liturgical mass part(s) to this song.</div>
          </div>
          ${isSetlistContext ? `
            <div class="field" style="margin-bottom:14px;">
              <label>Add to setlist(s)</label>
              <div class="cat-toggle-wrap">${setlistToggles || '<div style="color:var(--text-dim);font-size:12px;">No setlists created yet.</div>'}</div>
              <div class="hint">Tap any setlist to file or remove this song.</div>
            </div>
          ` : `
            <div class="field" style="margin-bottom:14px;">
              <label>Add to folder(s)</label>
              <div class="cat-toggle-wrap">${folderToggles}</div>
              <div class="hint">Tap any folder to file this same song there too — it's still one song, edited in one place.</div>
            </div>
          `}
          <!-- (2026-07-13) solid colored primary Done button; prev: btn-secondary -->
          <button class="btn btn-primary" id="ctx-done" style="width:100%;min-height:42px;font-weight:800;">Done</button>
        </div>
      </div>`;
  }
  // (2026-07-13) batch-add-folder modal with + Add New Folder option; prev: existing only
  if(state.modal.type==='batch-add-folder'){
    const count = (state.modal.songIds || []).length;
    // (2026-07-13) compact 11.5px batch folder chips; prev: 13px bulky
    const folderChips = state.categories.map(c=>{
      const ct = getFolderTheme(c);
      return `<button class="cat-toggle" data-batch-folder="${escapeHtml(c)}" style="border-color:${ct.dim};background:transparent;cursor:pointer;display:inline-flex;align-items:center;padding:4px 10px;border-radius:14px;font-size:11.5px;font-weight:600;"><span class="chip-dot" style="background:${ct.swatch};margin-right:6px;"></span>${escapeHtml(c)}</button>`;
    }).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <h3 style="margin:0;">Add to Folder</h3>
            <button class="icon-btn" id="modal-x" style="width:28px;height:28px;">${iconClose()}</button>
          </div>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;">Select destination folder for <strong>${count}</strong> selected song(s):</div>
          <div class="cat-toggle-wrap" style="display:flex;flex-wrap:wrap;gap:8px;max-height:260px;overflow-y:auto;margin-bottom:14px;">
            ${folderChips || '<div style="color:var(--text-dim);font-size:12px;">No folders created yet.</div>'}
          </div>
          <div style="border-top:1px solid var(--line);padding-top:12px;">
            <div id="batch-new-folder-box" style="display:none;margin-bottom:10px;">
              <div style="display:flex;gap:8px;">
                <input id="batch-new-folder-input" placeholder="New folder name..." style="padding:8px 12px;font-size:13px;flex:1;"/>
                <button class="btn btn-primary" id="btn-batch-create-folder" style="flex:0 0 auto;padding:8px 14px;font-size:13px;">Create & File</button>
              </div>
            </div>
            <button class="btn btn-secondary" id="btn-toggle-batch-new-folder" style="width:100%;font-size:13px;padding:9px;">+ Add New Folder</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) batch-add-setlist modal for selected songs; prev: none
  if(state.modal.type==='batch-add-setlist'){
    const count = (state.modal.songIds || []).length;
    // (2026-07-13) compact 11.5px batch setlist chips; prev: 13px bulky
    const slChips = state.setlists.map(sl=>{
      const st = FOLDER_THEMES[sl.color || 'purple'] || FOLDER_THEMES.purple;
      return `<button class="cat-toggle" data-batch-setlist="${sl.id}" style="border-color:${st.dim};background:transparent;cursor:pointer;display:inline-flex;align-items:center;padding:4px 10px;border-radius:14px;font-size:11.5px;font-weight:600;"><span class="chip-dot" style="background:${st.swatch};margin-right:6px;"></span><span style="display:inline-flex;align-items:center;margin-right:4px;width:11px;height:11px;color:${st.accent};">${iconSetlist()}</span>${escapeHtml(sl.name)}</button>`;
    }).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <h3 style="margin:0;">Add to Setlist</h3>
            <button class="icon-btn" id="modal-x" style="width:28px;height:28px;">${iconClose()}</button>
          </div>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;">Select destination setlist for <strong>${count}</strong> selected song(s):</div>
          <div class="cat-toggle-wrap" style="display:flex;flex-wrap:wrap;gap:8px;max-height:260px;overflow-y:auto;margin-bottom:14px;">
            ${slChips || '<div style="color:var(--text-dim);font-size:12px;">No setlists created yet.</div>'}
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) string match setlist id in export modal; prev: s.id===filterId
  if(state.modal.type==='export-gsma'){
    const activeSl = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
    const isSetlistScope = !!activeSl;
    const currentScope = activeSl ? activeSl.name : (state.filterCat || 'All');
    const targetSongs = isSetlistScope
      ? (activeSl.items || []).filter(it=>it.type==='song'&&it.songId).map(it=>state.songs.find(s=>s.id===it.songId)).filter(Boolean)
      : (currentScope === 'All' ? state.songs : state.songs.filter(s=>(s.categories||[]).includes(currentScope)));
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card" style="max-width:320px;">
          <button class="icon-btn modal-close" id="modal-x">${iconClose()}</button>
          <h3 style="text-align:center;">Export .gsma</h3>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;text-align:center;">
            Export songs with mass parts, folders, and setlists in .gsma format.
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${(currentScope !== 'All' || isSetlistScope) ? `
              <button class="btn btn-primary" id="btn-export-current-scope" style="width:100%;padding:10px;">
                Export ${isSetlistScope ? 'Setlist' : 'Folder'} "${escapeHtml(currentScope)}" (${targetSongs.length})
              </button>
            ` : ''}
            <button class="btn ${(currentScope==='All' && !isSetlistScope)?'btn-primary':'btn-secondary'}" id="btn-export-all-songs" style="width:100%;padding:10px;">
              Export All Songs (${state.songs.length})
            </button>
          </div>
          <div style="margin-top:14px;">
            <button class="btn btn-primary" id="adj-done" style="width:100%;min-height:42px;font-weight:800;">Done</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) edit details on top of adjustment modal & min speed 1; prev: bottom
  if(state.modal.type==='adjust'){
    const song = state.songs.find(s=>s.id===state.modal.id);
    if(!song) return '';
    const offset = song.transposeOffset||0;
    const beatsPerBar = parseInt((song.timeSig||'4/4').split('/')[0]) || 4;
    let beatDots = '';
    for(let i=0;i<beatsPerBar;i++) beatDots += `<span class="beat-dot" data-beat="${i}"></span>`;
    return `
      <!-- (2026-07-13) modern adjustments modal with edit & delete song; prev: edit only -->
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card adjustments-modal" style="max-width:320px;">
          <button class="icon-btn modal-close" id="modal-x">${iconClose()}</button>
          <div style="display:flex;align-items:center;margin-bottom:12px;padding-right:26px;">
            <h3 style="margin:0;font-size:18px;font-weight:800;letter-spacing:-0.2px;">Adjustments</h3>
          </div>
          <!-- (2026-07-13) hide admin/chords/transpose in adjustments for allseasonschoir; prev: shown -->
          ${isPptOnlyUser() ? '' : `
          <div style="display:flex;gap:10px;margin-bottom:14px;">
            <button class="btn btn-secondary" id="adj-edit" style="flex:1;min-height:40px;font-size:13px;font-weight:700;">Edit Details</button>
            ${isUndeletableDialogue(song) ? '' : `
              <button class="btn btn-danger" id="adj-delete" style="flex:1;min-height:40px;font-size:13px;font-weight:700;">Delete Song</button>
            `}
          </div>`}
          <div class="field" style="margin-bottom:12px;">
            <label style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:var(--text-dim);text-transform:uppercase;margin-bottom:6px;display:block;">Display Mode</label>
            <div class="display-mode-segmented" id="adj-display-mode-group">
              ${isPptOnlyUser() ? '' : `<button type="button" class="display-mode-btn ${state.viewerDisplayMode==='chords'?'is-active':''}" id="adj-mode-chords" data-mode="chords">Chords</button>`}
              <button type="button" class="display-mode-btn ${state.viewerDisplayMode==='lyrics'?'is-active':''}" id="adj-mode-lyrics" data-mode="lyrics">Lyrics</button>
              <button type="button" class="display-mode-btn ${state.viewerDisplayMode==='ppt'?'is-active':''}" id="adj-mode-ppt" data-mode="ppt">PPT</button>
            </div>
          </div>
          ${isPptOnlyUser() ? '' : `
          <div class="field" style="margin-bottom:12px;">
            <label style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:var(--text-dim);text-transform:uppercase;margin-bottom:6px;display:block;">Metronome (${song.tempo||90} BPM)</label>
            <div style="display:flex;align-items:center;gap:10px;">
              <button class="toolbtn ${state.metronomeOn?'on':''}" id="btn-metro" title="Metronome" style="width:42px;height:42px;flex-shrink:0;">${iconMetro()}</button>
              <span class="metronome-badge" style="flex:1;justify-content:center;height:42px;background:var(--bg-elev2);border:1px solid var(--line);border-radius:12px;">${beatDots}</span>
            </div>
          </div>
          <div class="field" style="margin-bottom:12px;">
            <label style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:var(--text-dim);text-transform:uppercase;margin-bottom:6px;display:block;">Transpose</label>
            <div class="transpose-readout" style="padding:10px 16px;background:var(--bg-elev2);border:1px solid var(--line);border-radius:12px;display:flex;align-items:center;justify-content:center;gap:10px;">
              <span class="transpose-delta" style="font-size:16px;font-weight:700;color:var(--text-dim);">${offset===0 ? '\u00b10' : (offset>0?'+':'') + offset}</span>
              <span class="transpose-key" style="font-size:24px;font-weight:800;color:var(--chord);">${escapeHtml(transposeKeyLabel(getEffectiveSongKey(song), offset)||'—')}</span>
            </div>
            <div style="display:flex;gap:8px;margin-top:8px;">
              <button class="toolbtn" style="flex:1;min-height:38px;font-size:16px;font-weight:700;" id="adj-down">&minus;</button>
              <button class="toolbtn" style="flex:1;min-height:38px;font-size:13px;font-weight:700;" id="adj-reset">Reset</button>
              <button class="toolbtn" style="flex:1;min-height:38px;font-size:16px;font-weight:700;" id="adj-up">+</button>
            </div>
          </div>`}
          <div class="field" style="margin-bottom:12px;">
            <label style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:var(--text-dim);text-transform:uppercase;margin-bottom:6px;display:block;">Text size (${getActiveViewerFontSize(song)}px)</label>
            <div style="display:flex;gap:8px;">
              <button class="toolbtn" style="flex:1;min-height:38px;font-size:14px;font-weight:700;" id="adj-zoom-down">A&minus;</button>
              <button class="toolbtn" style="flex:1;min-height:38px;font-size:14px;font-weight:700;" id="adj-zoom-up">A+</button>
            </div>
          </div>
          <div class="field" style="margin-bottom:16px;">
            <label style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:var(--text-dim);text-transform:uppercase;margin-bottom:6px;display:block;">Autoscroll Speed (<span id="adj-speed-val">${getSongScrollSpeed(song)}</span>)</label>
            <div style="display:flex;align-items:center;gap:10px;">
              <input type="range" id="adj-speed-slider" min="1" max="100" value="${getSongScrollSpeed(song)}" style="flex:1;accent-color:var(--accent);">
            </div>
          </div>
          <div style="margin-top:8px;">
            <button class="btn btn-primary" id="adj-done" style="width:100%;min-height:42px;font-weight:800;font-size:14px;border-radius:12px;">Done</button>
          </div>
        </div>
      </div>`;
  }
  if(state.modal.type==='new-setlist'){
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <h3>New Setlist</h3>
          <div class="field"><label>Name</label><input id="new-sl-name" placeholder="e.g. Sunday Mass Order, or Aug 3 Mass"/></div>
          <div class="field">
            <label>Type</label>
            <div class="cat-toggle-wrap">
              <div class="cat-toggle selected" id="new-sl-type-template" data-sl-type="template">Reusable template</div>
              <div class="cat-toggle" id="new-sl-type-dated" data-sl-type="dated">Dated Mass</div>
            </div>
          </div>
          <div class="field" id="new-sl-date-wrap" style="display:none;">
            <label>Date</label>
            <input id="new-sl-date" type="date"/>
          </div>
          <div class="save-bar" style="padding:0;margin-top:6px;">
            <button class="btn btn-secondary" id="new-sl-cancel">Cancel</button>
            <button class="btn btn-primary" id="new-sl-create">Create</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) add setlist color palette & duplicate in setlist modal; prev: rename only
  if(state.modal.type==='rename-setlist'){
    const sl = state.setlists.find(s=>s.id===state.modal.id);
    if(!sl) return '';
    const curColor = sl.color || 'purple';
    const st = FOLDER_THEMES[curColor] || FOLDER_THEMES.purple;
    const swatches = Object.values(FOLDER_THEMES).map(t=>`
      <button type="button" class="theme-swatch-btn ${curColor===t.key?'selected':''}" data-edit-sl-color="${t.key}" title="${t.label}" style="background:${t.swatch};"></button>
    `).join('');
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <h3 style="margin:0;color:${st.swatch};">Edit Setlist</h3>
            <button class="icon-btn" id="modal-x">${iconClose()}</button>
          </div>
          <div class="field"><label>Name</label><input id="rename-sl-input" value="${escapeHtml(sl.name)}"/></div>
          <div class="field" style="margin-bottom:12px;">
            <label>Setlist Color Theme (${escapeHtml(st.label)})</label>
            <div style="display:flex;align-items:center;gap:8px;padding:4px 0;flex-wrap:wrap;">${swatches}</div>
          </div>
          <div style="margin-bottom:12px;">
            <button type="button" class="btn btn-secondary" id="btn-duplicate-setlist" style="width:100%;min-height:38px;font-size:13px;font-weight:700;">Duplicate Setlist</button>
          </div>
          <div class="save-bar" style="padding:0;margin-top:6px;">
            <button class="btn btn-secondary" id="rename-sl-cancel">Cancel</button>
            <button class="btn btn-primary" id="rename-sl-save">Save</button>
          </div>
        </div>
      </div>`;
  }
  if(state.modal.type==='add-section'){
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <h3>Add Section</h3>
          <div class="quick-insert-row">
            ${['Entrance','Kyrie','Gloria','Responsorial Psalm','Gospel Acclamation','Offertory','Sanctus','Communion','Recessional'].map(s=>`<button type="button" class="quick-chip section-chip" data-quick-section="${s}">${s}</button>`).join('')}
          </div>
          <div class="field"><label>Or type a custom label</label><input id="new-section-input" placeholder="e.g. Opening Prayer"/></div>
          <div class="save-bar" style="padding:0;margin-top:6px;">
            <button class="btn btn-secondary" id="add-section-cancel">Cancel</button>
            <button class="btn btn-primary" id="add-section-save">Add</button>
          </div>
        </div>
      </div>`;
  }
  if(state.modal.type==='rename-section'){
    const sl = state.setlists.find(s=>s.id===state.modal.setlistId);
    if(!sl) return '';
    const item = sl.items[state.modal.itemIdx];
    if(!item) return '';
    return `
      <div class="modal-backdrop" id="modal-bg">
        <div class="modal">
          <h3>Rename Section</h3>
          <div class="field"><label>Label</label><input id="rename-section-input" value="${escapeHtml(item.label)}"/></div>
          <div class="save-bar" style="padding:0;margin-top:6px;">
            <button class="btn btn-secondary" id="rename-section-cancel">Cancel</button>
            <button class="btn btn-primary" id="rename-section-save">Save</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) folder chips, check/uncheck & mass part sort; prev: plain list
  if(state.modal.type==='add-song-to-setlist'){
    const sl = state.setlists.find(s=>s.id===state.modal.setlistId);
    if(!sl) return '';
    const inSetlistIds = new Set(sl.items.filter(it=>it.type==='song'&&it.songId).map(it=>it.songId));
    const activeFolder = state.modal.folder || 'All';
    const q = (state.modal.search||'').toLowerCase().trim();

    const allCats = ['All', ...(state.categories || [])];
    const chipsHtml = allCats.map(cat => {
      const ct = getFolderTheme(cat);
      const isActive = activeFolder === cat;
      const styleAttr = isActive
        ? `style="background:${ct.dim};border-color:${ct.accent};color:${ct.accent};"`
        : `style="border-color:${ct.dim};"`;
      return `<div class="chip picker-cat-chip ${isActive?'active':''}" data-picker-cat="${escapeHtml(cat)}" ${styleAttr}>
        ${cat !== 'All' ? `<span class="chip-dot" style="background:${ct.swatch};"></span>` : ''}
        ${escapeHtml(cat)}
      </div>`;
    }).join('');

    // (2026-07-13) allow misal romano responses in song picker; prev: lit- excluded
    const filteredSongs = state.songs.filter(s => {
      const isLit = s.id && String(s.id).startsWith('lit-');
      if(activeFolder !== 'All' && !isLit && !(s.categories || []).includes(activeFolder)) return false;
      if(q){
        const matchTitle = (s.title || '').toLowerCase().includes(q);
        const matchArtist = (s.artist || '').toLowerCase().includes(q);
        const matchKey = (s.key || '').toLowerCase().includes(q);
        if(!matchTitle && !matchArtist && !matchKey) return false;
      }
      return true;
    });

    const massPartOrder = ['Entrance','Kyrie','Gloria','Responsorial Psalm','Gospel Acclamation',
      'Offertory','Sanctus','Memorial Acclamation','Great Amen','Our Father','Lamb of God','Communion','Recessional','Other'];

    const groups = [];
    const placedSongIds = new Set();

    massPartOrder.forEach(mp => {
      const isOther = mp === 'Other';
      const songsInPart = filteredSongs.filter(s => {
        if(placedSongIds.has(s.id)) return false;
        const parts = s.massParts || [];
        if(isOther){
          return parts.length === 0 || parts.includes('Other');
        }
        return parts.includes(mp);
      });
      if(songsInPart.length > 0){
        songsInPart.forEach(s => placedSongIds.add(s.id));
        groups.push({ mp, songs: sortSongsArray(songsInPart, mp) });
      }
    });

    const remaining = filteredSongs.filter(s => !placedSongIds.has(s.id));
    if(remaining.length > 0){
      groups.push({ mp: 'Other', songs: sortSongsArray(remaining, 'Other') });
    }

    let groupsHtml = '';
    if(groups.length === 0){
      groupsHtml = `<div class="hint" style="padding:28px 0;text-align:center;">No songs match.</div>`;
    } else {
      groupsHtml = groups.map(g => {
        const rows = g.songs.map(s => {
          const isChecked = inSetlistIds.has(s.id);
          const vf = getSongFlag(s);
          const sub = [s.artist, s.key ? `Key ${s.key}` : ''].filter(Boolean).join(' · ');
          return `
            <div class="picker-song-row ${isChecked ? 'is-checked' : ''}" data-pick-song="${s.id}">
              <button type="button" class="song-check-btn ${isChecked ? 'checked' : ''}" style="pointer-events:none;">
                ${isChecked ? iconCheck() : ''}
              </button>
              ${vf ? `<span class="song-flag-pill" style="background-color:${vf.color};"></span>` : ''}
              <div class="picker-song-info">
                <div class="picker-song-title">${escapeHtml(cleanSongTitleForDisplay(s.title))}</div>
                ${sub ? `<div class="picker-song-sub">${escapeHtml(sub)}</div>` : ''}
              </div>
              <span class="side-count">${escapeHtml(getEffectiveSongKey(s)||'—')}</span>
            </div>`;
        }).join('');

        return `
          <div class="picker-mp-section">
            <div class="picker-mp-header">
              <span class="picker-mp-icon">${iconForMassPart(g.mp)}</span>
              <span class="picker-mp-name">${escapeHtml(g.mp)}</span>
              <span class="picker-mp-badge">${g.songs.length}</span>
            </div>
            <div class="picker-mp-list">${rows}</div>
          </div>`;
      }).join('');
    }

    return `
      <div class="modal-backdrop" id="modal-bg">
        <!-- (2026-07-13) un-squash picker chips & prevent flex shrink; prev: cut off -->
        <div class="modal card picker-modal" style="max-height:88vh;display:flex;flex-direction:column;padding:18px 16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-shrink:0;">
            <h3 style="margin:0;font-size:18px;font-weight:800;">Add Song</h3>
            <button class="icon-btn" id="pick-song-close" style="margin:-6px -6px 0 0;">${iconCross()}</button>
          </div>
          <div class="field" style="margin-bottom:10px;flex-shrink:0;">
            <input id="pick-song-search" placeholder="Search title, artist or key…" value="${escapeHtml(state.modal.search||'')}"/>
          </div>
          <div class="picker-folder-scroll" style="margin-bottom:12px;flex-shrink:0;min-height:44px;">
            <div class="chips-row picker-chips-row">${chipsHtml}</div>
          </div>
          <div class="picker-body" id="picker-songs-scroll" style="flex:1;overflow-y:auto;min-height:0;padding-right:2px;">
            ${groupsHtml}
          </div>
          <button class="btn btn-primary" id="pick-song-done" style="margin-top:14px;width:100%;font-weight:700;flex-shrink:0;">Done</button>
        </div>
      </div>`;
  }
  if(state.modal.type==='duplicate-setlist'){
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card">
          <h3>Use template for a date</h3>
          <div class="field"><label>Mass date</label><input id="dup-sl-date" type="date"/></div>
          <div class="field"><label>Name for this plan</label><input id="dup-sl-name" value="${escapeHtml((state.setlists.find(s=>s.id===state.modal.id)||{name:''}).name)}"/></div>
          <div class="save-bar" style="padding:0;margin-top:6px;">
            <button class="btn btn-secondary" id="dup-sl-cancel">Cancel</button>
            <button class="btn btn-primary" id="dup-sl-create">Create</button>
          </div>
        </div>
      </div>`;
  }
  // (2026-07-13) mass part picker support for setlists & folders; prev: folders
  if(state.modal.type === 'masspart-picker'){
    const targetMp = state.modal.massPart || 'Sanctus';
    const q = (state.modal.search || '').trim().toLowerCase();
    // (2026-07-13) string match setlist id in mass part picker; prev: s.id===filterId
    const activeSetlist = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
    const curFolder = activeSetlist ? activeSetlist.name : ((state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites') ? state.filterCat : null);
    const isSetlistContainer = !!activeSetlist;

    const allMatching = state.songs.filter(s => {
      if(s.id && String(s.id).startsWith('lit-')) return false;
      return isSongMatchingMassPart(s, targetMp);
    });

    // (2026-07-13) add folder filter chips inside masspart-picker modal; prev: search only
    const activePickFolder = state.modal.folder || 'All';
    const mpFolderChipsHtml = ['All', 'Favorites', ...(state.categories || [])].map(cat => {
      const isAct = activePickFolder === cat;
      const ft = (cat === 'All' || cat === 'Favorites') ? { swatch: 'var(--accent)', accent: 'var(--accent)', dim: 'var(--accent-dim)' } : getFolderTheme(cat);
      const st = isAct ? `background:${ft.dim};border-color:${ft.accent};color:${ft.accent};` : `border-color:rgba(255,255,255,0.14);`;
      return `<button type="button" class="chip ${isAct ? 'active' : ''}" data-mp-picker-folder="${escapeHtml(cat)}" style="flex-shrink:0;${st}"><span class="chip-dot" style="background:${ft.swatch};"></span>${escapeHtml(cat)}</button>`;
    }).join('');
    const displaySongs = allMatching.filter(s => {
      if(activePickFolder === 'Favorites' && !s.favorite) return false;
      if(activePickFolder !== 'All' && activePickFolder !== 'Favorites' && !(s.categories || []).includes(activePickFolder)) return false;
      if(!q) return true;
      return (s.title || '').toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q) || (s.key || '').toLowerCase().includes(q);
    });

    let songsListHtml = '';
    if(displaySongs.length === 0){
      songsListHtml = `<div class="hint" style="padding:32px 12px;text-align:center;color:var(--text-dim);font-size:12.5px;">No ${escapeHtml(targetMp)} songs found matching your search.</div>`;
    } else {
      songsListHtml = displaySongs.map(s => {
        const isInFolder = isSetlistContainer
          ? (activeSetlist.items || []).some(it=>it.type==='song'&&it.songId===s.id)
          : (curFolder ? (s.categories || []).includes(curFolder) : false);
        const vf = getSongFlag(s);
        const sub = [s.artist, s.key ? `Key ${s.key}` : ''].filter(Boolean).join(' · ');
        const cats = (s.categories || []).filter(Boolean);
        return `
          <div class="picker-song-row" data-mp-pick-song="${s.id}" style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,0.03);cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background 0.15s ease;">
            ${vf ? `<span class="song-flag-pill" style="background-color:${vf.color};flex-shrink:0;"></span>` : ''}
            <div style="flex:1;min-width:0;">
              <div style="font-weight:600;font-size:13.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapeHtml(cleanSongTitleForDisplay(s.title))}
              </div>
              <div style="font-size:11px;color:var(--text-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapeHtml(sub || 'No key info')}
                ${cats.length > 0 ? ` · <span style="opacity:0.7;">[${escapeHtml(cats.join(', '))}]</span>` : ''}
              </div>
            </div>
            ${curFolder ? `
              <button type="button" class="mp-picker-add-btn" data-mp-toggle-folder="${s.id}" style="min-height:28px;height:28px;padding:0 12px;font-size:11px;font-weight:700;border-radius:14px;cursor:pointer;flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;background:${isInFolder ? 'var(--accent)' : 'rgba(255,255,255,0.08)'};color:${isInFolder ? '#0f1115' : 'var(--text)'};border:${isInFolder ? 'none' : '1px solid rgba(255,255,255,0.16)'};">
                ${isInFolder ? (isSetlistContainer ? '&#10003; In Setlist' : '&#10003; In Folder') : '+ Add'}
              </button>
            ` : `
              <span class="side-count" style="flex-shrink:0;font-size:11.5px;color:var(--text-dim);">${escapeHtml(getEffectiveSongKey(s)||'—')}</span>
            `}
          </div>`;
      }).join('');
    }

    // (2026-07-13) masspart picker modal class & button styles; prev: unclassed modal
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <!-- Modal for picking mass songs -->
        <div class="modal card masspart-picker-modal-card" style="max-width:440px;width:92%;max-height:82vh;display:flex;flex-direction:column;padding:16px;box-sizing:border-box;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-shrink:0;">
            <div style="min-width:0;flex:1;padding-right:8px;">
              <h3 style="margin:0;font-size:16px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(targetMp)} Songs</h3>
              <div style="font-size:11.5px;color:var(--text-dim);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                ${allMatching.length} available in songbook${curFolder ? ` &bull; ${isSetlistContainer ? 'Setlist' : 'Folder'}: <strong style="color:var(--accent);">${escapeHtml(curFolder)}</strong>` : ''}
              </div>
            </div>
            <button type="button" class="icon-btn modal-close" id="modal-x" style="width:30px;height:30px;flex-shrink:0;">${iconClose()}</button>
          </div>
          <!-- Folder filter chips for quick navigation -->
          <div class="picker-folder-scroll" style="margin-bottom:8px;flex-shrink:0;overflow-x:auto;">
            <div class="chips-row picker-chips-row" id="mp-picker-folder-chips" style="display:flex;gap:6px;padding:2px 0;">${mpFolderChipsHtml}</div>
          </div>
          <div style="margin-bottom:10px;flex-shrink:0;">
            <input type="text" class="input" id="mp-picker-search" placeholder="Search ${escapeHtml(targetMp)} songs..." value="${escapeHtml(state.modal.search || '')}" style="width:100%;box-sizing:border-box;padding:8px 12px;font-size:12.5px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:var(--text);" />
          </div>
          <div id="mp-picker-songs-scroll" style="flex:1;overflow-y:auto;min-height:0;padding-right:2px;display:flex;flex-direction:column;gap:6px;">
            ${songsListHtml}
          </div>
          <button class="btn btn-secondary" id="mp-picker-done" style="margin-top:12px;width:100%;font-weight:600;font-size:12px;min-height:36px;padding:8px;flex-shrink:0;">Close</button>
        </div>
      </div>`;
  }
  // (2026-07-13) render change password modal in modalHtml; prev: none
  if(state.modal.type === 'change-password'){
    const userEmail = (firebaseUser && firebaseUser.email) ? firebaseUser.email : 'johnpaulinso123@gmail.com';
    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card" style="max-width:380px;width:90%;padding:20px;border-radius:18px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <h3 style="margin:0;font-size:16px;font-weight:800;">Change Account Password</h3>
            <button class="icon-btn modal-close" id="modal-x" style="width:30px;height:30px;">${iconClose()}</button>
          </div>
          <div style="font-size:12.5px;color:var(--text-dim);margin-bottom:14px;">
            Set a password for <strong>${escapeHtml(userEmail)}</strong> to log in easily on any device.
          </div>
          <div style="margin-bottom:12px;">
            <input type="password" id="modal-new-password" class="input" placeholder="New password (min 6 chars)" style="width:100%;box-sizing:border-box;padding:10px 14px;border-radius:10px;background:var(--bg-elev);border:1px solid var(--line);color:var(--text);font-size:13px;" />
          </div>
          <div id="modal-pass-error" style="color:var(--danger,#f44336);font-size:12px;margin-bottom:12px;display:none;"></div>
          <div style="display:flex;gap:10px;justify-content:flex-end;">
            <button class="btn btn-secondary" id="modal-pass-cancel" style="padding:8px 14px;font-size:12px;">Cancel</button>
            <button class="btn btn-primary" id="modal-pass-save" style="padding:8px 16px;font-size:12px;">Save Password</button>
          </div>
        </div>
      </div>
    `;
  }
  // (2026-07-13) render trash-bin modal card to restore items; prev: none
  if(state.modal.type === 'trash-bin'){
    const trashList = Array.isArray(state.trash) ? state.trash : [];
    const count = trashList.length;
    const filterType = state.modal.filterType || 'all';
    const displayed = filterType === 'all' ? trashList : trashList.filter(t => t.type === filterType);

    const itemsHtml = displayed.length === 0 ? `
      <div style="padding:48px 16px;text-align:center;color:var(--text-dim);font-size:13px;">
        <div style="font-size:32px;margin-bottom:8px;opacity:0.6;">&#128465;</div>
        <div style="font-weight:700;">Trash is empty</div>
        <div style="font-size:11.5px;opacity:0.7;margin-top:4px;">Deleted songs, setlists &amp; folders will appear here.</div>
      </div>
    ` : displayed.map(entry => {
      const isSong = entry.type === 'song';
      const isSetlist = entry.type === 'setlist';
      const isFolder = entry.type === 'folder';
      const timeStr = formatRelativeTime(entry.deletedAt);
      const tagLabel = isSong ? 'Song' : (isSetlist ? 'Setlist' : 'Folder');
      const tagBg = isSong ? 'rgba(59,130,246,0.18)' : (isSetlist ? 'rgba(168,85,247,0.18)' : 'rgba(234,179,8,0.18)');
      const tagColor = isSong ? '#60a5fa' : (isSetlist ? '#c084fc' : '#facc15');

      let subInfo = '';
      if(isSong && entry.item){
        subInfo = [entry.item.artist, entry.item.key ? `Key ${entry.item.key}` : ''].filter(Boolean).join(' · ');
      } else if(isSetlist && entry.item){
        const sc = (entry.item.items||[]).filter(i=>i.type==='song').length;
        subInfo = `${sc} song(s)`;
      } else if(isFolder && entry.item){
        subInfo = `${(entry.item.songIds||[]).length} song(s)`;
      }

      return `
        <div class="trash-item-row" data-trash-id="${escapeHtml(entry.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:var(--bg-elev);border:1px solid var(--line);border-radius:12px;">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
              <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;background:${tagBg};color:${tagColor};text-transform:uppercase;letter-spacing:0.5px;">${tagLabel}</span>
              <span style="font-weight:700;font-size:13.5px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(entry.title)}</span>
            </div>
            <div style="font-size:11.5px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${escapeHtml(subInfo ? `${subInfo} · ` : '')}Deleted ${escapeHtml(timeStr)}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <button type="button" class="btn btn-secondary" data-restore-trash="${escapeHtml(entry.id)}" title="Restore" style="min-height:30px;height:30px;padding:0 10px;font-size:11.5px;font-weight:700;border-radius:8px;display:inline-flex;align-items:center;gap:4px;color:var(--accent);">
              <span>&#8634;</span> Restore
            </button>
            <button type="button" class="icon-btn" data-delete-trash-forever="${escapeHtml(entry.id)}" title="Delete Forever" style="width:30px;height:30px;color:var(--danger);opacity:0.8;">
              ${iconTrash()}
            </button>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="modal-backdrop center" id="modal-bg">
        <div class="modal card trash-bin-modal-card" style="max-width:480px;width:92%;max-height:85vh;display:flex;flex-direction:column;padding:16px;box-sizing:border-box;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-shrink:0;">
            <div style="display:flex;align-items:center;gap:8px;">
              <div style="width:32px;height:32px;border-radius:10px;background:rgba(239,68,68,0.15);color:var(--danger);display:flex;align-items:center;justify-content:center;">${iconTrash()}</div>
              <div>
                <h3 style="margin:0;font-size:16px;font-weight:800;">Trash Bin</h3>
                <div style="font-size:11.5px;color:var(--text-dim);">${count} item${count===1?'':'s'} in trash</div>
              </div>
            </div>
            <button type="button" class="icon-btn modal-close" id="modal-x" style="width:30px;height:30px;">${iconClose()}</button>
          </div>
          ${count > 0 ? `
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:8px;flex-shrink:0;">
              <div style="display:flex;gap:4px;">
                <button type="button" class="chip ${filterType==='all'?'active':''}" data-trash-filter="all" style="font-size:11px;padding:3px 8px;">All (${count})</button>
                <button type="button" class="chip ${filterType==='song'?'active':''}" data-trash-filter="song" style="font-size:11px;padding:3px 8px;">Songs (${trashList.filter(t=>t.type==='song').length})</button>
                <button type="button" class="chip ${filterType==='setlist'?'active':''}" data-trash-filter="setlist" style="font-size:11px;padding:3px 8px;">Setlists (${trashList.filter(t=>t.type==='setlist').length})</button>
              </div>
              <button type="button" class="btn btn-secondary" id="btn-empty-trash" style="padding:4px 10px;font-size:11px;color:var(--danger);border-color:rgba(239,68,68,0.3);">Empty Trash</button>
            </div>
          ` : ''}
          <div style="flex:1;overflow-y:auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding-right:2px;">
            ${itemsHtml}
          </div>
          <div style="margin-top:12px;flex-shrink:0;">
            <button type="button" class="btn btn-primary" id="trash-done-btn" style="width:100%;min-height:38px;font-weight:700;">Close</button>
          </div>
        </div>
      </div>
    `;
  }
  return '';
}

// (2026-07-13) preserve editor state when closing modal; prev: render() wiped
function closeActiveModal(){
  const closingModal = state.modal;
  state.modal = null;
  state.isSavingSong = false;
  document.querySelectorAll('.modal-backdrop, #modal-bg, .custom-modal-backdrop, .modal').forEach(el=>el.remove());
  if(state.view === 'editor') return;
  if(state.view === 'list') renderListView();
  else if(state.view === 'viewer') renderViewer();
  else if(state.view === 'setlists') renderSetlistsView();
  else if(state.view === 'setlist-editor') renderSetlistEditor();
  else if(state.view === 'folders') renderFoldersView();
  else render();
  if(closingModal && closingModal.type === 'song-context' && closingModal.dirty){
    const s = state.songs.find(item=>item.id===closingModal.id);
    if(s) showToast(`${cleanSongTitleForDisplay(s.title)} saved.`);
  }
}

function wireModal(){
  const bg = document.getElementById('modal-bg');
  if(!bg) return;
  // (2026-07-13) wire edit-cue modal first with Bisaya/English key & optimistic save; prev: bottom of wireModal
  if(state.modal && state.modal.type === 'edit-cue'){
    const { massPartKey, cueDraft } = state.modal;
    try{ wireCustomDropdowns(bg); }catch(e){}
    const partSelect = document.getElementById('cue-edit-part-select');
    if(partSelect){
      partSelect.onchange = (e)=>{ openCueEditor(e.target.value); };
    }
    const addLineBtn = document.getElementById('btn-add-cue-line');
    if(addLineBtn){
      addLineBtn.onclick = (e)=>{
        e.preventDefault(); e.stopPropagation();
        syncCueDraftFromModal(cueDraft);
        cueDraft.cues.push({ id: uid(), priest: '', chords: '', response: '' });
        render();
      };
    }
    bg.querySelectorAll('[data-del-cue-item]').forEach(b=>{
      b.onclick = (e)=>{
        e.preventDefault(); e.stopPropagation();
        const idx = parseInt(b.dataset.delCueItem, 10);
        syncCueDraftFromModal(cueDraft);
        cueDraft.cues.splice(idx, 1);
        render();
      };
    });
    const resetBtn = document.getElementById('btn-reset-cue');
    if(resetBtn){
      resetBtn.onclick = (e)=>{
        e.preventDefault(); e.stopPropagation();
        const origMap = getMassLang() === 'english' ? MASS_PART_CUES_EN : MASS_PART_CUES;
        const orig = origMap[massPartKey] || MASS_PART_CUES[massPartKey] || MASS_PART_CUES['entrance'];
        state.modal.cueDraft = JSON.parse(JSON.stringify(orig));
        render();
      };
    }
    const saveCueBtn = document.getElementById('btn-save-cue');
    if(saveCueBtn){
      saveCueBtn.onclick = (e)=>{
        if(e){ e.preventDefault(); e.stopPropagation(); }
        syncCueDraftFromModal(cueDraft);
        if(!state.customCues || typeof state.customCues !== 'object') state.customCues = {};
        const storeKey = getMassLang() === 'english' ? ('en:' + massPartKey) : massPartKey;
        state.customCues[storeKey] = JSON.parse(JSON.stringify(cueDraft));
        try{ LocalAdapter.set('meta:customCues', JSON.stringify(state.customCues)); }catch(err){}
        closeActiveModal();
        showToast('Cue saved & synced across all songs');
        Store.saveCustomCues(state.customCues).catch(err => console.error('Save custom cues to Firestore failed:', err));
      };
    }
    const cueX = document.getElementById('modal-x');
    if(cueX) cueX.onclick = (e)=>{ e.stopPropagation(); closeActiveModal(); };
    const cueCancel = document.getElementById('modal-cancel-btn');
    if(cueCancel) cueCancel.onclick = (e)=>{ e.stopPropagation(); closeActiveModal(); };
    bg.onclick = (e)=>{ if(e.target === bg) closeActiveModal(); };
    return;
  }
  // (2026-07-13) wire setlist chips toggle modal buttons; prev: none
  if(state.modal && state.modal.type === 'setlist-chips-toggle'){
    document.querySelectorAll('[data-toggle-sl-chip-modal]').forEach(btn=>{
      btn.onclick = async ()=>{
        const id = btn.dataset.toggleSlChipModal;
        const sl = state.setlists.find(s=>s.id===id);
        if(!sl) return;
        sl.enabledInChips = !(sl.enabledInChips !== false);
        await Store.saveSetlist(sl);
        render();
      };
    });
    const doneBtn = document.getElementById('btn-done-chips-toggle');
    if(doneBtn) doneBtn.onclick = ()=>{ closeActiveModal(); };
  }
  // (2026-07-13) wire trash bin restore, delete forever & empty; prev: none
  if(state.modal && state.modal.type === 'trash-bin'){
    const closeBtn = document.getElementById('trash-done-btn');
    if(closeBtn) closeBtn.onclick = ()=>{ closeActiveModal(); };

    document.querySelectorAll('[data-trash-filter]').forEach(b=>{
      b.onclick = ()=>{
        state.modal.filterType = b.dataset.trashFilter;
        render();
      };
    });

    document.querySelectorAll('[data-restore-trash]').forEach(btn=>{
      btn.onclick = async (e)=>{
        e.stopPropagation();
        const id = btn.dataset.restoreTrash;
        await restoreFromTrash(id);
        render();
      };
    });

    document.querySelectorAll('[data-delete-trash-forever]').forEach(btn=>{
      btn.onclick = (e)=>{
        e.stopPropagation();
        const id = btn.dataset.deleteTrashForever;
        showConfirmModal({
          title: 'Delete Forever',
          message: 'Permanently delete this item? It cannot be recovered.',
          confirmText: 'Delete Permanently',
          danger: true,
          onConfirm: async ()=>{
            await deleteFromTrashForever(id);
            render();
          }
        });
      };
    });

    const emptyBtn = document.getElementById('btn-empty-trash');
    if(emptyBtn){
      emptyBtn.onclick = ()=>{
        showConfirmModal({
          title: 'Empty Trash',
          message: 'Permanently delete all items in trash? This cannot be undone.',
          confirmText: 'Empty All',
          danger: true,
          onConfirm: async ()=>{
            await emptyTrashForever();
            render();
          }
        });
      };
    }
  }
  // (2026-07-13) exempt confirm modal buttons from 380ms ghost-click guard; prev: swallowed fast Delete clicks
  const modalOpenedAt = (state.modal && state.modal.openedAt) ? state.modal.openedAt : performance.now();
  const isConfirmModal = !!(state.modal && state.modal.type === 'confirm');
  bg.addEventListener('click', (e)=>{
    if(!isConfirmModal && performance.now() - modalOpenedAt < 380 && e.target !== bg){
      e.stopPropagation();
      e.preventDefault();
    }
  }, {capture: true});
  // (2026-07-13) check cancelable before preventDefault in modal; prev: none
  bg.addEventListener('touchend', (e)=>{
    if(!isConfirmModal && performance.now() - modalOpenedAt < 380 && e.target !== bg){
      e.stopPropagation();
      if(e.cancelable) e.preventDefault();
    }
  }, {capture: true});
  // (2026-07-13) wire modal confirmation actions safely; prev: unguarded await
  const confirmBtn = document.getElementById('modal-confirm-btn');
  if(confirmBtn){
    confirmBtn.onclick = async (e)=>{
      if(e){ e.stopPropagation(); e.preventDefault(); }
      const onConfirm = state.modal && state.modal.onConfirm;
      closeActiveModal();
      if(onConfirm){
        try{ await onConfirm(); }catch(err){ console.error('Confirm action failed:', err); }
      }
    };
  }
  const cancelBtn = document.getElementById('modal-cancel-btn');
  if(cancelBtn){
    cancelBtn.onclick = ()=>{
      closeActiveModal();
    };
  }
  bg.onclick = (e)=>{
    if(e.target===bg || e.target.closest('#modal-x, .modal-close, #adj-done, [data-modal-close]')){
      closeActiveModal();
    }
  };
  bg.ontouchend = (e)=>{
    if(e.target===bg){
      if(e.cancelable) e.preventDefault();
      closeActiveModal();
    }
  };
  const x = document.getElementById('modal-x');
  if(x) x.onclick = ()=>{ closeActiveModal(); };
  const doneBtn = document.getElementById('adj-done');
  if(doneBtn) doneBtn.onclick = ()=>{ closeActiveModal(); };
  document.querySelectorAll('.diagram-tabs button').forEach(b=>{
    b.onclick = ()=>{ state.modal.tab = b.dataset.tab; render(); };
  });
  // (2026-07-13) wire folder color swatches & rename in modal; prev: delete only
  document.querySelectorAll('[data-modal-folder]').forEach(btn=>{
    btn.onclick = async ()=>{
      const folder = btn.dataset.modalFolder;
      const color = btn.dataset.modalColor;
      if(!state.folderColors) state.folderColors = {};
      state.folderColors[folder] = color;
      if(state.filterCat === folder) applyFolderTheme(folder);
      await Store.saveFolderColors(state.folderColors);
      render();
    };
  });
  // (2026-07-13) include standard mass prayers in new folder; prev: empty folder
  const addBtn = document.getElementById('add-cat-btn');
  // (2026-07-13) optimistic category create & bg sync; prev: await loop
  if(addBtn) addBtn.onclick = ()=>{
    const val = document.getElementById('new-cat-input').value.trim();
    if(val && !state.categories.includes(val)){
      state.categories.push(val);
      LocalAdapter.save('categories', state.categories);
      Store.saveCategories(state.categories).catch(err=>console.warn(err));
      const litSongs = getLiturgicalDialogueSongs();
      const changed = [];
      for(const lit of litSongs){
        let s = state.songs.find(x => x.id === lit.id);
        if(!s){
          s = {...lit};
          state.songs.push(s);
        }
        if(!Array.isArray(s.categories)) s.categories = [];
        if(!s.categories.includes(val)){
          s.categories.push(val);
          changed.push(s);
          LocalAdapter.save('song:'+s.id, s);
        }
      }
      Promise.all(changed.map(s => Store.saveSong(s))).catch(err=>console.warn(err));
      state.modal = null;
      showToast(`Created "${val}"`);
      render();
    }
  };
  // (2026-07-13) wire edit-folder modal name, color & song toggles; prev: prompt only
  document.querySelectorAll('[data-rename-cat]').forEach(btn=>{
    btn.onclick = ()=>{
      const folderName = btn.dataset.renameCat;
      state.modal = { type: 'edit-folder', folder: folderName, search: '' };
      render();
    };
  });
  // (2026-07-13) open confirm-rename-folder modal then close & toast; prev: stay open
  // (2026-07-13) wire Duplicate Folder action in edit-folder modal; prev: none
  // (2026-07-13) wire Share Lineup from folder chip long-press modal; prev: setlist editor only
  const shareFolderBtn = document.getElementById('btn-share-folder-lineup');
  if(shareFolderBtn){
    shareFolderBtn.onclick = ()=>{
      const srcFolder = state.modal && state.modal.folder;
      if(!srcFolder) return;
      const inFolder = state.songs.filter(x => (x.categories || []).includes(srcFolder) && !(Array.isArray(x.excludedFolders) && x.excludedFolders.includes(srcFolder)));
      const items = [];
      const added = new Set();
      (state.massParts || []).forEach(part => {
        const partSongs = inFolder.filter(x => Array.isArray(x.massParts) && x.massParts.includes(part));
        if(partSongs.length){
          items.push({ type: 'section', label: part });
          partSongs.forEach(ps => { items.push({ type: 'song', songId: ps.id }); added.add(ps.id); });
        }
      });
      const rest = inFolder.filter(x => !added.has(x.id));
      if(rest.length){
        items.push({ type: 'section', label: 'Other Songs' });
        rest.forEach(ps => items.push({ type: 'song', songId: ps.id }));
      }
      state.modal = null;
      render();
      openShareLineupModal({
        name: srcFolder,
        date: new Date().toLocaleDateString(),
        color: (state.folderColors && state.folderColors[srcFolder]) || 'blue',
        items
      });
    };
  }
  const dupFolderBtn = document.getElementById('btn-duplicate-folder');
  if(dupFolderBtn){
    dupFolderBtn.onclick = ()=>{
      const srcFolder = state.modal && state.modal.folder;
      if(!srcFolder) return;
      let newName = srcFolder + ' (Copy)';
      let n = 2;
      while(state.categories.some(c => c.toLowerCase() === newName.toLowerCase())){
        newName = srcFolder + ' (Copy ' + n + ')';
        n++;
      }
      state.categories.push(newName);
      LocalAdapter.save('categories', state.categories);
      Store.saveCategories(state.categories).catch(err=>console.warn(err));
      if(state.folderColors && state.folderColors[srcFolder]){
        state.folderColors[newName] = state.folderColors[srcFolder];
        Store.saveFolderColors(state.folderColors).catch(err=>console.warn(err));
      }
      const inFolder = state.songs.filter(s => (s.categories || []).includes(srcFolder));
      inFolder.forEach(s => {
        if(!Array.isArray(s.categories)) s.categories = [];
        if(!s.categories.includes(newName)){
          s.categories.push(newName);
          LocalAdapter.save('song:' + s.id, s);
          Store.saveSong(s).catch(err=>console.warn(err));
        }
      });
      state.modal = null;
      render();
      showToast(`Duplicated folder "${newName}"`);
    };
  }
  const saveFolderNameBtn = document.getElementById('btn-save-folder-name');
  if(saveFolderNameBtn){
    saveFolderNameBtn.onclick = ()=>{
      const oldName = state.modal.folder;
      const inp = document.getElementById('edit-folder-name-input');
      const newName = inp ? inp.value.trim() : '';
      if(!newName) return;
      state.modal = {
        type: 'confirm-rename-folder',
        folder: oldName,
        newName,
        search: state.modal.search || ''
      };
      render();
    };
  }
  const cancelRenameFolderBtn = document.getElementById('btn-cancel-rename-folder');
  if(cancelRenameFolderBtn){
    cancelRenameFolderBtn.onclick = ()=>{
      state.modal = {
        type: 'edit-folder',
        folder: state.modal.folder,
        draftName: state.modal.newName,
        search: state.modal.search || ''
      };
      render();
    };
  }
  // (2026-07-13) optimistic folder rename & bg sync; prev: await loop
  const confirmRenameFolderBtn = document.getElementById('btn-confirm-rename-folder');
  if(confirmRenameFolderBtn){
    confirmRenameFolderBtn.onclick = ()=>{
      const oldName = state.modal.folder;
      const newName = state.modal.newName;
      if(newName && newName !== oldName){
        const idx = state.categories.indexOf(oldName);
        if(idx >= 0){
          state.categories[idx] = newName;
          LocalAdapter.save('categories', state.categories);
          Store.saveCategories(state.categories).catch(err=>console.warn(err));
          if(state.folderColors && state.folderColors[oldName]){
            state.folderColors[newName] = state.folderColors[oldName];
            delete state.folderColors[oldName];
            LocalAdapter.save('folderColors', state.folderColors);
            Store.saveFolderColors(state.folderColors).catch(err=>console.warn(err));
          }
          const affected = state.songs.filter(s=>(s.categories||[]).includes(oldName) || (s.excludedFolders||[]).includes(oldName));
          for(const s of affected){
            if(Array.isArray(s.categories)) s.categories = s.categories.map(c=>c===oldName ? newName : c);
            if(Array.isArray(s.excludedFolders)) s.excludedFolders = s.excludedFolders.map(c=>c===oldName ? newName : c);
            LocalAdapter.save('song:'+s.id, s);
          }
          Promise.all(affected.map(s => Store.saveSong(s))).catch(err=>console.warn(err));
          if(state.filterCat===oldName) state.filterCat = newName;
        }
      }
      state.modal = null;
      render();
      showToast(`Folder renamed to "${newName}"`);
    };
  }
  document.querySelectorAll('[data-edit-folder-color]').forEach(btn=>{
    btn.onclick = async ()=>{
      const folder = state.modal.folder;
      const color = btn.dataset.editFolderColor;
      if(!state.folderColors) state.folderColors = {};
      state.folderColors[folder] = color;
      if(state.filterCat === folder) applyFolderTheme(folder);
      await Store.saveFolderColors(state.folderColors);
      render();
    };
  });
  // (2026-07-13) instant folder song toggle & bg sync; prev: await saveSong
  const wireFolderSongRows = ()=>{
    document.querySelectorAll('[data-toggle-folder-song]').forEach(row=>{
      row.onclick = ()=>{
        const folder = state.modal.folder;
        const songId = row.dataset.toggleFolderSong;
        const song = state.songs.find(s=>s.id===songId);
        if(!song) return;
        if(!Array.isArray(song.categories)) song.categories = [];
        if(song.categories.includes(folder)){
          song.categories = song.categories.filter(c=>c!==folder);
        } else {
          song.categories.push(folder);
        }
        LocalAdapter.save('song:'+song.id, song);
        Store.saveSong(song).catch(()=>{});
        render();
      };
    });
  };
  wireFolderSongRows();
  const folderSongSearch = document.getElementById('edit-folder-song-search');
  if(folderSongSearch){
    folderSongSearch.oninput = (e)=>{
      state.modal.search = e.target.value;
      const folder = state.modal.folder;
      const searchQ = (state.modal.search || '').trim().toLowerCase();
      const matchingSongs = state.songs.filter(s=>{
        if(!searchQ) return true;
        return (s.title||'').toLowerCase().includes(searchQ) || (s.artist||'').toLowerCase().includes(searchQ);
      });
      const listEl = document.getElementById('edit-folder-song-list');
      if(listEl){
        listEl.innerHTML = matchingSongs.map(s=>{
          const inFolder = (s.categories||[]).includes(folder);
          return `
            <div class="cat-item" data-toggle-folder-song="${escapeHtml(s.id)}" style="display:flex;align-items:center;gap:10px;padding:8px 6px;cursor:pointer;">
              <button type="button" class="song-check-btn ${inFolder?'checked':''}" style="pointer-events:none;">${inFolder?iconCheck():''}</button>
              <div style="flex:1;min-width:0;">
                <div style="font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.title)}</div>
                <div style="font-size:11px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.artist||'Unknown')}</div>
              </div>
            </div>`;
        }).join('') || '<div class="empty-state" style="padding:20px;">No matching songs</div>';
        wireFolderSongRows();
      }
    };
  }
  // (2026-07-13) confirm modal for folder manager delete; prev: window.confirm
  // (2026-07-13) double confirm & trash on modal folder delete; prev: permanent delete
  document.querySelectorAll('[data-del]').forEach(el=>{
    el.onclick = ()=>{
      const cat = el.dataset.del;
      if(typeof window.confirmAndTrashFolder === 'function'){
        window.confirmAndTrashFolder(cat, ()=> render());
      } else {
        showConfirmModal({
          title: 'Move Folder to Trash?',
          message: `Move folder "${cat}" to Trash? Songs inside won't be deleted.`,
          confirmText: 'Continue',
          danger: true,
          onConfirm: ()=>{
            setTimeout(()=>{
              showConfirmModal({
                title: 'Confirm Move to Trash',
                message: `Are you sure you want to move "${cat}" to the Trash Bin?`,
                confirmText: 'Move to Trash',
                danger: true,
                onConfirm: async ()=>{
                  const affected = state.songs.filter(s=>(s.categories||[]).includes(cat));
                  const trashId = await moveToTrash('folder', { name: cat, songIds: affected.map(s=>s.id) });
                  state.categories = state.categories.filter(c=>c!==cat);
                  await Store.saveCategories(state.categories);
                  for(const s of affected){ s.categories = s.categories.filter(c=>c!==cat); await Store.saveSong(s); }
                  if(state.filterCat===cat) state.filterCat = 'All';
                  render();
                  showToast(`Moved folder "${cat}" to trash`, { undo: async ()=>{ if(trashId){ await restoreFromTrash(trashId); render(); } } });
                }
              });
            }, 60);
          }
        });
      }
    };
  });
  // (2026-07-13) wire mass parts & folder sorting with database persistence; prev: basic
  // (2026-07-13) wire auto-sort songs by title in folders modal; prev: none
  const btnAutoSort = document.getElementById('btn-auto-sort-titles');
  if(btnAutoSort){
    btnAutoSort.onclick = async ()=>{
      await autoOrganizeAllSongsByTitle();
    };
  }
  const sortAzBtn = document.getElementById('btn-sort-folders-az');
  if(sortAzBtn) sortAzBtn.onclick = async ()=>{
    state.categories.sort((a,b)=>a.localeCompare(b));
    await Store.saveCategories(state.categories);
    showToast('Folders sorted A-Z & saved to database');
    render();
  };
  const sortZaBtn = document.getElementById('btn-sort-folders-za');
  if(sortZaBtn) sortZaBtn.onclick = async ()=>{
    state.categories.sort((a,b)=>b.localeCompare(a));
    await Store.saveCategories(state.categories);
    showToast('Folders sorted Z-A & saved to database');
    render();
  };
  const sortCountBtn = document.getElementById('btn-sort-folders-count');
  if(sortCountBtn) sortCountBtn.onclick = async ()=>{
    state.categories.sort((a,b)=>{
      const ca = state.songs.filter(s=>(s.categories||[]).includes(a)).length;
      const cb = state.songs.filter(s=>(s.categories||[]).includes(b)).length;
      return cb - ca;
    });
    await Store.saveCategories(state.categories);
    showToast('Folders sorted by count & saved to database');
    render();
  };
  document.querySelectorAll('[data-folder-up]').forEach(btn=>{
    btn.onclick = async ()=>{
      const idx = +btn.dataset.folderUp;
      if(idx > 0){
        [state.categories[idx-1], state.categories[idx]] = [state.categories[idx], state.categories[idx-1]];
        await Store.saveCategories(state.categories);
        showToast('Folder order saved to database');
        render();
      }
    };
  });
  document.querySelectorAll('[data-folder-down]').forEach(btn=>{
    btn.onclick = async ()=>{
      const idx = +btn.dataset.folderDown;
      if(idx < state.categories.length-1){
        [state.categories[idx+1], state.categories[idx]] = [state.categories[idx], state.categories[idx+1]];
        await Store.saveCategories(state.categories);
        showToast('Folder order saved to database');
        render();
      }
    };
  });
  // (2026-07-13) remove masspart sorting handlers so Mass order is fixed; prev: sortable
  document.querySelectorAll('[data-rename-mp]').forEach(btn=>{
    btn.onclick = async ()=>{
      const oldName = btn.dataset.renameMp;
      const newName = prompt('Rename Mass Part in database:', oldName);
      if(newName && newName.trim() && newName.trim() !== oldName){
        const trimmed = newName.trim();
        const idx = state.massParts.indexOf(oldName);
        if(idx >= 0){
          state.massParts[idx] = trimmed;
          await Store.saveMassParts(state.massParts);
          const affected = state.songs.filter(s=>(s.massParts||[]).includes(oldName));
          for(const s of affected){
            s.massParts = s.massParts.map(p=>p===oldName ? trimmed : p);
            await Store.saveSong(s);
          }
          if(state.filterMassPart===oldName) state.filterMassPart = trimmed;
          showToast('Mass part updated in database');
          render();
        }
      }
    };
  });
  const addMpBtn = document.getElementById('add-mp-btn');
  if(addMpBtn) addMpBtn.onclick = async ()=>{
    const val = document.getElementById('new-mp-input').value.trim();
    if(val && !state.massParts.includes(val)){
      state.massParts.push(val);
      await Store.saveMassParts(state.massParts);
      showToast('Mass part pushed & saved to database');
      render();
    }
  };
  // (2026-07-13) confirm modal for mass part deletion; prev: window.confirm
  document.querySelectorAll('[data-del-mp]').forEach(el=>{
    el.onclick = ()=>{
      const mp = el.dataset.delMp;
      showConfirmModal({
        title: 'Delete Mass Part',
        message: `Delete Mass Part "${mp}" from database? Songs will keep other details.`,
        confirmText: 'Delete',
        danger: true,
        onConfirm: async ()=>{
          state.massParts = state.massParts.filter(c=>c!==mp);
          await Store.saveMassParts(state.massParts);
          const affected = state.songs.filter(s=>(s.massParts||[]).includes(mp));
          for(const s of affected){
            s.massParts = s.massParts.filter(c=>c!==mp);
            await Store.saveSong(s);
          }
          if(state.filterMassPart===mp) state.filterMassPart = null;
          showToast('Mass part deleted from database');
          render();
        }
      });
    };
  });
  // (2026-07-13) wire song context actions & flags with closeActiveModal; prev: stuck modal
  const ctxEdit = document.getElementById('ctx-edit');
  if(ctxEdit) ctxEdit.onclick = ()=>{ const id = state.modal?.id; closeActiveModal(); openEditor(id); };
  // (2026-07-13) wire Duplicate Song in song-context modal; prev: none
  const ctxDup = document.getElementById('ctx-duplicate');
  if(ctxDup) ctxDup.onclick = ()=>{
    const id = state.modal?.id;
    const orig = state.songs.find(s=>s.id===id);
    if(!orig) return;
    const baseTitle = cleanSongTitleForDisplay(orig.title);
    const copySong = {
      ...orig,
      id: 'song_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title: baseTitle + ' (Copy)',
      categories: Array.isArray(orig.categories) ? orig.categories.slice() : [],
      massParts: Array.isArray(orig.massParts) ? orig.massParts.slice() : [],
      updatedAt: Date.now()
    };
    state.songs.push(copySong);
    LocalAdapter.save('song:' + copySong.id, copySong);
    Store.saveSong(copySong).catch(err=>console.warn(err));
    closeActiveModal();
    renderListView();
    showToast(`Duplicated "${baseTitle}"`);
  };
  // (2026-07-13) close modal immediately on exclude toggle; prev: awaited save
  const ctxToggleEx = document.getElementById('ctx-toggle-exclude');
  if(ctxToggleEx) ctxToggleEx.onclick = ()=>{
    const id = state.modal?.id;
    closeActiveModal();
    toggleSongIncludeExclude(id);
  };
  const ctxDelete = document.getElementById('ctx-delete');
  // (2026-07-13) only block deleting lit dialogues in context menu; prev: all Misal Romano
  if(ctxDelete) ctxDelete.onclick = ()=>{
    const id = state.modal?.id;
    const song = state.songs.find(s=>s.id===id);
    if(isUndeletableDialogue(song)){
      closeActiveModal();
      showToast('Liturgical dialogues cannot be deleted');
      return;
    }
    const songTitle = song ? cleanSongTitleForDisplay(song.title) : 'this song';
    closeActiveModal();
    showConfirmModal({
      title: 'Delete Song',
      message: `Delete "${songTitle}"? This cannot be undone.`,
      confirmText: 'Delete',
      danger: true,
      // (2026-07-13) fade out animation on song deletion; prev: instant removal
      onConfirm: async ()=>{
        const row = document.querySelector(`.song-row[data-id="${id}"]`);
        if(row){
          row.style.transition = 'opacity 0.28s ease, transform 0.28s ease, max-height 0.28s ease, padding 0.28s ease, margin 0.28s ease';
          row.style.opacity = '0';
          row.style.transform = 'translateX(-24px) scale(0.97)';
          row.style.maxHeight = '0px';
          row.style.paddingTop = '0';
          row.style.paddingBottom = '0';
          row.style.marginTop = '0';
          row.style.marginBottom = '0';
          row.style.overflow = 'hidden';
          await new Promise(r => setTimeout(r, 260));
        }
        // (2026-07-13) move song to trash on context delete; prev: permanent delete
        let trashId = null;
        if(song){
          trashId = await moveToTrash('song', song);
          await markSongAsDeleted(song);
        }
        await Store.deleteSong(id);
        state.songs = state.songs.filter(s=>s.id!==id);
        showToast(`Moved "${song ? cleanSongTitleForDisplay(song.title) : 'song'}" to trash`, {
          undo: async ()=>{ if(trashId){ await restoreFromTrash(trashId); renderListView(); } }
        });
        renderListView();
      }
    });
  };
  // (2026-07-13) wire one-tap Remove from Folder with Undo in song-context modal; prev: delete only
  const ctxRemoveFolder = document.getElementById('ctx-remove-folder');
  if(ctxRemoveFolder){
    ctxRemoveFolder.onclick = async ()=>{
      const folderName = state.filterCat;
      const song = state.songs.find(s=>s.id===state.modal?.id);
      if(!song || !folderName || folderName === 'All') return closeActiveModal();
      const songTitle = cleanSongTitleForDisplay(song.title);
      const prevCats = Array.isArray(song.categories) ? song.categories.slice() : [];
      song.categories = prevCats.filter(c => c !== folderName);
      LocalAdapter.save('song:' + song.id, song);
      Store.saveSong(song).catch(()=>{});
      closeActiveModal();
      renderListView();
      showToast(`Removed "${songTitle}" from ${folderName}`, {
        undo: async ()=>{
          song.categories = prevCats;
          LocalAdapter.save('song:' + song.id, song);
          await Store.saveSong(song);
          renderListView();
          showToast(`Restored "${songTitle}" to ${folderName}`);
        }
      });
    };
  }
  // (2026-07-13) wire remove from setlist button in song-context modal; prev: none
  const ctxRemoveSetlist = document.getElementById('ctx-remove-setlist');
  if(ctxRemoveSetlist){
    ctxRemoveSetlist.onclick = ()=>{
      const activeSl = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
      if(!activeSl) return closeActiveModal();
      const song = state.songs.find(s=>s.id===state.modal?.id);
      const songTitle = song ? cleanSongTitleForDisplay(song.title) : 'this song';
      closeActiveModal();
      showConfirmModal({
        title: 'Remove from Setlist',
        message: `Remove "${songTitle}" from "${activeSl.name}"?`,
        confirmText: 'Remove',
        danger: true,
        onConfirm: async ()=>{
          const prevSlItems = Array.isArray(activeSl.items) ? JSON.parse(JSON.stringify(activeSl.items)) : [];
          if(Array.isArray(activeSl.items)){
            activeSl.items = activeSl.items.filter(it=>!(it.type==='song' && it.songId===song?.id));
            activeSl.dateModified = Date.now();
            LocalAdapter.save('setlist:' + activeSl.id, activeSl);
            await Store.saveSetlist(activeSl);
          }
          showToast(`Removed "${songTitle}" from ${activeSl.name}`, {
            undo: async ()=>{
              activeSl.items = prevSlItems;
              activeSl.dateModified = Date.now();
              LocalAdapter.save('setlist:' + activeSl.id, activeSl);
              await Store.saveSetlist(activeSl);
              renderListView();
              showToast(`Restored "${songTitle}" to ${activeSl.name}`);
            }
          });
          renderListView();
        }
      });
    };
  }
  const ctxDone = document.getElementById('ctx-done');
  if(ctxDone) ctxDone.onclick = ()=>{ closeActiveModal(); };
  // (2026-07-13) persist flag changes directly to Store on select; prev: un-awaited
  document.querySelectorAll('[data-ctx-flag]').forEach(btn=>{
    btn.onclick = async ()=>{
      const song = state.songs.find(s=>s.id===state.modal?.id);
      if(!song) return;
      const flagKey = btn.dataset.ctxFlag;
      song.flag = flagKey;
      // (2026-07-13) clean legacy title numbering on flag select; prev: raw title
      song.title = cleanSongTitleForDisplay(song.title);
      state.modal.dirty = true;
      document.querySelectorAll('[data-ctx-flag]').forEach(b=>b.classList.toggle('selected', b === btn));
      const flagObj = SONG_FLAGS.find(f=>f.key === flagKey);
      const pillWrap = document.getElementById('ctx-flag-pill-wrap');
      if(pillWrap && flagObj){
        pillWrap.innerHTML = `<span class="song-flag-pill" style="background-color:${flagObj.color};"></span>`;
      }
      const clearBtn = document.getElementById('ctx-clear-flag');
      if(clearBtn) clearBtn.style.display = 'inline';
      await Store.saveSong(song);
    };
  });
  const ctxClearFlag = document.getElementById('ctx-clear-flag');
  if(ctxClearFlag) ctxClearFlag.onclick = async ()=>{
    const song = state.songs.find(s=>s.id===state.modal?.id);
    if(!song) return;
    song.flag = 'none';
    song.title = cleanSongTitleForDisplay(song.title);
    state.modal.dirty = true;
    document.querySelectorAll('[data-ctx-flag]').forEach(b=>b.classList.remove('selected'));
    const pillWrap = document.getElementById('ctx-flag-pill-wrap');
    if(pillWrap) pillWrap.innerHTML = '';
    ctxClearFlag.style.display = 'none';
    // (2026-07-13) instant local update & bg store sync; prev: await saveSong
    LocalAdapter.save('song:'+song.id, song);
    Store.saveSong(song).catch(()=>{});
  };
  // (2026-07-13) toggle folder chips in-place without re-opening modal; prev: render() on click
  document.querySelectorAll('[data-ctx-folder]').forEach(el=>{
    el.onclick = ()=>{
      const song = state.songs.find(s=>s.id===state.modal.id);
      if(!song) return;
      const cat = el.dataset.ctxFolder;
      const ct = getFolderTheme(cat);
      song.categories = song.categories || [];
      const idx = song.categories.indexOf(cat);
      const nowSel = idx < 0;
      if(idx>=0) song.categories.splice(idx,1); else song.categories.push(cat);
      el.classList.toggle('selected', nowSel);
      el.style.background = nowSel ? ct.dim : '';
      el.style.borderColor = nowSel ? ct.accent : ct.dim;
      el.style.color = nowSel ? ct.accent : '';
      if(state.modal) state.modal.dirty = true;
      LocalAdapter.save('song:'+song.id, song);
      Store.saveSong(song).catch(()=>{});
    };
  });
  // (2026-07-13) toggle setlist items in song-context modal; prev: none
  document.querySelectorAll('[data-ctx-setlist]').forEach(el=>{
    el.onclick = async ()=>{
      const song = state.songs.find(s=>s.id===state.modal.id);
      if(!song) return;
      const slId = el.dataset.ctxSetlist;
      const targetSl = state.setlists.find(s=>String(s.id)===String(slId));
      if(!targetSl) return;
      if(!Array.isArray(targetSl.items)) targetSl.items = [];
      const itemIdx = targetSl.items.findIndex(it=>it.type==='song' && it.songId===song.id);
      const nowSel = itemIdx < 0;
      if(itemIdx >= 0){
        targetSl.items.splice(itemIdx, 1);
      } else {
        targetSl.items.push({ id: newSetlistItemId(), type: 'song', songId: song.id });
      }
      targetSl.dateModified = Date.now();
      const st = FOLDER_THEMES[targetSl.color || 'purple'] || FOLDER_THEMES.purple;
      el.classList.toggle('selected', nowSel);
      el.style.background = nowSel ? st.dim : '';
      el.style.borderColor = nowSel ? st.accent : st.dim;
      el.style.color = nowSel ? st.accent : '';
      if(state.modal) state.modal.dirty = true;
      LocalAdapter.save('setlist:' + targetSl.id, targetSl);
      Store.saveSetlist(targetSl).catch(()=>{});
    };
  });
  // (2026-07-13) wire mass part toggle in song-context modal; prev: none
  document.querySelectorAll('[data-ctx-mp]').forEach(el=>{
    el.onclick = ()=>{
      const song = state.songs.find(s=>s.id===state.modal?.id);
      if(!song) return;
      const mp = el.dataset.ctxMp;
      if(!Array.isArray(song.massParts)) song.massParts = [];
      const idx = song.massParts.indexOf(mp);
      const nowSel = idx < 0;
      if(idx >= 0){
        song.massParts.splice(idx, 1);
      } else {
        song.massParts.push(mp);
      }
      el.classList.toggle('selected', nowSel);
      el.style.background = nowSel ? 'var(--chord-dim)' : '';
      el.style.borderColor = nowSel ? 'var(--chord)' : '';
      el.style.color = nowSel ? 'var(--chord)' : '';
      if(state.modal) state.modal.dirty = true;
      LocalAdapter.save('song:' + song.id, song);
      Store.saveSong(song).catch(()=>{});
    };
  });
  // (2026-07-13) toggle new folder input & creation in batch add modal; prev: none
  const toggleBatchNewFolderBtn = document.getElementById('btn-toggle-batch-new-folder');
  const batchNewFolderBox = document.getElementById('batch-new-folder-box');
  if(toggleBatchNewFolderBtn && batchNewFolderBox){
    toggleBatchNewFolderBtn.onclick = ()=>{
      const isHidden = batchNewFolderBox.style.display === 'none';
      batchNewFolderBox.style.display = isHidden ? 'block' : 'none';
      toggleBatchNewFolderBtn.style.display = isHidden ? 'none' : 'block';
      if(isHidden){
        const inp = document.getElementById('batch-new-folder-input');
        if(inp) inp.focus();
      }
    };
  }
  const btnBatchCreateFolder = document.getElementById('btn-batch-create-folder');
  if(btnBatchCreateFolder){
    // (2026-07-13) optimistic folder create & bg sync; prev: await loop freeze
    btnBatchCreateFolder.onclick = ()=>{
      const inp = document.getElementById('batch-new-folder-input');
      const val = inp ? inp.value.trim() : '';
      if(!val) return;
      if(!state.categories.includes(val)){
        state.categories.push(val);
        Store.saveCategories(state.categories).catch(err=>console.warn(err));
      }
      const songIds = (state.modal && state.modal.songIds) || [];
      const changed = [];
      for(const sid of songIds){
        const s = state.songs.find(item=>item.id===sid);
        if(s){
          if(!Array.isArray(s.categories)) s.categories = [];
          if(!s.categories.includes(val)){
            s.categories.push(val);
            changed.push(s);
          }
        }
      }
      for(const s of changed){
        LocalAdapter.save('song:'+s.id, s);
      }
      Promise.all(changed.map(s => Store.saveSong(s))).catch(err=>console.warn(err));
      closeActiveModal();
      state.checkedSongIds = [];
      state.listEditMode = false;
      render();
      showToast(`Songs copied to ${val}`);
    };
  }
  // (2026-07-13) instant batch folder assign & bg sync; prev: await loop freeze
  document.querySelectorAll('[data-batch-folder]').forEach(btn=>{
    btn.onclick = ()=>{
      const cat = btn.dataset.batchFolder;
      const songIds = (state.modal && state.modal.songIds) || [];
      const changed = [];
      for(const sid of songIds){
        const s = state.songs.find(item=>item.id===sid);
        if(s){
          if(!Array.isArray(s.categories)) s.categories = [];
          if(!s.categories.includes(cat)){
            s.categories.push(cat);
            changed.push(s);
          }
        }
      }
      for(const s of changed){
        LocalAdapter.save('song:'+s.id, s);
      }
      Promise.all(changed.map(s => Store.saveSong(s))).catch(err=>console.warn(err));
      closeActiveModal();
      state.checkedSongIds = [];
      state.listEditMode = false;
      render();
      showToast(`Songs copied to ${cat}`);
    };
  });
  // (2026-07-13) wire batch add songs to setlist; prev: none
  document.querySelectorAll('[data-batch-setlist]').forEach(btn=>{
    btn.onclick = async ()=>{
      const slId = btn.dataset.batchSetlist;
      const targetSl = state.setlists.find(s=>String(s.id)===String(slId));
      if(!targetSl) return;
      if(!Array.isArray(targetSl.items)) targetSl.items = [];
      const songIds = (state.modal && state.modal.songIds) || [];
      let added = 0;
      for(const sid of songIds){
        if(!targetSl.items.some(it=>it.type==='song' && it.songId===sid)){
          targetSl.items.push({ id: newSetlistItemId(), type: 'song', songId: sid });
          added++;
        }
      }
      targetSl.dateModified = Date.now();
      LocalAdapter.save('setlist:' + targetSl.id, targetSl);
      Store.saveSetlist(targetSl).catch(()=>{});
      closeActiveModal();
      state.checkedSongIds = [];
      state.listEditMode = false;
      render();
      showToast(`Added ${added} song(s) to "${targetSl.name}"`);
    };
  });
  // (2026-07-13) export setlist songs in expScopeBtn; prev: folder only
  const expScopeBtn = document.getElementById('btn-export-current-scope');
  if(expScopeBtn){
    expScopeBtn.onclick = ()=>{
      // (2026-07-13) string match setlist id in expScopeBtn; prev: s.id===filterId
      const activeSl = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
      const scope = activeSl ? activeSl.name : (state.filterCat || 'Folder');
      const songs = activeSl
        ? (activeSl.items || []).filter(it=>it.type==='song'&&it.songId).map(it=>state.songs.find(s=>s.id===it.songId)).filter(Boolean)
        : state.songs.filter(s=>(s.categories||[]).includes(scope));
      // (2026-07-13) export only selected folder/setlist metadata without other folders; prev: leaked all
      const expOpts = activeSl
        ? { allowedFolders: [], allowedSetlists: [activeSl.name] }
        : { allowedFolders: [scope], allowedSetlists: [] };
      const text = generateGSMA(songs, scope, expOpts);
      downloadGSMA(`${scope}.gsma`, text, `Exported ${songs.length} song(s)`);
      state.modal = null;
      render();
    };
  }
  const expAllBtn = document.getElementById('btn-export-all-songs');
  if(expAllBtn){
    expAllBtn.onclick = ()=>{
      const text = generateGSMA(state.songs, 'All Songs');
      downloadGSMA('Choir Book Pro - All Songs.gsma', text, `Exported all ${state.songs.length} song(s)`);
      state.modal = null;
      render();
    };
  }
  const modalCancelBtn = document.getElementById('modal-cancel');
  if(modalCancelBtn){
    modalCancelBtn.onclick = ()=>{ state.modal = null; render(); };
  }
  // (2026-07-13) safe song lookup in adjust handlers; prev: null.id TypeError
  const getAdjSong = ()=>{
    const id = state.modal?.id || state.currentId;
    return id ? state.songs.find(s=>s.id===id) : null;
  };
  const metroBtn = document.getElementById('btn-metro');
  if(metroBtn) metroBtn.onclick = ()=>{
    const song = getAdjSong();
    if(!song) return;
    const beatsPerBar = parseInt((song.timeSig||'4/4').split('/')[0]) || 4;
    state.metronomeOn ? stopMetronome() : startMetronome(song.tempo||90, beatsPerBar);
    renderViewer();
  };
  const adjEdit = document.getElementById('adj-edit');
  if(adjEdit) adjEdit.onclick = ()=>{ if(isPptOnlyUser()) return;
    const id = state.modal?.id || state.currentId;
    closeActiveModal();
    openEditor(id);
  };
  // (2026-07-13) instant optimistic viewer delete with cloud sync & Undo; prev: blocked behind 3 awaits
  const adjDelete = document.getElementById('adj-delete');
  if(adjDelete){
    adjDelete.onclick = ()=>{ if(isPptOnlyUser()) return;
      const song = getAdjSong();
      if(!song) return;
      if(isUndeletableDialogue(song)){
        showToast('Liturgical dialogues cannot be deleted');
        return;
      }
      const songSnapshot = JSON.parse(JSON.stringify(song));
      const targetId = songSnapshot.id;
      const songTitle = cleanSongTitleForDisplay(songSnapshot.title);
      closeActiveModal();
      showConfirmModal({
        title: 'Delete Song',
        message: `Move "${songTitle}" to trash?`,
        confirmText: 'Move to Trash',
        danger: true,
        onConfirm: async ()=>{
          stopAutoscroll();
          stopMetronome();
          if(!window._recentlyDeletedSongIds) window._recentlyDeletedSongIds = new Set();
          window._recentlyDeletedSongIds.add(String(targetId));
          state.songs = state.songs.filter(s => String(s.id) !== String(targetId));
          state.currentId = null;
          LocalAdapter.delete('song:' + targetId);
          state.view = 'list';
          render();
          let trashId = null;
          try{ trashId = await moveToTrash('song', songSnapshot); }catch(e){}
          try{ await markSongAsDeleted(songSnapshot); }catch(e){}
          try{ await Store.deleteSong(targetId); }catch(e){}
          showToast(`Moved "${songTitle}" to trash`, {
            undo: async ()=>{
              if(window._recentlyDeletedSongIds) window._recentlyDeletedSongIds.delete(String(targetId));
              if(trashId){ await restoreFromTrash(trashId); render(); }
            }
          });
        }
      });
    };
  }
  // (2026-07-13) wire display mode toggles in adjustments modal; prev: none
  const adjModeGroup = document.getElementById('adj-display-mode-group');
  if(adjModeGroup){
    adjModeGroup.querySelectorAll('.display-mode-btn').forEach(btn => {
      btn.onclick = (e)=>{
        e.preventDefault();
        // (2026-07-13) block chords display mode for allseasonschoir members; prev: allowed
        const mode = (isPptOnlyUser() && btn.dataset.mode === 'chords') ? 'lyrics' : btn.dataset.mode;
        const song = getAdjSong();
        if(!song || !mode) return;
        if(mode === 'ppt'){
          state.pptReturnMode = state.viewerDisplayMode === 'lyrics' ? 'lyrics' : 'chords';
          state.viewerDisplayMode = 'ppt';
          // (2026-07-13) open PPT with saved per-device lines; prev: forced 2L
          state.pptLinesPerSlide = getSongPptLines(song);
          // (2026-07-13) reset PPT slide to 0 when stale (>6h or new day); prev: permanent last slide
          state.pptSlideIndex = getFreshPptSlideIndex(song);
          stopAutoscroll();
          // (2026-07-13) open PPT instantly without modal transition; prev: closeActiveModal
          state.modal = null;
          renderViewer();
          return;
        }
        state.viewerDisplayMode = mode;
        adjModeGroup.querySelectorAll('.display-mode-btn').forEach(b => {
          b.classList.toggle('is-active', b.dataset.mode === mode);
        });
        const chartWrap = document.getElementById('chart-wrap');
        const prevTop = chartWrap ? chartWrap.scrollTop : 0;
        const activeSize = getActiveViewerFontSize(song);
        if(chartWrap) chartWrap.style.fontSize = activeSize + 'px';
        const zoomLbl = document.getElementById('adj-zoom-up')?.closest('.field')?.querySelector('label');
        if(zoomLbl) zoomLbl.textContent = `Text size (${activeSize}px)`;
        const chartContent = document.getElementById('chart-scroll-content');
        if(chartContent) chartContent.innerHTML = renderSongSheetContent(song, false);
        if(chartWrap && prevTop > 0) chartWrap.scrollTop = prevTop;
      };
    });
  }
  // (2026-07-13) instant transpose without modal reload; prev: awaited save & render
  let saveAdjSongDebounce = null;
  const scheduleSaveAdjSong = (song)=>{
    clearTimeout(saveAdjSongDebounce);
    saveAdjSongDebounce = setTimeout(()=>{ Store.saveSong(song).catch(()=>{}); }, 300);
  };
  const updateTransposeUi = (song)=>{
    const offset = song.transposeOffset || 0;
    const deltaEl = document.querySelector('.transpose-readout .transpose-delta');
    const keyEl = document.querySelector('.transpose-readout .transpose-key');
    if(deltaEl) deltaEl.textContent = offset === 0 ? '\u00b10' : (offset > 0 ? '+' : '') + offset;
    if(keyEl) keyEl.textContent = transposeKeyLabel(getEffectiveSongKey(song), offset) || '—';
    const chartWrap = document.getElementById('chart-wrap');
    const prevTop = chartWrap ? chartWrap.scrollTop : 0;
    const chartContent = document.getElementById('chart-scroll-content');
    if(chartContent) chartContent.innerHTML = renderSongSheetContent(song, false);
    if(chartWrap && prevTop > 0) chartWrap.scrollTop = prevTop;
    const cpPads = document.getElementById('chord-player-pads');
    if(cpPads){
      cpPads.innerHTML = renderChordPlayerPadsHtml(song);
      if(typeof window._wireChordPlayerPads === 'function') window._wireChordPlayerPads();
    }
    if(typeof window._wireChartChordClicks === 'function') window._wireChartChordClicks();
    if(typeof window._syncChordFollowUi === 'function') window._syncChordFollowUi();
    scheduleSaveAdjSong(song);
  };
  const handleTransposeChange = (delta, isReset = false)=>{
    const song = getAdjSong();
    if(!song) return;
    song.transposeOffset = isReset ? 0 : (song.transposeOffset || 0) + delta;
    const idx = state.songs.findIndex(s=>s.id===song.id);
    if(idx >= 0) state.songs[idx] = song;
    updateTransposeUi(song);
  };
  const adjDown = document.getElementById('adj-down');
  if(adjDown) adjDown.onclick = (e)=>{ e.preventDefault(); handleTransposeChange(-1); };
  const adjUp = document.getElementById('adj-up');
  if(adjUp) adjUp.onclick = (e)=>{ e.preventDefault(); handleTransposeChange(1); };
  const adjReset = document.getElementById('adj-reset');
  if(adjReset) adjReset.onclick = (e)=>{ e.preventDefault(); handleTransposeChange(0, true); };

  // (2026-07-13) update active mode font size independently; prev: shared size
  const updateZoomUi = (song)=>{
    const size = getActiveViewerFontSize(song);
    const chartWrap = document.getElementById('chart-wrap');
    if(chartWrap) chartWrap.style.fontSize = size + 'px';
    const zoomField = document.getElementById('adj-zoom-up')?.closest('.field');
    const zoomLabel = zoomField ? zoomField.querySelector('label') : null;
    if(zoomLabel) zoomLabel.textContent = `Text size (${size}px)`;
    scheduleSaveAdjSong(song);
  };
  const adjZoomUp = document.getElementById('adj-zoom-up');
  if(adjZoomUp) adjZoomUp.onclick = (e)=>{
    e.preventDefault();
    const song = getAdjSong();
    if(!song) return;
    setActiveViewerFontSize(song, Math.min(36, getActiveViewerFontSize(song)+2));
    const idx = state.songs.findIndex(s=>s.id===song.id);
    if(idx>=0) state.songs[idx] = song;
    updateZoomUi(song);
  };
  const adjZoomDown = document.getElementById('adj-zoom-down');
  if(adjZoomDown) adjZoomDown.onclick = (e)=>{
    e.preventDefault();
    const song = getAdjSong();
    if(!song) return;
    setActiveViewerFontSize(song, Math.max(10, getActiveViewerFontSize(song)-2));
    const idx = state.songs.findIndex(s=>s.id===song.id);
    if(idx>=0) state.songs[idx] = song;
    updateZoomUi(song);
  };
  const adjSpeedSlider = document.getElementById('adj-speed-slider');
  if(adjSpeedSlider){
    // (2026-07-13) sync per-song speed with setSongScrollSpeed; prev: un-debounced
    adjSpeedSlider.oninput = (e)=>{
      const s = getAdjSong();
      if(!s) return;
      setSongScrollSpeed(s, parseInt(e.target.value, 10) || 30);
    };
    adjSpeedSlider.onchange = (e)=>{
      const s = getAdjSong();
      if(!s) return;
      setSongScrollSpeed(s, parseInt(e.target.value, 10) || 30, true);
    };
  }

  // ---- new-setlist ----
  const slTypeTemplate = document.getElementById('new-sl-type-template');
  const slTypeDated = document.getElementById('new-sl-type-dated');
  if(slTypeTemplate && slTypeDated){
    const dateWrap = document.getElementById('new-sl-date-wrap');
    slTypeTemplate.onclick = ()=>{
      slTypeTemplate.classList.add('selected'); slTypeDated.classList.remove('selected');
      dateWrap.style.display = 'none';
    };
    slTypeDated.onclick = ()=>{
      slTypeDated.classList.add('selected'); slTypeTemplate.classList.remove('selected');
      dateWrap.style.display = 'block';
    };
  }
  const newSlCancel = document.getElementById('new-sl-cancel');
  if(newSlCancel) newSlCancel.onclick = ()=>{ state.modal=null; render(); };
  const newSlCreate = document.getElementById('new-sl-create');
  if(newSlCreate) newSlCreate.onclick = async ()=>{
    const name = document.getElementById('new-sl-name').value.trim();
    if(!name){ showToast('Please enter a name.'); return; }
    const isTemplate = document.getElementById('new-sl-type-dated').classList.contains('selected') ? false : true;
    const date = isTemplate ? null : (document.getElementById('new-sl-date').value || null);
    const sl = { id: uid(), name, isTemplate, date, basedOnTemplateId: null, items: [], dateCreated: Date.now(), dateModified: Date.now() };
    await Store.saveSetlist(sl);
    state.setlists.push(sl);
    state.modal = null;
    state.currentSetlistId = sl.id;
    state.view = 'setlist-editor';
    render();
  };

  // ---- rename-setlist (with color palette & duplicate) ----
  const renameSlCancel = document.getElementById('rename-sl-cancel');
  if(renameSlCancel) renameSlCancel.onclick = ()=>{ state.modal=null; render(); };
  // (2026-07-13) wire setlist color swatches & duplicate action; prev: rename only
  document.querySelectorAll('[data-edit-sl-color]').forEach(btn => {
    btn.onclick = ()=>{
      const sl = state.setlists.find(s=>s.id===state.modal.id);
      if(!sl) return;
      sl.color = btn.dataset.editSlColor;
      LocalAdapter.save('setlist:' + sl.id, sl);
      Store.saveSetlist(sl).catch(err=>console.warn(err));
      render();
    };
  });
  const dupSlBtn = document.getElementById('btn-duplicate-setlist');
  if(dupSlBtn) dupSlBtn.onclick = ()=>{
    const sl = state.setlists.find(s=>s.id===state.modal.id);
    if(!sl) return;
    const copySl = {
      ...sl,
      id: 'sl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name: sl.name + ' (Copy)',
      items: Array.isArray(sl.items) ? sl.items.map(it => ({ ...it })) : [],
      updatedAt: Date.now()
    };
    state.setlists.push(copySl);
    LocalAdapter.save('setlist:' + copySl.id, copySl);
    Store.saveSetlist(copySl).catch(err=>console.warn(err));
    state.modal = null;
    render();
    showToast(`Duplicated setlist "${sl.name}"`);
  };
  const renameSlSave = document.getElementById('rename-sl-save');
  if(renameSlSave) renameSlSave.onclick = async ()=>{
    const sl = state.setlists.find(s=>s.id===state.modal.id);
    const val = document.getElementById('rename-sl-input').value.trim();
    if(sl && val){ sl.name = val; LocalAdapter.save('setlist:'+sl.id, sl); await Store.saveSetlist(sl); }
    state.modal = null; render();
  };

  // ---- add-section ----
  document.querySelectorAll('[data-quick-section]').forEach(el=>{
    el.onclick = async ()=>{
      const sl = state.setlists.find(s=>s.id===state.modal.setlistId);
      sl.items.push({ type:'section', id: newSetlistItemId(), label: el.dataset.quickSection });
      await Store.saveSetlist(sl);
      state.modal = null; render();
    };
  });
  const addSectionCancel = document.getElementById('add-section-cancel');
  if(addSectionCancel) addSectionCancel.onclick = ()=>{ state.modal=null; render(); };
  const addSectionSave = document.getElementById('add-section-save');
  if(addSectionSave) addSectionSave.onclick = async ()=>{
    const val = document.getElementById('new-section-input').value.trim();
    if(!val) return;
    const sl = state.setlists.find(s=>s.id===state.modal.setlistId);
    sl.items.push({ type:'section', id: newSetlistItemId(), label: val });
    await Store.saveSetlist(sl);
    state.modal = null; render();
  };

  // ---- rename-section ----
  const renameSectionCancel = document.getElementById('rename-section-cancel');
  if(renameSectionCancel) renameSectionCancel.onclick = ()=>{ state.modal=null; render(); };
  const renameSectionSave = document.getElementById('rename-section-save');
  if(renameSectionSave) renameSectionSave.onclick = async ()=>{
    const sl = state.setlists.find(s=>s.id===state.modal.setlistId);
    const val = document.getElementById('rename-section-input').value.trim();
    if(sl && val){ sl.items[state.modal.itemIdx].label = val; await Store.saveSetlist(sl); }
    state.modal = null; render();
  };

  // (2026-07-13) wire folder chips, check toggling & done button; prev: single tap
  const pickSongSearch = document.getElementById('pick-song-search');
  if(pickSongSearch){
    pickSongSearch.oninput = (e)=>{
      state.modal.search = e.target.value;
      render();
      const nextInput = document.getElementById('pick-song-search');
      if(nextInput){
        nextInput.focus();
        nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
      }
    };
  }
  document.querySelectorAll('[data-picker-cat]').forEach(el=>{
    el.onclick = ()=>{
      state.modal.folder = el.dataset.pickerCat;
      render();
    };
  });
  document.querySelectorAll('[data-pick-song]').forEach(el=>{
    el.onclick = async ()=>{
      const sl = state.setlists.find(s=>s.id===state.modal.setlistId);
      if(!sl) return;
      const songId = el.dataset.pickSong;
      const idx = sl.items.findIndex(it=>it.type==='song' && it.songId === songId);
      const checkBtn = el.querySelector('.song-check-btn');
      if(idx >= 0){
        sl.items.splice(idx, 1);
        el.classList.remove('is-checked');
        if(checkBtn){
          checkBtn.classList.remove('checked');
          checkBtn.innerHTML = '';
        }
      } else {
        sl.items.push({ type:'song', id: newSetlistItemId(), songId });
        el.classList.add('is-checked');
        if(checkBtn){
          checkBtn.classList.add('checked');
          checkBtn.innerHTML = iconCheck();
        }
      }
      try{ LocalAdapter.set('setlist:'+sl.id, JSON.stringify(sl)); }catch(e){}
      Store.saveSetlist(sl).catch(()=>{});
    };
  });
  const pickSongDone = document.getElementById('pick-song-done');
  if(pickSongDone) pickSongDone.onclick = ()=>{ state.modal = null; render(); };
  const pickSongClose = document.getElementById('pick-song-close');
  if(pickSongClose) pickSongClose.onclick = ()=>{ state.modal = null; render(); };

  // ---- duplicate-setlist (template -> dated plan) ----
  const dupSlCancel = document.getElementById('dup-sl-cancel');
  if(dupSlCancel) dupSlCancel.onclick = ()=>{ state.modal=null; render(); };
  const dupSlCreate = document.getElementById('dup-sl-create');
  if(dupSlCreate) dupSlCreate.onclick = async ()=>{
    const template = state.setlists.find(s=>s.id===state.modal.id);
    const name = document.getElementById('dup-sl-name').value.trim() || template.name;
    const date = document.getElementById('dup-sl-date').value || null;
    const copy = {
      id: uid(), name, isTemplate: false, date, basedOnTemplateId: template.id,
      items: template.items.map(it=>({...it, id: newSetlistItemId()})),
      dateCreated: Date.now(), dateModified: Date.now()
    };
    await Store.saveSetlist(copy);
    state.setlists.push(copy);
    state.modal = null;
    state.currentSetlistId = copy.id;
    state.view = 'setlist-editor';
    render();
  };

  // (edit-cue wired at top of wireModal for priority & reliability)

  // (2026-07-13) wire masspart picker for setlists & folders; prev: folders only
  if(state.modal && state.modal.type === 'masspart-picker'){
    const closeBtn = document.getElementById('modal-x') || document.getElementById('mp-picker-close');
    if(closeBtn) closeBtn.onclick = ()=>{ closeActiveModal(); };
    const doneBtn = document.getElementById('mp-picker-done');
    if(doneBtn) doneBtn.onclick = ()=>{ closeActiveModal(); };

    const searchInput = document.getElementById('mp-picker-search');
    const wirePickerItems = ()=>{
      // (2026-07-13) string match setlist id in mass part picker; prev: s.id===filterId
    const activeSetlist = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
      const curFolder = activeSetlist ? activeSetlist.name : ((state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites') ? state.filterCat : null);
      const isSetlistContainer = !!activeSetlist;

      document.querySelectorAll('[data-mp-pick-song]').forEach(row => {
        row.onclick = (e)=>{
          if(e.target.closest('[data-mp-toggle-folder]')) return;
          const songId = row.dataset.mpPickSong;
          state.modal = null;
          openViewer(songId);
        };
      });
      // (2026-07-13) optimistic add & keep masspart-picker open; prev: closed modal
      document.querySelectorAll('[data-mp-toggle-folder]').forEach(btn => {
        btn.onclick = (e)=>{
          e.stopPropagation();
          e.preventDefault();
          const songId = btn.dataset.mpToggleFolder;
          const s = state.songs.find(item => item.id === songId);
          if(!s || !curFolder) return;
          let actionLabel = '';
          let inContainerNow = false;

          if(isSetlistContainer){
            if(!Array.isArray(activeSetlist.items)) activeSetlist.items = [];
            const idx = activeSetlist.items.findIndex(it => it.type === 'song' && it.songId === s.id);
            if(idx >= 0){
              activeSetlist.items.splice(idx, 1);
              actionLabel = `Removed ${cleanSongTitleForDisplay(s.title)} from ${activeSetlist.name}`;
              inContainerNow = false;
            } else {
              activeSetlist.items.push({ id: newSetlistItemId(), type: 'song', songId: s.id });
              actionLabel = `Added ${cleanSongTitleForDisplay(s.title)} to ${activeSetlist.name}`;
              inContainerNow = true;
            }
            activeSetlist.dateModified = Date.now();
            LocalAdapter.save('setlist:' + activeSetlist.id, activeSetlist);
            Store.saveSetlist(activeSetlist).catch(()=>{});
          } else {
            if(!Array.isArray(s.categories)) s.categories = [];
            const idx = s.categories.indexOf(curFolder);
            if(idx >= 0){
              s.categories.splice(idx, 1);
              actionLabel = `Removed ${cleanSongTitleForDisplay(s.title)} from ${curFolder}`;
              inContainerNow = false;
            } else {
              s.categories.push(curFolder);
              actionLabel = `Added ${cleanSongTitleForDisplay(s.title)} to ${curFolder}`;
              inContainerNow = true;
            }
            LocalAdapter.save('song:' + s.id, s);
            Store.saveSong(s).catch(()=>{});
          }

          // (2026-07-13) assign target mass part when song added; prev: folder only
          const targetMp = state.modal.massPart || '';
          if(targetMp && targetMp !== 'Other' && inContainerNow){
            if(!Array.isArray(s.massParts)) s.massParts = [];
            if(!s.massParts.includes(targetMp)){
              s.massParts.push(targetMp);
              LocalAdapter.save('song:' + s.id, s);
              Store.saveSong(s).catch(()=>{});
            }
          }

          btn.innerHTML = inContainerNow ? (isSetlistContainer ? '&#10003; In Setlist' : '&#10003; In Folder') : '+ Add';
          btn.style.background = inContainerNow ? 'var(--accent)' : 'rgba(255,255,255,0.08)';
          btn.style.color = inContainerNow ? '#0f1115' : 'var(--text)';
          btn.style.border = inContainerNow ? 'none' : '1px solid rgba(255,255,255,0.16)';
          showToast(actionLabel);

          // (2026-07-13) live update underlying list-wrap behind modal; prev: hidden until closed
          const listWrap = document.getElementById('list-wrap');
          if(listWrap){
            const prevScroll = listWrap.scrollTop;
            listWrap.innerHTML = buildSongListRowsHtml();
            listWrap.scrollTop = prevScroll;
            wireListWrapRows();
          }
        };
      });
    };

    // (2026-07-13) filter masspart-picker live by folder chip + search query; prev: search only
    const refreshMpPickerList = ()=>{
      const q = (state.modal.search || '').trim().toLowerCase();
      const selFolder = state.modal.folder || 'All';
      const targetMp = state.modal.massPart || 'Sanctus';
      const activeSetlist = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
      const curFolder = activeSetlist ? activeSetlist.name : ((state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites') ? state.filterCat : null);
      const isSetlistContainer = !!activeSetlist;
      const allMatching = state.songs.filter(s => !(s.id && String(s.id).startsWith('lit-')) && isSongMatchingMassPart(s, targetMp));
      const filtered = allMatching.filter(s => {
        if(selFolder === 'Favorites' && !s.favorite) return false;
        if(selFolder !== 'All' && selFolder !== 'Favorites' && !(s.categories || []).includes(selFolder)) return false;
        return !q || (s.title||'').toLowerCase().includes(q) || (s.artist||'').toLowerCase().includes(q) || (s.key||'').toLowerCase().includes(q);
      });
      const scrollEl = document.getElementById('mp-picker-songs-scroll');
      if(scrollEl){
        if(filtered.length === 0){
          scrollEl.innerHTML = `<div class="hint" style="padding:32px 12px;text-align:center;color:var(--text-dim);font-size:12.5px;">No ${escapeHtml(targetMp)} songs found${selFolder !== 'All' ? ' in ' + escapeHtml(selFolder) : ''}.</div>`;
        } else {
          scrollEl.innerHTML = filtered.map(s => {
            const isInFolder = isSetlistContainer
              ? (activeSetlist.items || []).some(it=>it.type==='song'&&it.songId===s.id)
              : (curFolder ? (s.categories || []).includes(curFolder) : false);
            const vf = getSongFlag(s);
            const sub = [s.artist, s.key ? `Key ${s.key}` : ''].filter(Boolean).join(' · ');
            const cats = (s.categories || []).filter(Boolean);
            return `
              <div class="picker-song-row" data-mp-pick-song="${s.id}" style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,0.03);cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background 0.15s ease;">
                ${vf ? `<span class="song-flag-pill" style="background-color:${vf.color};flex-shrink:0;"></span>` : ''}
                <div style="flex:1;min-width:0;">
                  <div style="font-weight:600;font-size:13.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cleanSongTitleForDisplay(s.title))}</div>
                  <div style="font-size:11px;color:var(--text-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(sub || 'No key info')}${cats.length > 0 ? ` · <span style="opacity:0.7;">[${escapeHtml(cats.join(', '))}]</span>` : ''}</div>
                </div>
                ${curFolder ? `
                  <button type="button" class="mp-picker-add-btn" data-mp-toggle-folder="${s.id}" style="min-height:28px;height:28px;padding:0 12px;font-size:11px;font-weight:700;border-radius:14px;cursor:pointer;flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;background:${isInFolder ? 'var(--accent)' : 'rgba(255,255,255,0.08)'};color:${isInFolder ? '#0f1115' : 'var(--text)'};border:${isInFolder ? 'none' : '1px solid rgba(255,255,255,0.16)'};">
                    ${isInFolder ? (isSetlistContainer ? '&#10003; In Setlist' : '&#10003; In Folder') : '+ Add'}
                  </button>
                ` : `<span class="side-count" style="flex-shrink:0;font-size:11.5px;color:var(--text-dim);">${escapeHtml(getEffectiveSongKey(s)||'—')}</span>`}
              </div>`;
          }).join('');
          wirePickerItems();
        }
      }
    };
    document.querySelectorAll('[data-mp-picker-folder]').forEach(chip => {
      chip.onclick = (e)=>{
        e.stopPropagation();
        const sel = chip.dataset.mpPickerFolder || 'All';
        state.modal.folder = sel;
        document.querySelectorAll('[data-mp-picker-folder]').forEach(c => {
          const cat = c.dataset.mpPickerFolder || 'All';
          const isAct = cat === sel;
          const ft = (cat === 'All' || cat === 'Favorites') ? { accent: 'var(--accent)', dim: 'var(--accent-dim)' } : getFolderTheme(cat);
          c.classList.toggle('active', isAct);
          c.style.background = isAct ? ft.dim : '';
          c.style.borderColor = isAct ? ft.accent : 'rgba(255,255,255,0.14)';
          c.style.color = isAct ? ft.accent : '';
        });
        refreshMpPickerList();
      };
    });
    if(searchInput){
      searchInput.oninput = (e)=>{
        state.modal.search = e.target.value;
        refreshMpPickerList();
        return;
        const q = (e.target.value || '').trim().toLowerCase();
        const targetMp = state.modal.massPart || 'Sanctus';
        const activeSetlist = state.filterSetlistId ? state.setlists.find(s=>String(s.id)===String(state.filterSetlistId)) : null;
        const curFolder = activeSetlist ? activeSetlist.name : ((state.filterCat && state.filterCat !== 'All' && state.filterCat !== 'Favorites') ? state.filterCat : null);
        const isSetlistContainer = !!activeSetlist;
        const allMatching = state.songs.filter(s => !(s.id && String(s.id).startsWith('lit-')) && isSongMatchingMassPart(s, targetMp));
        const filtered = allMatching.filter(s => !q || (s.title||'').toLowerCase().includes(q) || (s.artist||'').toLowerCase().includes(q) || (s.key||'').toLowerCase().includes(q));
        const scrollEl = document.getElementById('mp-picker-songs-scroll');
        if(scrollEl){
          if(filtered.length === 0){
            scrollEl.innerHTML = `<div class="hint" style="padding:32px 12px;text-align:center;color:var(--text-dim);font-size:12.5px;">No ${escapeHtml(targetMp)} songs found matching your search.</div>`;
          } else {
            scrollEl.innerHTML = filtered.map(s => {
              const isInFolder = isSetlistContainer
                ? (activeSetlist.items || []).some(it=>it.type==='song'&&it.songId===s.id)
                : (curFolder ? (s.categories || []).includes(curFolder) : false);
              const vf = getSongFlag(s);
              const sub = [s.artist, s.key ? `Key ${s.key}` : ''].filter(Boolean).join(' · ');
              const cats = (s.categories || []).filter(Boolean);
              return `
                <div class="picker-song-row" data-mp-pick-song="${s.id}" style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,0.03);cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background 0.15s ease;">
                  ${vf ? `<span class="song-flag-pill" style="background-color:${vf.color};flex-shrink:0;"></span>` : ''}
                  <div style="flex:1;min-width:0;">
                    <div style="font-weight:600;font-size:13.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                      ${escapeHtml(cleanSongTitleForDisplay(s.title))}
                    </div>
                    <div style="font-size:11px;color:var(--text-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                      ${escapeHtml(sub || 'No key info')}
                      ${cats.length > 0 ? ` · <span style="opacity:0.7;">[${escapeHtml(cats.join(', '))}]</span>` : ''}
                    </div>
                  </div>
                  ${curFolder ? `
                    <button type="button" class="mp-picker-add-btn" data-mp-toggle-folder="${s.id}" style="min-height:28px;height:28px;padding:0 12px;font-size:11px;font-weight:700;border-radius:14px;cursor:pointer;flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;background:${isInFolder ? 'var(--accent)' : 'rgba(255,255,255,0.08)'};color:${isInFolder ? '#0f1115' : 'var(--text)'};border:${isInFolder ? 'none' : '1px solid rgba(255,255,255,0.16)'};">
                      ${isInFolder ? (isSetlistContainer ? '&#10003; In Setlist' : '&#10003; In Folder') : '+ Add'}
                    </button>
                  ` : `
                    <span class="side-count" style="flex-shrink:0;font-size:11.5px;color:var(--text-dim);">${escapeHtml(getEffectiveSongKey(s)||'—')}</span>
                  `}
                </div>`;
            }).join('');
            wirePickerItems();
          }
        }
      };
    }
    wirePickerItems();
  }
  // (2026-07-13) wire change password modal save action; prev: none
  if(state.modal && state.modal.type === 'change-password'){
    const saveBtn = document.getElementById('modal-pass-save');
    const cancelBtn = document.getElementById('modal-pass-cancel');
    const newPassInp = document.getElementById('modal-new-password');
    const passErr = document.getElementById('modal-pass-error');
    if(cancelBtn) cancelBtn.onclick = closeActiveModal;
    if(saveBtn && newPassInp){
      saveBtn.onclick = async ()=>{
        const pass = newPassInp.value.trim();
        if(!pass || pass.length < 6){
          if(passErr){ passErr.textContent = 'Password must be at least 6 characters.'; passErr.style.display = 'block'; }
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
        const userEmail = (firebaseUser && firebaseUser.email) ? firebaseUser.email.toLowerCase().trim() : 'johnpaulinso123@gmail.com';
        try{ localStorage.setItem('cbp_user_password_' + userEmail, pass); }catch(e){}
        if(FIREBASE_READY && firebase.auth && firebase.auth().currentUser){
          try{
            await firebase.auth().currentUser.updatePassword(pass);
          }catch(err){
            try{
              await firebase.auth().signInWithEmailAndPassword(userEmail, pass).catch(()=>{
                firebase.auth().createUserWithEmailAndPassword(userEmail, pass).catch(()=>{});
              });
            }catch(e){}
          }
        }
        closeActiveModal();
        showToast('Password updated successfully!');
      };
    }
  }
}

// (2026-07-13) delicate outline star with refined stroke; prev: stroke 2
function iconStar(filled){
  if(filled) return `<svg viewBox="0 0 24 24" width="16" height="16" fill="var(--chord)" stroke="var(--chord)" stroke-width="1.6" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--text-dim)" stroke-width="1.6" stroke-linejoin="round" opacity="0.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
}
// (2026-07-13) add iconUndo and iconRedo SVG functions; prev: none
function iconUndo(){ return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>`; }
function iconRedo(){ return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"/></svg>`; }
function iconMusic(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`; }
// (2026-07-13) piano keyboard icon for header toggle; prev: none
function iconPiano(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V5h14v14zM7 6h2v8H7zm4 0h2v8h-2zm4 0h2v8h-2z"/></svg>`; }
function iconImport(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`; }
// (2026-07-13) export arrow icon; prev: none
function iconExport(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`; }
function iconCross(){ return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`; }
function iconSpeedArrows(){ return `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 4l-5 6h10l-5-6zm0 16l5-6H7l5 6z"/></svg>`; }
function iconSetlist(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`; }
function iconArrowUp(){ return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`; }
function iconArrowDown(){ return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>`; }
function iconCopy(){ return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`; }
function iconBack(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
function iconEdit(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
// (2026-07-13) add iconEye and iconEyeOff for visibility toggle; prev: none
function iconEye(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`; }
function iconEyeOff(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`; }
// (2026-07-13) add width/height to iconFolder svg; prev: missing sizing
function iconFolder(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/></svg>`; }
// (2026-07-13) fixed width/height for iconClose svg; prev: unconstrained
function iconClose(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`; }
function iconPlay(){ return `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`; }
function iconMetro(){ return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M12 2l6 20H6L12 2z" stroke="currentColor" stroke-width="2"/><path d="M12 10l2 12" stroke="currentColor" stroke-width="2"/></svg>`; }
function iconMenu(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`; }
function iconTrash(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0l-1 14a2 2 0 01-2 2H7a2 2 0 01-2-2L4 6h16z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
function iconDots(){ return `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`; }
function iconRestart(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M3 12a9 9 0 1 0 3-6.7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 4v5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
function iconPause(){ return `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`; }
function iconChevronUp(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M6 15l6-6 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
function iconChevronDown(){ return `<svg viewBox="0 0 24 24" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
// (2026-07-13) add check, drag-bars, palette, cross & people svg icons; prev: chevrons only
function iconCheck(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`; }
function iconCheckSmall(){ return `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`; }
function iconDragBars(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>`; }
// (2026-07-13) add search icon; prev: none
function iconSearch(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`; }
function iconPalette(){ return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.12a1.64 1.64 0 0 1 1.67-1.67h1.99c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/></svg>`; }
function iconPriestCross(){ return `<svg class="badge-svg" viewBox="0 0 16 16" width="11" height="11" fill="currentColor"><path d="M6.8 1h2.4v4h3.8v2.4H9.2v7.6H6.8V7.4H3V5h3.8V1z"/></svg>`; }
function iconPeopleGroup(){ return `<svg class="badge-svg" viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M5.5 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm5.5-.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5.5 8.5C2.8 8.5 1 9.9 1 11.8V13h9v-1.2c0-1.9-1.8-3.3-4.5-3.3zm5.5.5c-.5 0-1 .1-1.5.2.9.7 1.5 1.6 1.5 2.6V13h4v-1c0-1.6-1.5-3-4-3z"/></svg>`; }
function iconCueHide(){ return `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>`; }
function iconCueShow(){ return `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`; }
function iconChevronLeft(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
function iconChevronRight(){ return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
function iconBigTriangleUp(){ return `<svg viewBox="0 0 60 40" width="60" height="40"><path d="M30 4 L54 34 L6 34 Z" fill="currentColor"/></svg>`; }
function iconBigTriangleDown(){ return `<svg viewBox="0 0 60 40" width="60" height="40"><path d="M30 36 L6 6 L54 6 Z" fill="currentColor"/></svg>`; }

/* ============================================================
   SERVICE WORKER (offline shell caching for fast loads)
   ============================================================ */
// (2026-07-13) purge legacy sw caches & update service workers; prev: register only
if('caches' in window){
  caches.keys().then(keys=>{
    keys.filter(k=>k!=='songbook-shell-v31').forEach(k=>caches.delete(k));
  }).catch(()=>{});
}
// (2026-07-13) disable SW inside native APK (prevents stale updates) & auto-reload web SW; prev: SW cached APK
if('serviceWorker' in navigator){
  const isNativeApk = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  window.addEventListener('load', ()=>{
    if(isNativeApk){
      navigator.serviceWorker.getRegistrations().then(regs=>{
        const hadRegs = regs && regs.length > 0;
        Promise.all((regs || []).map(r => r.unregister())).then(()=>{
          if(window.caches && caches.keys){
            caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))).finally(()=>{
              if(hadRegs && !sessionStorage.getItem('cbp_sw_purged')){
                sessionStorage.setItem('cbp_sw_purged', '1');
                window.location.reload();
              }
            }).catch(()=>{});
          } else if(hadRegs && !sessionStorage.getItem('cbp_sw_purged')){
            sessionStorage.setItem('cbp_sw_purged', '1');
            window.location.reload();
          }
        });
      }).catch(()=>{});
      return;
    }
    // (2026-07-13) only reload on SW upgrade, never on first Incognito claim; prev: reloaded on first load
    const hadSwController = !!navigator.serviceWorker.controller;
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', ()=>{
      if(!hadSwController || swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.getRegistrations().then(regs=>{
      regs.forEach(r=>r.update());
    }).catch(()=>{});
    navigator.serviceWorker.register('./sw.js').catch(()=>{
      navigator.serviceWorker.register('./js/sw.js').catch(()=>{});
    });
  });
}

// (2026-07-13) skip first snapshot & compare data before render; prev: echo sync
let unsubscribeSnapshot = null;
function subscribeRealtimeSync(){
  if(!FIREBASE_READY || !firebaseUser) return;
  if(unsubscribeSnapshot){ unsubscribeSnapshot(); unsubscribeSnapshot = null; }
  // (2026-07-13) apply first snapshot diff instead of dropping it so remote edits sync live; prev: skipped first snap
  try{
    if(!firebase.auth || !firebase.auth().currentUser) return;
    const canonicalDocId = getCanonicalUserDocId(firebaseUser);
    unsubscribeSnapshot = firebase.firestore().collection('users').doc(canonicalDocId).collection('data')
      .onSnapshot({ includeMetadataChanges: false }, (snap) => {
        // (2026-07-13) check pendingWrites per-doc & trust server snapshots across clock skew; prev: dropped whole snap
        const isServerSnap = !(snap.metadata && snap.metadata.fromCache);
        let changed = false;
        let activeSongUpdated = false;
        snap.docChanges().forEach((change) => {
          if(change.doc.metadata && change.doc.metadata.hasPendingWrites) return;
          const docId = change.doc.id;
          if(change.type === 'removed'){
            LocalAdapter.delete(docId);
            if(docId.startsWith('song:')){
              const id = docId.replace('song:', '');
              state.songs = state.songs.filter(s=>s.id!==id);
              changed = true;
            } else if(docId.startsWith('setlist:')){
              const id = docId.replace('setlist:', '');
              state.setlists = state.setlists.filter(s=>s.id!==id);
              changed = true;
            }
          } else {
            const val = change.doc.data().value;
            if(getOfflineDirtyMap()[docId]) return;
            const prevLocal = localStorage.getItem(docId);
            if(prevLocal === val && !isServerSnap) return;
            LocalAdapter.set(docId, val);
            if(docId.startsWith('song:')){
              try{
                const s = normalizeSong(JSON.parse(val));
                // (2026-07-13) ignore stale snapshot for a locally deleted song; prev: resurrected deleted song
                if(window._recentlyDeletedSongIds && window._recentlyDeletedSongIds.has(String(s.id))) return;
                const idx = state.songs.findIndex(item=>item.id===s.id);
                if(idx >= 0){
                  const curStr = JSON.stringify(state.songs[idx]);
                  const nextStr = JSON.stringify(s);
                  if(curStr !== nextStr && (isServerSnap || (s.updatedAt || 0) >= (state.songs[idx].updatedAt || 0))){
                    state.songs[idx] = s;
                    changed = true;
                    if(state.currentId && String(state.currentId) === String(s.id)) activeSongUpdated = true;
                  }
                } else {
                  state.songs.push(s);
                  changed = true;
                }
                state.songs = dedupeSongsArray(state.songs);
              }catch(e){}
            } else if(docId.startsWith('setlist:')){
              if(isPptOnlyUser()) return;
              try{
                const sl = normalizeSetlist(JSON.parse(val));
                const idx = state.setlists.findIndex(item=>item.id===sl.id);
                if(idx >= 0) state.setlists[idx] = sl;
                else state.setlists.push(sl);
                changed = true;
              }catch(e){}
            } else if(docId === 'meta:categories'){
              try{ state.categories = JSON.parse(val); changed = true; }catch(e){}
            } else if(docId === 'meta:massparts'){
              try{ state.massParts = JSON.parse(val); changed = true; }catch(e){}
            } else if(docId === 'meta:pptLogos'){
              try{
                const pl = JSON.parse(change.doc.data().value);
                if(pl && typeof pl === 'object'){
                  state.pptLogos = normalizePptLogosState(pl);
                  LocalAdapter.set('meta:pptLogos', JSON.stringify(state.pptLogos));
                  changed = true;
                }
              }catch(e){}
            } else if(docId === 'meta:folderColors'){
              try{ state.folderColors = JSON.parse(val) || {}; applyFolderTheme(state.filterCat); changed = true; }catch(e){}
            } else if(docId === 'meta:cueChordsV2' || docId === 'meta:cueChords'){
              try{ state.cueChords = JSON.parse(val) || {}; changed = true; }catch(e){}
            // (2026-07-13) realtime snapshot sync for customCues; prev: none
            } else if(docId === 'meta:customCues'){
              try{ state.customCues = JSON.parse(val) || {}; changed = true; }catch(e){}
            } else if(docId === 'meta:personalCategories'){
              try{ state.personalCategories = JSON.parse(val) || []; changed = true; }catch(e){}
            } else if(docId === 'meta:personalArtists'){
              try{ state.savedPersonalArtists = JSON.parse(val) || []; changed = true; }catch(e){}
            }
          }
        });
        // (2026-07-13) dismiss skeleton preloader on snapshot reception; prev: render
        if(state.loading && state.songs && state.songs.length > 0){
          state.loading = false;
        }
        // (2026-07-13) live-refresh active song in Chords/Lyrics/PPT when edited on another device; prev: skipped or stale
        if(changed && !state.modal && state.view !== 'editor'){
          if(state.view === 'viewer' && activeSongUpdated){
            Object.keys(pianoChordBufferCache).forEach(k => delete pianoChordBufferCache[k]);
            renderViewer();
          } else if(state.view === 'list' && !(document.activeElement && document.activeElement.id === 'search-input')){
            renderListView();
          } else if(state.view !== 'list'){
            render();
          }
        }
      }, (err) => { console.warn('Realtime snapshot notice:', err); });
    // (2026-07-13) pull latest cloud diffs when returning from another app/tab; prev: relied on socket only
    if(!window._cbpResumeSyncBound){
      window._cbpResumeSyncBound = true;
      let lastResumePull = 0;
      const pullOnResume = ()=>{
        if(document.hidden || state.view === 'editor') return;
        const now = Date.now();
        if(now - lastResumePull < 4000) return;
        lastResumePull = now;
        if(Store.mode === 'firebase' && typeof navigator !== 'undefined' && navigator.onLine !== false){
          flushOfflineDirtyQueue().catch(()=>{});
          loadAll().catch(()=>{});
        }
      };
      document.addEventListener('visibilitychange', pullOnResume);
      window.addEventListener('focus', pullOnResume);
    }
  }catch(e){ console.error('Snapshot error', e); }
}

// (2026-07-13) persistent auth & master email sync; prev: prompt login on start
(async function boot(){
  const cached = localStorage.getItem('cbp_user_session');
  const isAuth = localStorage.getItem('cbp_user_authenticated') === 'true';
  if(isAuth || cached){
    if(cached && !firebaseUser){
      try{ firebaseUser = JSON.parse(cached); }catch(e){}
    }
    syncPptOnlyBodyClass();
    state.view = 'list';
    state.loading = false;
  }
  if(FIREBASE_READY){
    if(isAuth || cached || state.songs.length > 0 || state.categories.length > 0 || firebase.auth().currentUser){
      state.view = 'list';
      state.loading = false;
      render();
    }
    try{ await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL); }catch(e){}
    try{ await firebase.auth().getRedirectResult(); }catch(e){}
    firebase.auth().onAuthStateChanged(async (user)=>{
      if(user){
        // (2026-07-13) preserve real auth uid for session; prev: hardcoded master
        const userEmail = (user.email || '').toLowerCase().trim();
        const isMaster = userEmail === 'johnpaulinso123@gmail.com' || userEmail === 'johnpaulinso2317@gmail.com';
        const isPptFlag = (function(){ try{ return localStorage.getItem('cbp_ppt_only_mode') === '1'; }catch(e){ return false; } })();
        // (2026-07-13) auto-link password raymundgoco strictly to gjohnraymundc's own UID; prev: override
        if(userEmail === 'gjohnraymundc@gmail.com'){
          try{
            const eCred = firebase.auth.EmailAuthProvider.credential('gjohnraymundc@gmail.com', 'raymundgoco');
            await user.linkWithCredential(eCred);
          }catch(e){}
          try{ await user.updatePassword('raymundgoco'); }catch(e){}
        }
        if(isMaster && !isPptFlag){
          publishMasterUidToCloud(user.uid);
          try{
            const eCred = firebase.auth.EmailAuthProvider.credential(userEmail, '@Jpinso2317');
            await user.linkWithCredential(eCred);
          }catch(e){}
          try{ await user.updatePassword('@Jpinso2317'); }catch(e){}
        }
        const sess = isPptFlag ? {
          uid: user.uid,
          firebaseUid: user.uid,
          email: 'allseasonschoir',
          displayName: 'All Seasons Choir',
          photoURL: '',
          role: 'ppt-only',
          isAnonymous: false
        } : {
          uid: user.uid,
          firebaseUid: user.uid,
          email: userEmail,
          displayName: user.displayName || (userEmail ? userEmail.split('@')[0] : 'Choir Member'),
          photoURL: user.photoURL || '',
          role: 'standard',
          isAnonymous: false
        };
        firebaseUser = sess;
        try{
          localStorage.setItem('cbp_user_authenticated', 'true');
          localStorage.setItem('cbp_user_session', JSON.stringify(sess));
          localStorage.removeItem('choirbook_offline_guest');
        }catch(e){}
        selectAdapter();
        subscribeRealtimeSync();
        state.view = 'list';
        // (2026-07-13) activate skeleton preloader on login transition; prev: false
        state.loading = (!state.songs || state.songs.length === 0);
        render();
        seedIfEmpty().catch(()=>{});
        loadAll().catch(()=>{});
      } else {
        if(unsubscribeSnapshot){ unsubscribeSnapshot(); unsubscribeSnapshot = null; }
        const cachedUser = localStorage.getItem('cbp_user_session');
        const authenticated = localStorage.getItem('cbp_user_authenticated') === 'true';
        if(authenticated || cachedUser || localStorage.getItem('choirbook_offline_guest') === 'true'){
          if(cachedUser && !firebaseUser){
            try{ firebaseUser = JSON.parse(cachedUser); }catch(e){}
          }
          // (2026-07-13) silently re-auth cached master/choir session so dirty edits flush; prev: stuck unauthed
          const cachedEm = (firebaseUser && firebaseUser.email ? firebaseUser.email : '').toLowerCase().trim();
          const isCachedMasterOrChoir = cachedEm === 'johnpaulinso123@gmail.com' || cachedEm === 'allseasonschoir';
          if(isCachedMasterOrChoir && !window._cbpSilentReauthTried && (typeof navigator === 'undefined' || navigator.onLine !== false)){
            window._cbpSilentReauthTried = true;
            firebase.auth().signInWithEmailAndPassword('johnpaulinso123@gmail.com', '@Jpinso2317').catch(()=>{});
          }
          selectAdapter();
          subscribeRealtimeSync();
          state.view = 'list';
          // (2026-07-13) activate skeleton preloader if songs pending; prev: false
          state.loading = (!state.songs || state.songs.length === 0);
          render();
          seedIfEmpty().catch(()=>{});
          loadAll().catch(()=>{});
          return;
        }
        state.view = 'auth';
        state.loading = false;
        render();
      }
    });
  } else {
    state.loading = false;
    render();
    seedIfEmpty().catch(()=>{});
    loadAll().catch(()=>{});
  }
})();

  // (2026-07-13) universal back dismisses overlays & songs; prev: closed app
  function handleUniversalBack(){
    try{
      if(state.modal || document.querySelector('.modal-backdrop, .modal, #modal-bg, .custom-modal-backdrop')){
        closeActiveModal();
        return true;
      }
      const openSelect = document.querySelector('[data-custom-select].open');
      if(openSelect){
        openSelect.classList.remove('open');
        openSelect.querySelector('.custom-select-trigger')?.setAttribute('aria-expanded', 'false');
        return true;
      }
      if(state.profileMenuOpen){
        state.profileMenuOpen = false;
        renderListView();
        return true;
      }
      // (2026-07-13) only dismiss drawer backdrop on back; prev: matched docked
      if(state.sidebarOpen || document.querySelector('.sidebar.open, .sidebar-backdrop.active')){
        closeSidebar();
        return true;
      }
      const speedSlider = document.getElementById('speed-slider-wrap');
      if(speedSlider && !speedSlider.classList.contains('hidden')){
        speedSlider.classList.add('hidden');
        return true;
      }
      if(state.view === 'viewer'){
        // (2026-07-13) exit PPT cleanly on Android back button; prev: skipped exitPpt
        if(state.viewerDisplayMode === 'ppt'){
          const pptExit = document.getElementById('ppt-exit-btn');
          if(pptExit){ pptExit.click(); return true; }
        }
        // (2026-07-13) use slide-right fade-out on universal back; prev: instant render
        if(typeof window.exitSongViewerAnimated === 'function'){
          window.exitSongViewerAnimated();
          return true;
        }
        stopAutoscroll();
        stopMetronome();
        if(state.cameFromSetlistId){
          state.currentSetlistId = state.cameFromSetlistId;
          state.cameFromSetlistId = null;
          state.view = 'setlist-editor';
        } else {
          state.view = 'list';
        }
        render();
        return true;
      }
      // (2026-07-13) check unsaved changes on back in editor; prev: force closed
      if(state.view === 'editor'){
        if(typeof window.handleEditorCancel === 'function'){
          window.handleEditorCancel();
          return true;
        }
        closeEditorOverlay(()=>{
          state.view = state.editorCameFrom === 'viewer' ? 'viewer' : 'list';
          render();
        });
        return true;
      }
      if(state.view === 'settings'){
        state.view = 'list';
        render();
        return true;
      }
      if(state.view === 'folders'){
        state.view = 'list';
        render();
        return true;
      }
      if(state.view === 'setlist-editor'){
        state.view = 'setlists';
        state.currentSetlistId = null;
        render();
        return true;
      }
      if(state.view === 'setlists'){
        state.view = 'list';
        render();
        return true;
      }
      if(state.listEditMode){
        state.listEditMode = false;
        state.checkedSongIds = [];
        renderListView();
        return true;
      }
      // (2026-07-13) return from selected artist to Artists list on back; prev: none
      if(state.libraryMode === 'personal' && state.filterArtist){
        state.filterArtist = null;
        state.filterCat = 'Artists';
        renderListView();
        return true;
      }
      // (2026-07-13) reset setlist filter on back button; prev: none
      if(state.filterSetlistId){
        state.filterSetlistId = null;
        state.filterCat = 'All';
        renderListView();
        return true;
      }
      if(state.searchActive && state.search){
        state.search = '';
        state.searchActive = false;
        renderListView();
        return true;
      }
    }catch(err){
      return true;
    }
    return false;
  }
  // (2026-07-13) global .gsma/.gsm importer & Android Open-With handler; prev: sidebar only
  // (2026-07-13) block GSMA import for allseasonschoir members; prev: allowed
  window.importGsmaText = async function importGsmaText(text, sourceName){
    if(isPptOnlyUser()) return;
    let parsed;
    try{ parsed = parseGSMA(String(text || '')); }
    catch(err){ showToast('Could not read file — invalid .gsma / .gsm'); return; }
    const { songs: parsedSongs } = parsed;
    if(!parsedSongs || parsedSongs.length === 0){
      showToast('No songs found in ' + (sourceName || 'file') + '.');
      return;
    }
    showToast(`Importing ${parsedSongs.length} song(s) from "${sourceName || 'file'}"…`);
    let addedCount = 0;
    let updatedCount = 0;
    let categoriesChanged = false;
    let setlistsChanged = false;

    for(const draft of parsedSongs){
      for(const cat of (draft.categories || [])){
        if(cat && !state.categories.includes(cat)){
          state.categories.push(cat);
          categoriesChanged = true;
        }
      }
      let existing = (draft.importedGuid && state.songs.find(s=>s.importedGuid===draft.importedGuid)) ||
                     state.songs.find(s=>s.title.toLowerCase().trim() === draft.title.toLowerCase().trim());
      let targetSong = existing;

      if(existing){
        let modified = false;
        for(const mp of (draft.massParts || [])){
          if(!existing.massParts.includes(mp)){ existing.massParts.push(mp); modified = true; }
        }
        for(const cat of (draft.categories || [])){
          if(!existing.categories.includes(cat)){ existing.categories.push(cat); modified = true; }
        }
        // (2026-07-13) merge imported flag, speed & details on existing song; prev: folders only
        if(draft._hasCbpMeta){
          const mergeKeys = ['flag','artist','key','capo','tempo','timeSig','style','instrument','favorite','transposeOffset','viewerScrollSpeed','viewerScrollSpeeds','viewerAutoscrollByDevice','scrollDelay','viewerFontSize','viewerFontSizes','introMelody','introMelodyCollapsed','hideCueCard','pptZooms','pptAutoSpeeds','pptLinesPerSlide','pptLinesByDevice','pptSlideIndex','psalmLyrics','psalmSlots'];
          for(const k of mergeKeys){
            if(draft[k] !== undefined && JSON.stringify(existing[k]) !== JSON.stringify(draft[k])){
              existing[k] = draft[k];
              modified = true;
            }
          }
        } else {
          if(draft.flag !== undefined && existing.flag !== draft.flag){ existing.flag = draft.flag; modified = true; }
          if(draft.viewerScrollSpeed && draft.viewerScrollSpeed !== 30 && existing.viewerScrollSpeed !== draft.viewerScrollSpeed){ existing.viewerScrollSpeed = draft.viewerScrollSpeed; modified = true; }
        }
        if(autoAssignFoldersByTitle(existing, state.categories)) modified = true;
        if(modified){
          existing.dateModified = Date.now();
          LocalAdapter.save('song:'+existing.id, existing);
          await Store.saveSong(existing);
          updatedCount++;
        }
      } else {
        const cleanDraft = { ...draft };
        delete cleanDraft._hasCbpMeta;
        targetSong = { id: uid(), dateAdded: Date.now(), ...cleanDraft };
        autoAssignFoldersByTitle(targetSong, state.categories);
        await Store.saveSong(targetSong);
        state.songs.push(targetSong);
        addedCount++;
      }

      if(targetSong && Array.isArray(draft.importedSetlists) && draft.importedSetlists.length > 0){
        for(const slName of draft.importedSetlists){
          if(!slName) continue;
          let sl = state.setlists.find(s => s.name.toLowerCase() === slName.toLowerCase());
          if(!sl){
            sl = {
              id: uid(), name: slName, isTemplate: false, date: null, basedOnTemplateId: null,
              items: [], enabledInChips: true, dateCreated: Date.now(), dateModified: Date.now()
            };
            state.setlists.push(sl);
            setlistsChanged = true;
          }
          if(!Array.isArray(sl.items)) sl.items = [];
          if(!sl.items.some(it => it.type === 'song' && it.songId === targetSong.id)){
            sl.items.push({ id: newSetlistItemId(), type: 'song', songId: targetSong.id });
            sl.dateModified = Date.now();
            setlistsChanged = true;
          }
        }
      }
    }

    if(categoriesChanged) await Store.saveCategories(state.categories);
    if(setlistsChanged){
      for(const sl of state.setlists){
        LocalAdapter.save('setlist:' + sl.id, sl);
        await Store.saveSetlist(sl);
      }
    }

    const summary = `Imported ${addedCount} new song(s)${updatedCount>0?`, updated ${updatedCount}`:''}${sourceName ? ` from "${sourceName}"` : ''}`;
    showToast(summary, { duration: 4200 });
    render();
  };

  // (2026-07-13) block incoming native GSMA import for allseasonschoir; prev: allowed
  window.handleIncomingGsmaImport = async function handleIncomingGsmaImport(){
    if(isPptOnlyUser()) return;
    try{
      const cap = typeof window !== 'undefined' ? window.Capacitor : null;
      if(!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return;
      const gPlugin = (cap.Plugins && cap.Plugins.GoogleOneTap)
        || (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('GoogleOneTap') : null);
      if(!gPlugin || typeof gPlugin.consumePendingImportFile !== 'function') return;
      const res = await gPlugin.consumePendingImportFile();
      if(res && res.hasFile && res.content){
        await window.importGsmaText(res.content, res.filename || 'imported.gsma');
      }
    }catch(err){
      console.error('Incoming GSMA import check failed:', err);
    }
  };
  setTimeout(()=>{ if(typeof window.handleIncomingGsmaImport === 'function') window.handleIncomingGsmaImport(); }, 1600);

  window.handleUniversalBack = handleUniversalBack;
  window.addEventListener('popstate', ()=>{ handleUniversalBack(); });

  const NativeAppPlugin = (typeof window !== 'undefined' && window.Capacitor && typeof window.Capacitor.registerPlugin === 'function')
    ? window.Capacitor.registerPlugin('App')
    : (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins.App : null);

  if(NativeAppPlugin && typeof NativeAppPlugin.addListener === 'function'){
    try{
      NativeAppPlugin.addListener('backButton', ({canGoBack})=>{
        try{
          if(handleUniversalBack()) return;
          if(canGoBack){ window.history.back(); }
          else if(NativeAppPlugin.exitApp){ NativeAppPlugin.exitApp(); }
        }catch(err){}
      });
    }catch(e){}
  }

  document.addEventListener('backbutton', (e)=>{
    if(handleUniversalBack()){
      if(e && e.preventDefault) e.preventDefault();
      if(e && e.stopPropagation) e.stopPropagation();
    }
  });


// (2026-07-13) sync persistent sidebar on viewport change; prev: none
window.addEventListener('resize', ()=>{
  if(state.view === 'list'){
    if(isTabletOrDesktopHorizontal()){
      app.classList.add('has-docked-sidebar');
      if(state.sidebarCollapsed) app.classList.add('sidebar-collapsed');
      else app.classList.remove('sidebar-collapsed');
    } else {
      app.classList.remove('has-docked-sidebar', 'sidebar-collapsed');
    }
  }
});
window.addEventListener('orientationchange', ()=>{
  setTimeout(()=>{
    if(state.view === 'list'){
      if(isTabletOrDesktopHorizontal()){
        app.classList.add('has-docked-sidebar');
        if(state.sidebarCollapsed) app.classList.add('sidebar-collapsed');
        else app.classList.remove('sidebar-collapsed');
      } else {
        app.classList.remove('has-docked-sidebar', 'sidebar-collapsed');
      }
    }
  }, 100);
});

// (2026-07-13) capture pointerdown to unlock audio context; prev: staff only
document.addEventListener('pointerdown', (e)=>{
  if(e.target.closest('.staff-play-btn, [data-staff-note], .piano-key, .sticky-piano-key')){
    try{
      if(!pianoAudioCtx || pianoAudioCtx.state === 'closed'){
        pianoAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        pianoMasterBus = null;
      }
      if(pianoAudioCtx.state === 'suspended') pianoAudioCtx.resume();
    }catch(err){}
  }
}, {capture: true, passive: true});

document.addEventListener('click', (e)=>{
  // (2026-07-13) dismiss open custom dropdowns on outside tap; prev: none
  if(!e.target.closest('[data-custom-select]')){
    document.querySelectorAll('[data-custom-select].open').forEach(c => {
      c.classList.remove('open');
      c.querySelector('.custom-select-trigger')?.setAttribute('aria-expanded', 'false');
    });
  }
  const btn = e.target.closest('.staff-play-btn');
  if(btn){
    e.preventDefault();
    e.stopPropagation();
    handleStaffPlayClick(btn);
    return;
  }
  const noteEl = e.target.closest('[data-staff-note]');
  if(noteEl){
    const raw = noteEl.dataset.staffNote || '';
    const semis = raw.split(',').map(s=>parseInt(s.trim(), 10)).filter(n=>!isNaN(n));
    semis.forEach(semi => playPianoNote(semi));
    return;
  }
  // (2026-07-13) wire chevron & header for intro melody accordion; prev: header only
  const toggleEl = e.target.closest('[data-toggle-intro-melody], .intro-melody-header, .intro-chevron-icon, .intro-melody-toggle');
  if(toggleEl){
    const box = toggleEl.closest('.intro-melody-box');
    if(!box) return;
    const songId = box.dataset.songId;
    const song = (state.songs && state.songs.find(s=>s.id===songId)) || (currentSong()?.id===songId ? currentSong() : null);
    const content = box.querySelector('.intro-melody-content');
    const chevron = box.querySelector('.intro-chevron-icon');
    const isNowCollapsed = !box.classList.contains('is-collapsed');
    box.classList.toggle('is-collapsed', isNowCollapsed);
    box.style.padding = isNowCollapsed ? '8px 14px' : '12px 14px';
    toggleEl.style.marginBottom = isNowCollapsed ? '0' : '10px';
    if(content) content.style.display = isNowCollapsed ? 'none' : 'block';
    if(chevron) chevron.style.transform = isNowCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)';
    let hint = toggleEl.querySelector('.intro-collapsed-hint');
    if(isNowCollapsed){
      if(!hint){
        hint = document.createElement('span');
        hint.className = 'intro-collapsed-hint';
        hint.style.cssText = 'font-size:10px;font-weight:600;color:var(--text-dim);letter-spacing:0.4px;text-transform:none;opacity:0.75;';
        hint.textContent = '(Tap to view)';
        const wrap = toggleEl.querySelector('.intro-melody-toggle') || toggleEl;
        wrap.appendChild(hint);
      }
    } else if(hint){
      hint.remove();
    }
    if(song){
      song.introMelodyCollapsed = isNowCollapsed;
      Store.saveSong(song).catch(()=>{});
    }
    return;
  }
});

// (2026-07-13) close main IIFE after global listeners; prev: premature close
})();
