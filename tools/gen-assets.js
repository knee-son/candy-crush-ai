#!/usr/bin/env node
// Generates the artwork listed in reference/assets/README.md with OpenAI's image API.
//
// The README is the only copy of the prompts: this script reads its tables, expands the
// <color> rows, joins each prompt with the style block and negative prompt, and calls the
// API. Files that already exist are skipped, so re-running fills gaps; delete a file to
// remake it. Afterwards it writes reference/assets/gallery.html for reviewing.
//
//   node tools/gen-assets.js --dry-run          list every job and its full prompt, no API calls
//   node tools/gen-assets.js                    generate everything that is missing
//   node tools/gen-assets.js --only candy-blue  only jobs whose file name contains this text
//   node tools/gen-assets.js --gallery          just rebuild the gallery
//
// Options: --model <id> (default gpt-image-1.5), --quality low|medium|high (default high),
//          --candidates <n> (versions of the first candy to choose from, default 4),
//          --concurrency <n> (default 3), --force (regenerate even if the file exists).
//
// The key comes from OPENAI_API_KEY, or from a gitignored .env.local file in the repo root.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(ROOT, 'reference', 'assets')
const README = path.join(DIR, 'README.md')
const LOG = path.join(DIR, 'generated.json')
const GALLERY = path.join(DIR, 'gallery.html')
const FIRST = 'candy-blue.png' // the style reference everything else is matched to

// ---------- options ----------

function parseArgs(argv) {
  const opts = {
    model: 'gpt-image-1.5', quality: 'high', candidates: 4, concurrency: 3,
    only: null, dryRun: false, force: false, galleryOnly: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--model') opts.model = next()
    else if (a === '--quality') opts.quality = next()
    else if (a === '--candidates') opts.candidates = Math.max(1, Number(next()))
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Number(next()))
    else if (a === '--only') opts.only = next()
    else if (a === '--dry-run') opts.dryRun = true
    else if (a === '--force') opts.force = true
    else if (a === '--gallery' || a === '--sheet') opts.galleryOnly = true
    else if (a === '--help' || a === '-h') {
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
      process.exit(0)
    } else throw new Error(`unknown option ${a} (try --help)`)
  }
  return opts
}

// ---------- README parsing ----------

// Silhouette words for "[shape]" in the special-candy prompts. Colour words and hex
// values are read from the candy table; only the short shape name lives here.
const SHAPES = {
  blue: 'round sphere-shaped',
  orange: 'tall egg-shaped',
  green: 'rounded-square jelly cube',
  purple: 'hexagon gem',
  yellow: 'teardrop-shaped',
  red: 'jelly bean',
}

function quoteAfter(md, heading) {
  const i = md.indexOf(heading)
  if (i < 0) throw new Error(`README: missing "${heading}"`)
  const line = md.slice(i).split('\n').find((l) => l.startsWith('> '))
  return line.slice(2).trim()
}

// Every table row in the README whose second column is a `file name`, with its section.
function tableRows(md) {
  const rows = []
  let section = ''
  for (const line of md.split('\n')) {
    const h = line.match(/^## (.+)/)
    if (h) section = h[1].trim()
    const cols = line.match(/^\|(.+)\|\s*$/)?.[1].split('|').map((c) => c.trim())
    if (!cols || cols.length !== 3) continue
    const file = cols[1].match(/^`([^`]+)`$/)?.[1]
    if (!file) continue
    rows.push({ section, asset: cols[0], file, prompt: cols[2] })
  }
  return rows
}

// Colour facts from the candy table: "sapphire blue body (#2f7cf6), light sky-blue highlight (#9fd8ff), deep navy edges (#163f9e)".
function candyColours(rows) {
  const colours = {}
  for (const r of rows) {
    const m = r.file.match(/^candy-(\w+)\.png$/)
    if (!m || r.section !== 'Candies') continue
    const name = m[1]
    const body = r.prompt.match(/([\w-]+ [\w-]+) body \((#[0-9a-f]{6})\)/i)
    const highlight = r.prompt.match(/highlight \((#[0-9a-f]{6})\)/i)
    const edge = r.prompt.match(/edges \((#[0-9a-f]{6})\)/i)
    if (!body || !highlight || !edge) throw new Error(`README: cannot read colours from ${r.file}`)
    if (!SHAPES[name]) throw new Error(`tools/gen-assets.js: add a SHAPES entry for "${name}"`)
    colours[name] = {
      words: body[1], // e.g. "sapphire blue"
      hex: `body ${body[2]}, highlight ${highlight[1]}, edges ${edge[1]}`,
      shape: SHAPES[name],
    }
  }
  return colours
}

function isOpaque(file) {
  return /\.jpe?g$/i.test(file)
}

// Which existing images each job is given as references, in order of importance.
function referencesFor(file, colour) {
  if (file === FIRST) return []
  const exact = {
    'swirl-2.png': ['swirl-1.png'], 'swirl-3.png': ['swirl-1.png'],
    'swirl-4.png': ['swirl-3.png', 'swirl-1.png'], 'swirl-5.png': ['swirl-4.png', 'swirl-1.png'],
    'dark-spiral.png': ['swirl-1.png', FIRST],
    'jelly-2.png': ['jelly-1.png'],
    'honey-2.png': ['honey-1.png'], 'honey-3.png': ['honey-2.png', 'honey-1.png'],
    'tile-b.png': ['tile-a.png'],
    'star-off.png': ['star-on.png'],
    'bg-portrait.jpg': ['bg-landscape.jpg'],
    'bg-landscape.jpg': [],
  }
  if (exact[file]) return exact[file]
  if (colour) {
    const base = `candy-${colour}.png`
    if (file.endsWith('-armed.png')) return [`candy-${colour}-wrap.png`, base]
    if (file.startsWith('fx-pop-')) return [FIRST]
    if (file !== base) return [base, FIRST].filter((f, i, a) => a.indexOf(f) === i)
  }
  return [FIRST]
}

function buildJobs(md) {
  const style = quoteAfter(md, '### Style block')
  const negative = quoteAfter(md, '### Negative prompt')
  const rows = tableRows(md)
  const colours = candyColours(rows)
  const byFile = Object.fromEntries(rows.map((r) => [r.file, r]))

  const jobs = []
  for (const r of rows) {
    const variants = r.file.includes('<color>')
      ? Object.keys(colours).map((c) => ({ colour: c, file: r.file.replace('<color>', c) }))
      : [{ colour: r.file.match(/^candy-(\w+)\.png$/)?.[1] ?? null, file: r.file }]

    for (const v of variants) {
      let text = r.prompt
      // "Same prompt as the landscape background, ..." → include that prompt.
      if (/^Same prompt as the landscape background/i.test(text)) {
        const rest = text.replace(/^Same prompt as the landscape background,?\s*/i, '')
        text = `${byFile['bg-landscape.jpg'].prompt} ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`
      }
      const c = v.colour && colours[v.colour]
      if (r.file.includes('<color>')) {
        text = text.replaceAll('[colour]', c.words).replaceAll('[shape]', c.shape) + ` Colours: ${c.hex}.`
      }

      const opaque = isOpaque(v.file)
      const refs = referencesFor(v.file, v.colour)
      const parts = []
      // The style block describes a single glossy sprite on a transparent background, which is
      // wrong for the full-screen backgrounds; they get a short scene style instead.
      parts.push(opaque ? 'Original casual mobile puzzle game art, full-bleed background illustration, soft and painterly, fills the whole frame.' : style)
      parts.push(text)
      if (refs.length) {
        parts.push(sameObject(v.file)
          ? 'Keep the shape, framing and lighting of the first reference image identical; change only what this prompt describes.'
          : 'Match the lighting, material, gloss and rendering style of the reference image(s) exactly so this belongs to the same set; do not copy their shape unless asked.')
      }
      // The negative prompt bans scenes and multiple objects, which is exactly what a background is.
      const avoid = opaque
        ? negative.split(',').map((s) => s.trim()).filter((s) => !/^(multiple objects|background scene|table|shadow on floor|cropped)$/i.test(s)).join(', ')
        : negative
      parts.push(`Avoid: ${avoid}`)

      jobs.push({
        file: v.file,
        section: r.section,
        asset: v.colour && r.file.includes('<color>') ? `${r.asset} (${v.colour})` : r.asset,
        prompt: parts.join('\n\n'),
        refs,
        size: v.file === 'bg-landscape.jpg' ? '1536x1024' : v.file === 'bg-portrait.jpg' ? '1024x1536' : '1024x1024',
        background: opaque ? 'opaque' : 'transparent',
        format: opaque ? 'jpeg' : 'png',
      })
    }
  }
  return jobs
}

// Jobs that are a variation of their first reference rather than a new object in the same style.
function sameObject(file) {
  return /^swirl-[2-5]\.png$/.test(file) || /^(jelly-2|honey-[23])\.png$/.test(file) || file === 'tile-b.png' || file === 'star-off.png' ||
    /^candy-\w+-(h|v|wrap|armed)\.png$/.test(file)
}

// ---------- API ----------

function loadKey() {
  try { process.loadEnvFile(path.join(ROOT, '.env.local')) } catch { /* optional file */ }
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('Set OPENAI_API_KEY, or put OPENAI_API_KEY=... in .env.local in the repo root (gitignored).')
  return key
}

async function callImages(key, opts, job, n) {
  const common = {
    model: opts.model, prompt: job.prompt, n: String(n), size: job.size, quality: opts.quality,
    background: job.background, output_format: job.format,
  }
  let res
  for (let attempt = 1; ; attempt++) {
    if (job.refs.length === 0) {
      res = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...common, n }),
      })
    } else {
      const form = new FormData()
      for (const [k, v] of Object.entries(common)) form.append(k, v)
      for (const ref of job.refs) {
        const type = isOpaque(ref) ? 'image/jpeg' : 'image/png'
        form.append('image[]', new Blob([fs.readFileSync(path.join(DIR, ref))], { type }), ref)
      }
      res = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form,
      })
    }
    if (res.ok) break
    const body = await res.text()
    const retryable = res.status === 429 || res.status >= 500
    if (!retryable || attempt >= 4) {
      let hint = ''
      if (/transparent/i.test(body)) hint = `\n  hint: this model rejected background=transparent; try another one with --model`
      if (res.status === 401) hint = '\n  hint: the API key was rejected'
      throw new Error(`${job.file}: HTTP ${res.status} ${body.slice(0, 400)}${hint}`)
    }
    const wait = 2000 * 2 ** attempt
    console.log(`  ${job.file}: HTTP ${res.status}, retrying in ${wait / 1000}s`)
    await new Promise((r) => setTimeout(r, wait))
  }
  const json = await res.json()
  return json.data.map((d) => Buffer.from(d.b64_json, 'base64'))
}

function readLog() {
  try { return JSON.parse(fs.readFileSync(LOG, 'utf8')) } catch { return {} }
}

// ---------- run ----------

async function generate(jobs, opts) {
  const key = loadKey()
  const log = readLog()
  const exists = (f) => fs.existsSync(path.join(DIR, f))
  const todo = jobs.filter((j) => opts.force || !exists(j.file))
  const failed = new Set()
  let made = 0

  // The first candy is made as several candidates for you to pick from.
  const first = todo.find((j) => j.file === FIRST)
  if (first) {
    const stem = FIRST.replace(/\.png$/, '')
    const already = fs.readdirSync(DIR).filter((f) => f.startsWith(`${stem}.cand-`))
    if (already.length && !opts.force) {
      console.log(`\n${already.length} candidates for ${FIRST} are waiting. Rename the one you like to ${FIRST}, then run again.`)
    } else {
      console.log(`Making ${opts.candidates} candidates for ${FIRST} ...`)
      const images = await callImages(key, opts, first, opts.candidates)
      images.forEach((buf, i) => fs.writeFileSync(path.join(DIR, `${stem}.cand-${i + 1}.png`), buf))
      log[FIRST] = { prompt: first.prompt, refs: [], model: opts.model, quality: opts.quality, at: new Date().toISOString() }
      fs.writeFileSync(LOG, JSON.stringify(log, null, 2) + '\n')
      console.log(`\nOpen reference/assets/gallery.html, rename the best candidate to ${FIRST}, delete the rest, and run again.`)
    }
    return
  }

  // Everything else, in waves: a job runs once all its references exist.
  let pending = todo.slice()
  while (pending.length) {
    const ready = pending.filter((j) => j.refs.every((r) => exists(r) && !failed.has(r)) && !(opts.force && j.refs.some((r) => pending.some((p) => p.file === r))))
    if (!ready.length) break
    pending = pending.filter((j) => !ready.includes(j))
    let next = 0
    const worker = async () => {
      while (next < ready.length) {
        const job = ready[next++]
        try {
          console.log(`  ${job.file}  (refs: ${job.refs.join(', ') || 'none'})`)
          const [buf] = await callImages(key, opts, job, 1)
          fs.writeFileSync(path.join(DIR, job.file), buf)
          log[job.file] = { prompt: job.prompt, refs: job.refs, model: opts.model, quality: opts.quality, at: new Date().toISOString() }
          fs.writeFileSync(LOG, JSON.stringify(log, null, 2) + '\n')
          made++
        } catch (e) {
          failed.add(job.file)
          console.error(`  FAILED ${e.message}`)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, ready.length) }, worker))
  }

  console.log(`\nMade ${made} file(s).${failed.size ? ` ${failed.size} failed: ${[...failed].join(', ')}.` : ''}`)
  if (pending.length) {
    console.log(`Not started, waiting on a reference image: ${pending.map((j) => `${j.file} (needs ${j.refs.filter((r) => !exists(r)).join(', ')})`).join('; ')}`)
  }
  if (failed.size) process.exitCode = 1
}

// ---------- gallery ----------

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

function writeGallery(jobs) {
  const files = new Set(fs.readdirSync(DIR))
  const stamp = (f) => Math.round(fs.statSync(path.join(DIR, f)).mtimeMs)
  const candidates = [...files].filter((f) => /\.cand-\d+\.png$/.test(f)).sort()
  const log = readLog()
  const firstJob = jobs.find((j) => j.file === FIRST)
  // A missing PNG may have a hand-made SVG stand-in with the same name (candy-yellow.svg); the game uses it.
  const placeholderOf = (f) => {
    const svg = f.replace(/\.(png|jpe?g)$/i, '.svg')
    return svg !== f && !files.has(f) && files.has(svg) ? svg : null
  }
  // Click a card to flip it over to its prompt; the copy button copies that prompt.
  const card = (f, label, job) => {
    const ph = placeholderOf(f)
    const shown = ph ?? f
    const has = files.has(shown)
    const src = has ? `${encodeURI(shown)}?v=${stamp(shown)}` : ''
    // Show the prompt the file was actually made with, if it differs from today's README.
    const made = log[f]?.prompt
    const prompt = made ?? job?.prompt ?? ''
    const refs = log[f]?.refs ?? job?.refs ?? []
    const note = made && job && made !== job.prompt ? '<p class="note">Made with an older prompt; the README has changed since.</p>' : ''
    const state = ph ? 'placeholder' : has ? 'made' : 'missing'
    return `<figure class="card ${state}" data-state="${state}" tabindex="0" role="button" aria-pressed="false" aria-label="${escapeHtml(f)}: show prompt">
  <div class="inner">
    <div class="face front">
      ${ph ? `<span class="badge" title="No PNG yet. The game uses ${escapeHtml(ph)} until one is made.">SVG placeholder</span>` : ''}
      <div class="big">${has ? `<img src="${src}" alt="">` : '<span>not made yet</span>'}</div>
      <div class="small">${has ? `<img src="${src}" width="64" height="64" alt=""><img src="${src}" width="48" height="48" alt="">` : ''}</div>
      <figcaption><code>${escapeHtml(f)}</code>${ph ? ` <span class="ph-name">(showing <code>${escapeHtml(ph)}</code>)</span>` : ''}<br>${escapeHtml(label)}</figcaption>
    </div>
    <div class="face back">
      <div class="back-head"><code>${escapeHtml(f)}</code>
        <button class="copy" type="button" title="Copy prompt" aria-label="Copy prompt"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Copy</span></button></div>
      ${note}<p class="refs">${refs.length ? `References: ${refs.map(escapeHtml).join(', ')}` : 'No reference images'}</p>
      <pre class="prompt">${escapeHtml(prompt)}</pre>
    </div>
  </div>
</figure>`
  }
  const sections = [...new Set(jobs.map((j) => j.section))]
  const done = jobs.filter((j) => files.has(j.file)).length
  const placeholders = jobs.filter((j) => placeholderOf(j.file)).length
  // Made PNGs fill the bar; SVG placeholders show as a lighter stripe after them.
  const meter = (n, ph, total, label, cls = '') => {
    const pct = (k) => (total ? (k / total) * 100 : 0).toFixed(1)
    return `<div class="meter${cls}${n === total ? ' full' : ''}" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${n}">
  <div class="track"><div class="fill" style="width:${pct(n)}%"></div><div class="fill ph" style="width:${pct(ph)}%"></div></div><span class="count">${n}/${total}${ph ? ` <i>+${ph} svg</i>` : ''}</span></div>`
  }
  const section = (s) => {
    const list = jobs.filter((j) => j.section === s)
    const n = list.filter((j) => files.has(j.file)).length
    const ph = list.filter((j) => placeholderOf(j.file)).length
    return `<div class="section-head"><h2>${escapeHtml(s)}</h2>${meter(n, ph, list.length, `${s} progress`, ' mini')}</div>
<div class="grid">${list.map((j) => card(j.file, j.asset, j)).join('\n')}</div>`
  }
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Asset Gallery</title>
<style>
  :root { --bg: #1b1838; --panel: #282452; --cell-a: #312c63; --cell-b: #221f48; --text: #eee9ff; --muted: #a59fcf; --accent: #7fe0c8; }
  body { margin: 0; padding: 16px; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 20px; } h2 { margin: 28px 0 10px; font-size: 16px; color: var(--muted); }
  .bar { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
  .card { margin: 0; perspective: 1200px; cursor: pointer; border-radius: 10px; outline-offset: 3px; }
  .card:focus-visible { outline: 2px solid var(--accent); }
  .inner { position: relative; transition: transform .45s ease; transform-style: preserve-3d; }
  .card.flipped .inner { transform: rotateY(180deg); }
  .face { background: var(--panel); border-radius: 10px; padding: 10px; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
  .card.missing .front { opacity: .45; }
  .back { position: absolute; inset: 0; transform: rotateY(180deg); display: flex; flex-direction: column; gap: 6px; cursor: auto; }
  .back-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; overflow-wrap: anywhere; }
  .copy { display: inline-flex; align-items: center; gap: 4px; flex: none; padding: 4px 8px; border: 1px solid var(--muted); border-radius: 6px;
    background: transparent; color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .copy:hover { background: var(--cell-a); } .copy.done { border-color: var(--accent); color: var(--accent); }
  .refs, .note { margin: 0; font-size: 11px; color: var(--muted); } .note { color: #ffc46b; }
  .prompt { flex: 1; min-height: 0; margin: 0; overflow: auto; white-space: pre-wrap; font: 11px/1.45 ui-monospace, Consolas, monospace;
    background: var(--cell-b); border-radius: 6px; padding: 8px; user-select: text; }
  .big { aspect-ratio: 1; display: grid; place-items: center; border-radius: 6px;
    background: repeating-conic-gradient(var(--cell-a) 0 25%, var(--cell-b) 0 50%) 0 0 / 24px 24px; }
  .big img { max-width: 100%; max-height: 100%; }
  .small { display: flex; gap: 8px; align-items: end; min-height: 64px; margin-top: 8px; padding: 4px; border-radius: 6px; background: var(--cell-a); }
  figcaption { margin-top: 6px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; } code { color: var(--text); }
  body.grey img { filter: grayscale(1); }
  body.light .big, body.light .small { background: #f4f1ff; }
  .meter { display: flex; align-items: center; gap: 10px; max-width: 520px; margin: 8px 0 10px; }
  .track { flex: 1; display: flex; height: 10px; border-radius: 99px; background: var(--cell-b); overflow: hidden; box-shadow: inset 0 0 0 1px var(--cell-a); }
  .fill { height: 100%; background: linear-gradient(90deg, #5fb8ff, var(--accent)); transition: width .4s ease; }
  .fill.ph { background: repeating-linear-gradient(135deg, #ffc46b 0 4px, #c9913f 4px 8px); opacity: .7; }
  .count i { font-style: normal; color: #ffc46b; }
  .badge { position: absolute; top: 8px; left: 8px; z-index: 1; padding: 2px 7px; border-radius: 99px; background: #ffc46b; color: #2a1a00; font-size: 11px; font-weight: 700; }
  .front { position: relative; }
  .card.placeholder .big { box-shadow: inset 0 0 0 2px #ffc46b; }
  .ph-name { color: var(--muted); }
  body.only-todo .card.made { display: none; }
  .meter.full .fill { background: var(--accent); }
  .count { flex: none; min-width: 44px; font-variant-numeric: tabular-nums; color: var(--muted); font-size: 12px; }
  .meter.full .count { color: var(--accent); }
  .meter.mini { flex: 1; max-width: 220px; margin: 0; } .meter.mini .track { height: 6px; }
  .section-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin: 28px 0 10px; }
  .section-head h2 { margin: 0; }
</style></head>
<body>
<h1>Asset gallery</h1>
${meter(done, placeholders, jobs.length, 'Overall progress')}
<div class="bar"><span>${done} of ${jobs.length} made${placeholders ? `, ${placeholders} more with an SVG placeholder (the game uses it until the PNG exists)` : ''}. Click a card to flip it to its prompt. Small previews are 64 and 48 px.</span>
  <label><input type="checkbox" onchange="document.body.classList.toggle('grey', this.checked)"> Greyscale (shape test)</label>
  <label><input type="checkbox" onchange="document.body.classList.toggle('light', this.checked)"> Light backdrop (finds baked-in white)</label>
  <label><input type="checkbox" onchange="document.body.classList.toggle('only-todo', this.checked)"> Only art still to make</label></div>
${candidates.length ? `<h2>Candidates for ${FIRST}: rename the best one to ${FIRST}, delete the rest, run again</h2>
<div class="grid">${candidates.map((f) => card(f, 'candidate', firstJob)).join('\n')}</div>` : ''}
${sections.map(section).join('\n')}
<script>
  const flip = (card) => {
    const on = card.classList.toggle('flipped')
    card.setAttribute('aria-pressed', String(on))
  }
  const copy = async (btn) => {
    const text = btn.closest('.back').querySelector('.prompt').textContent
    try { await navigator.clipboard.writeText(text) } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text })
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove()
    }
    const label = btn.querySelector('span')
    btn.classList.add('done'); label.textContent = 'Copied'
    setTimeout(() => { btn.classList.remove('done'); label.textContent = 'Copy' }, 1500)
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.copy')
    if (btn) return copy(btn)
    // Clicking the prompt text itself doesn't flip back, so it can be selected.
    if (e.target.closest('.prompt')) return
    const card = e.target.closest('.card')
    if (card) flip(card)
  })
  document.addEventListener('keydown', (e) => {
    const card = e.target.closest?.('.card')
    if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(card) }
  })
</script>
</body></html>
`
  fs.writeFileSync(GALLERY, html)
  console.log(`Gallery: ${path.relative(ROOT, GALLERY)} (${done}/${jobs.length} made)`)
}

// ---------- main ----------

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const all = buildJobs(fs.readFileSync(README, 'utf8'))
  const jobs = opts.only ? all.filter((j) => j.file.includes(opts.only)) : all

  if (opts.dryRun) {
    for (const j of jobs) {
      console.log(`\n=== ${j.file}  [${j.size}, ${j.background}, ${j.format}]  refs: ${j.refs.join(', ') || 'none'}\n${j.prompt}`)
    }
    console.log(`\n${jobs.length} job(s).`)
    return
  }
  if (!opts.galleryOnly) await generate(jobs, opts)
  writeGallery(all)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
