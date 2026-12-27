// SPDX-License-Identifier: Apache-2.0
// A first visit to the page: a real browser with a window as small as a phone's opens it, presses the button as somebody would who has
// read nothing, and says how long it took and whether what mattered was on the screen. It speaks WebDriver to the browser's own
// driver, which has to be on this computer. No dependencies.
//   node pieces/visit.mjs https://pieces.yoriai-ai.com/ chrome|edge|firefox|safari REPORT.json [--driver PATH] [--binary PATH]
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const [at, browser, out] = process.argv.slice(2), opt = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined), D = 9515, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const DRIVER = { chrome: 'chromedriver', edge: 'msedgedriver', firefox: 'geckodriver', safari: 'safaridriver' }, quiet = ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage']
const CAPS = {
  chrome: { browserName: 'chrome', 'goog:chromeOptions': { args: quiet, ...(opt('--binary') ? { binary: opt('--binary') } : {}) } },
  edge: { browserName: 'MicrosoftEdge', 'ms:edgeOptions': { args: quiet.slice(0, 1) } },
  firefox: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'] } },
  safari: { browserName: 'safari' }
}
if (!out || !DRIVER[browser]) { console.error('usage: node pieces/visit.mjs ADDRESS chrome|edge|firefox|safari REPORT.json [--driver PATH] [--binary PATH]'); process.exit(2) }
const driver = spawn(opt('--driver') ?? DRIVER[browser], browser === 'safari' || browser === 'firefox' ? ['--port', String(D)] : [`--port=${D}`], { stdio: ['ignore', 'inherit', 'inherit'] })
driver.on('error', (e) => { console.error('no driver: ' + e.message); process.exit(3) })
async function wd (method, path, body) {
  const r = await fetch(`http://127.0.0.1:${D}${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), j = await r.json()
  if (!r.ok) throw new Error(`${path}: ${j.value?.error} ${String(j.value?.message).slice(0, 400)}`)
  return j.value
}
const report = { format: 'yoriai-pieces-visit-v1', page: at, browser, platform: `${process.platform} ${process.arch}` }; let id
try {
  for (let k = 0; ; k++) { try { await wd('GET', '/status'); break } catch (e) { if (k > 60) throw e; await wait(500) } }
  const s = await wd('POST', '/session', { capabilities: { alwaysMatch: CAPS[browser] } }); id = `/session/${s.sessionId}`; report.version = s.capabilities.browserVersion
  const js = (script) => wd('POST', id + '/execute/sync', { script, args: [] })
  const until = async (x, sec) => { for (const t = Date.now(); Date.now() - t < sec * 1000; await wait(200)) if (await js(`return !!(${x})`)) return (Date.now() - t) / 1000; throw new Error(`no ${x} after ${sec} s`) }
  const seen = (q) => js(`const r = document.querySelector('${q}').getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight`)
  await wd('POST', id + '/window/rect', { width: 420, height: 820 }).catch(() => {})
  await wd('POST', id + '/url', { url: at }); report.ready_seconds = await until('window.ready && !document.getElementById("go").disabled', 120)
  report.window = await js('return [innerWidth, innerHeight]'); report.button_on_first_screen = await seen('#go')
  await js('window.checked = null; document.getElementById("go").click()'); report.result_seconds = await until('window.checked && !document.getElementById("go").disabled', 300); await wait(1500)
  report.result_on_screen = await seen('#say'); report.said = await js('return document.getElementById("say").innerText'); report.line = await js('return document.getElementById("line").innerText')
  const c = await js('return JSON.parse(JSON.stringify(window.checked))'); Object.assign(report, { same: c.same, error: c.error, piece: c.id, fetched: c.r?.fetched, calculated_seconds: c.r?.seconds, mark: c.mark?.n ?? null })
} catch (e) { report.error = e.message }
if (id) await wd('DELETE', id).catch(() => {})
driver.kill()
writeFileSync(out, JSON.stringify(report, null, 1) + '\n'); console.log(JSON.stringify(report))
console.log(report.same && report.button_on_first_screen && report.result_on_screen ? 'VISIT_OK' : 'VISIT_STUMBLED'); process.exit(0)
