import './style.css'
import { avatar, atmosphere } from './universe'
import { celebrate } from './feedback'
import logo from './logo.svg?raw'
import { Room } from './network'
import { sortable } from './sort'
import { RoundBoards } from './round-boards'
import { closestPair, compareNames, rankingFor } from './scoring'
import { rankingMarkup } from './ranking'
import { colorForGap } from './card-colors'
import { escape } from './markup'
import { forgetRoom, restoreOrder, savedRoom, saveOrder, type SavedRoom } from './session'
import { validName, type State, type Player } from './protocol'

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
atmosphere()
const main = $('main')
function codePairs(code: string) {
  return (code.match(/.{1,2}/g) ?? []).map(pair => `<span>${escape(pair)}</span>`).join('')
}
const confirmLabel = `Conferma <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></svg>`
const offline = 'Sei offline. Per giocare con gli altri serve una connessione a Internet.'
let room: Room | undefined
let currentState: State | undefined
const theme = $('#theme')
function updateTheme() {
  const light = document.documentElement.classList.contains('light')
  theme.ariaPressed = String(light)
  theme.title = light ? 'Passa al tema scuro' : 'Passa al tema chiaro'
  $<HTMLMetaElement>('meta[name="theme-color"]').content = light ? '#f8f8fb' : '#111218'
}
theme.onclick = () => {
  const light = document.documentElement.classList.toggle('light')
  updateTheme()
  try { localStorage.setItem('gravito:theme', light ? 'light' : 'dark') } catch {}
}
updateTheme()

let displayName = sessionStorage.getItem('name') || ''
try { displayName = localStorage.getItem('gravito:name') ?? displayName } catch {}
let code = ''
let notice = ''
let boardId = ''
let order: string[] = []
let pending = false

function message(text: string) {
  notice = text
  $('#notice').textContent = navigator.onLine ? text : offline
}

function show(html: string) {
  main.innerHTML = html
  window.scrollTo(0, 0)
}
function header() {
  $('#brand').innerHTML = room ? logo + 'Gravito' :
    '<span class="status">' + (navigator.onLine ? 'Online' : 'Offline') + '</span>'
  const copy = $('#room-code')
  copy.hidden = !room
  copy.innerHTML = codePairs(room?.code ?? '')
  $('#leave').hidden = !room
  document.documentElement.classList.toggle('in-room', !!room)
}

function home(error = '', joining = false) {
  room?.disconnect()
  room = undefined
  updateRanking(undefined)
  const pairDialog = $<HTMLDialogElement>('#pair-dialog')
  if (pairDialog.open) pairDialog.close()
  boardId = ''
  header()
  message(error)
  show(`<section class="home">
    <div class="identity">${logo}<h1>Gravito</h1></div>
    <form id="enter">
      <label for="name">Il tuo nome</label>
      <input id="name" maxlength="18" autocomplete="nickname" placeholder="Inserisci il tuo nome" value="${escape(displayName)}" required>
      ${joining ? `<label for="code">Codice stanza</label>
        <input id="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="off" placeholder="564192" title="Inserisci sei cifre" required value="${escape(code)}">
        <button class="primary">Entra nella stanza</button>
        <button type="button" class="back">Indietro</button>` :
        `<button class="primary"><span class="plus" aria-hidden="true"></span>Crea una stanza</button>
        <div class="divider">oppure</div>
        <button type="button" class="outline" id="join"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5"/></svg>Entra con codice</button>`}
    </form>
  </section>`)
  const name = $<HTMLInputElement>('#name')
  name.oninput = () => { displayName = name.value; name.setCustomValidity('') }
  if (joining) {
    const field = $<HTMLInputElement>('#code')
    field.oninput = () => {
      const cursor = field.value.slice(0, field.selectionStart ?? field.value.length).replace(/\D/g, '').length
      code = field.value.replace(/\D/g, '').slice(0, 6)
      if (field.value === code) return
      field.value = code
      field.setSelectionRange(cursor, cursor)
    }
    $('.back').onclick = () => home()
    if (!error) (displayName.trim() ? field : name).focus()
  } else $('#join').onclick = () => home('', true)
  $<HTMLFormElement>('#enter').onsubmit = event => {
    event.preventDefault()
    if (!navigator.onLine) return message('')
    if (!validName(name.value)) {
      name.setCustomValidity('Inserisci il tuo nome.')
      return void name.reportValidity()
    }
    displayName = name.value.trim()
    try { localStorage.setItem('gravito:name', displayName) } catch { sessionStorage.setItem('name', displayName) }
    code = joining ? $<HTMLInputElement>('#code').value : ''
    connect()
  }
}

function connect(saved?: SavedRoom) {
  room?.disconnect()
  if (saved) {
    displayName = saved.name
    code = saved.code
  }

  room = new Room(displayName, code, {
    notice: message, update: render,
    failed: reason => {
      const session = savedRoom()
      if (session) retryRoom(session, reason)
      else home(reason, !!code)
    }
  }, saved)
  message('')
  header()
  show('<section><h2>Connessione in corso…</h2><button class="back">Annulla</button></section>')
  $('.back').onclick = exitRoom
  room.open()
}

function retryRoom(saved: SavedRoom, reason: string) {
  message(reason)
  show(`<section class="panel"><h2>Rientra nella stanza <span class="code-pairs">${codePairs(saved.code)}</span></h2>
    <button class="primary">Riconnetti</button><button class="back">Esci dalla stanza</button></section>`)
  $('main .primary').onclick = () => connect(saved)
  $('.back').onclick = exitRoom
}

function exitRoom() {
  room?.leave()
  forgetRoom()
  home()
}

async function copyCode() {
  if (!room) return
  try {
    await navigator.clipboard.writeText(room.code)
    message('Codice copiato.')
    setTimeout(() => { if (notice === 'Codice copiato.') message('') }, 1800)
  } catch {
    message('Comunica il codice a voce o copialo manualmente.')
  }
}

function confirmAction(title: string, text: string, action: string, callback: () => void) {
  const dialog = $<HTMLDialogElement>('#confirm')
  $('#confirm h2').textContent = title
  $('#confirm p').textContent = text
  $('#confirm .primary').textContent = action
  dialog.returnValue = ''
  dialog.onclose = () => { if (dialog.returnValue === 'ok') callback() }
  dialog.showModal()
}

function lobby(s: State, me: string) {
  const host = room!.hosting
  const bot = s.players.find(p => p.ai)
  const solo = s.players.length === 1
  const canStart = s.players.every(p => p.online) && (!bot || s.aiAvailable)
  const poleMode = s.randomPoles ? 'Due poli estratti separatamente' : 'Coppie classiche'
  show(`<section class="panel">
    <h1>Stanza</h1>
    <p class="muted">Condividi il codice con gli altri giocatori</p>
    <button id="copy" aria-label="Copia codice"><b class="code-pairs">${codePairs(room!.code)}</b>
      <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.6" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/></svg></button>
    <div class="row"><b>Giocatori (${s.players.length})</b>
      <label>Turni ${host ? `<select id="round-count" aria-label="Turni">${Array.from({ length: 30 }, (_, i) =>
        `<option ${i + 1 === s.rounds ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>` : s.rounds}</label></div>
    ${s.players.map((p, i) => `<div class="row person">
      <span>${avatar(p.name)}${escape(p.name)}${p.id === me ? ' (tu)' : ''}</span>
      ${p.ai ? host ? '<button id="ai-remove">Rimuovi IA</button>' : '<small>IA</small>' :
        !p.online && host ? `<button data-remove="${p.id}">Rimuovi</button>` :
        `<small>${i === 0 ? 'Host' : p.online ? 'Online' : 'Offline'}</small>`}
      </div>`).join('')}
    ${host ? `<label class="row pole-option">
      <span><span id="pole-option-label">Poli casuali</span> <small id="pole-mode">${poleMode}</small></span>
      <input type="checkbox" id="random-poles" role="switch" aria-labelledby="pole-option-label" aria-describedby="pole-mode" ${s.randomPoles ? 'checked' : ''}>
    </label>` : `<p class="muted">${poleMode}</p>`}
    ${host && s.aiAvailable && !bot && s.players.length < 20 ? '<button type="button" class="outline" id="ai-add">Aggiungi IA</button>' : ''}
    ${host ? `<button class="primary" ${canStart ? '' : 'disabled'}>${solo ? 'Inizia allenamento' : 'Inizia partita'}</button>` : ''}
    <p class="muted">${host ? canStart ? (solo ? 'Da solo, senza punteggio.' : '') : bot && !s.aiAvailable ? 'Gravito IA non è disponibile. Puoi rimuoverla dalla stanza.' :
      'In attesa degli altri giocatori…' : 'L’host avvierà la partita.'}</p>
  </section>`)
  $('#copy').onclick = copyCode
  if (host) {
    const rounds = $<HTMLSelectElement>('#round-count')
    const randomPoles = $<HTMLInputElement>('#random-poles')
    const configure = () => room?.configure(+rounds.value, randomPoles.checked)
    rounds.onchange = randomPoles.onchange = configure
    $('main .primary').onclick = () => room?.next()
    const add = main.querySelector<HTMLButtonElement>('#ai-add')
    if (add) add.onclick = () => $<HTMLDialogElement>('#ai-dialog').showModal()
    const removeAI = main.querySelector<HTMLButtonElement>('#ai-remove')
    if (removeAI) removeAI.onclick = () => room?.manageAI('ai-remove')
    main.querySelectorAll<HTMLElement>('[data-remove]').forEach(el => el.onclick = () => room?.remove(el.dataset.remove!))
  }
}

function sorting(s: State, self: Player, master: Player) {
  const role = s.players.length === 1 ? 'Allenamento' : `<strong class="master-badge">${self === master ? 'Sei il Master' : 'Master · ' + escape(master.name)}</strong>`
  const fresh = boardId !== s.roundId
  if (fresh) {
    boardId = s.roundId
    order = restoreOrder(s.roundId, s.words)
    pending = false
  }
  if (self.ready) {
    const waiting = s.players.filter(p => !p.ready)
    if (fresh || !main.querySelector('.waiting')) {
      show(`<section class="panel waiting">${logo}<p class="tag">Turno ${s.turn} di ${s.rounds}</p>
        <h2>Aspettiamo gli altri</h2>
        ${role}
        <div id="waiting-players"></div><div id="interrupt"></div>
      </section>`)
    }
    $('#waiting-players').innerHTML = waiting.map(p =>
      `<div class="person">${avatar(p.name)}${escape(p.name)}${p.online ? '' : ' · Offline'}</div>`).join('')
    return
  }
  // Other players' confirmations must not replace a board under the pointer.
  if (!fresh && main.querySelector('#cards')) return
  show(`<section class="board">
    <div class="row"><span class="tag">Turno ${s.turn} di ${s.rounds}</span>
    ${role}</div>
    <p class="muted">Trascina le parole verso il polo più vicino.</p>
    <div class="pole">${escape(s.poles[0])}</div>
    <div id="cards">${order.map(word => `<button aria-pressed="false"><i class="body" aria-hidden="true"></i><b>${escape(word)}</b><span></span><i class="grip" aria-hidden="true"></i></button>`).join('')}</div>
    <div class="pole bottom">${escape(s.poles[1])}</div>
    <div class="sr" id="position" aria-live="polite"></div>
    <button class="primary confirm-order">${confirmLabel}</button>
    <div id="interrupt"></div>
  </section>`)
  sortable($('#cards'), order, () => saveOrder(s.roundId, order))
  const submit = $<HTMLButtonElement>('main .primary')
  submit.onclick = () => {
    if (pending) return
    pending = true
    submit.disabled = true
    submit.textContent = 'Invio…'
    saveOrder(boardId, order)
    room?.submit(boardId, [...order])
    setTimeout(() => {
      if (!submit.isConnected) return
      pending = false
      submit.disabled = false
      submit.innerHTML = confirmLabel
    }, 5000)
  }
}

let roundBoards: RoundBoards | undefined

function roundReview(s: State, me: string) {
  if (roundBoards?.roundId !== s.roundId || !roundBoards.root.isConnected) {
    show(`<section class="results">
      <div class="tag">Turno ${s.turn} di ${s.rounds}</div>
      <h2 id="review-title">Scoprite le carte</h2>
      <div class="pole">${escape(s.poles[0])}</div>
      <div class="reveal-boards" tabindex="0" role="region" aria-label="Plance del turno"></div>
      <div class="pole bottom">${escape(s.poles[1])}</div>
      <div id="ai-explanation" aria-live="polite" hidden></div>
      <div id="recap-controls"></div>
      <div id="interrupt"></div>
    </section>`)
    roundBoards = new RoundBoards($('.reveal-boards'), s, (position, step) =>
      room?.reveal(s.roundId, position, step))
  }
  const aiMaster = s.players.some(p => p.id === s.master && p.ai)
  roundBoards.update(s, me === s.master || (aiMaster && !!room?.hosting))
  const last = s.revealed?.at(-1)
  const explanation = $('#ai-explanation')
  const text = last?.aiExplanation ? `Gravito IA · ${last.word}: ${last.aiExplanation}` : ''
  explanation.hidden = !text
  if (explanation.textContent !== text) explanation.textContent = text
  if (s.phase !== 'results') return

  $('#review-title').textContent = 'Risultati del turno'
  if (room!.hosting) {
    $('#recap-controls').innerHTML = '<button class="primary">Riepilogo del turno</button>'
    $('#recap-controls button').onclick = () => room?.showSummary(s.roundId)
  } else {
    $('#recap-controls').innerHTML = '<p class="muted">In attesa dell’host…</p>'
  }
}

let lastCelebration = ''
function roundSummary(s: State) {
  const end = s.turn === s.rounds
  const aiDisabled = !s.aiAvailable && s.players.some(p => p.ai)
  const ranking = rankingFor(s)
  const winners = ranking.filter(p => p.points === ranking[0].points)
  const outcome = s.players.length === 2 ? 'Punteggio totale · ' + ranking[0].points :
    (winners.length > 1 ? 'Parità · ' : 'Vince ') + winners.map(p => escape(p.name)).join(', ')
  const pair = closestPair(s.results)
  const pairPlayers = pair?.ids.map(id => s.players.find(p => p.id === id)!)
    .sort((a, b) => compareNames(a.name, b.name)) ?? []
  show(`<section class="panel round-summary">
    <div class="tag">Turno ${s.turn} di ${s.rounds}</div>
    <h2 id="summary-title">Riepilogo del turno</h2>
    ${pair ? `<button id="pair-open" class="affinity" aria-haspopup="dialog">
      <span class="binary">${pairPlayers.map(p => avatar(p.name)).join('')}</span>
      <strong>Coppia più affine del turno</strong>
      <span class="affinity-names">${pairPlayers.map(p => escape(p.name)).join(' e ')}</span>
      <span class="muted">${pair.points} punti di affinità</span>
      <span class="affinity-action">Confronta le parole →</span>
    </button>` : `<div class="affinity">
      <h3>Coppia più affine del turno</h3>
      <p>Nessuna coppia è stata più affine delle altre.</p>
    </div>`}
    ${end ? `<p class="round-outcome">${outcome}</p>` : ''}
    <div class="row"><b>${end ? 'Classifica finale' : 'Classifica'}</b><small>Punti totali</small></div>
    ${rankingMarkup(ranking)}
    ${room!.hosting ? `<button class="primary" ${!end && (s.players.some(p => !p.online) || aiDisabled) ? 'disabled' : ''}>${end ? 'Torna alla stanza' : 'Prossimo turno'}</button>`
      : '<p class="muted">In attesa dell’host…</p>'}
    <div id="interrupt"></div>
  </section>`)
  if (end && lastCelebration !== s.roundId) {
    lastCelebration = s.roundId
    celebrate()
  }
  if (pair) $('#pair-open').onclick = () => showPairComparison(s, pairPlayers)
  if (room!.hosting) $('.round-summary .primary').onclick = () => end ? room?.reset() : room?.next()
}

function showPairComparison(state: State, players: Player[]) {
  const dialog = $<HTMLDialogElement>('#pair-dialog')
  dialog.dataset.roundId = state.roundId
  $('#pair-content').innerHTML = `<div class="pole">${escape(state.poles[0])}</div>
    <div class="pair-boards">
      ${players.map((player, index) => {
        const { order } = state.results.find(result => result.id === player.id)!
        const otherOrder = state.results.find(result => result.id === players[1 - index].id)!.order
        return `<section class="pair-board" aria-label="${escape(player.name)}">
          <h3>${escape(player.name)}</h3>
          <ol class="board-cards">${order.map((word, position) => {
            const gap = Math.abs(position - otherOrder.indexOf(word))
            return `<li style="background-color:${colorForGap(gap)}">${escape(word)}</li>`
          }).join('')}</ol>
        </section>`
      }).join('')}
    </div>
    <div class="pole bottom">${escape(state.poles[1])}</div>`
  dialog.showModal()
}

function updateRanking(state: State | undefined) {
  currentState = state
  const available = !!state && state.players.length > 1
  $('#ranking-open').hidden = !available
  const dialog = $<HTMLDialogElement>('#ranking-dialog')
  if (!available && dialog.open) dialog.close()
  if (available && dialog.open) $('#ranking-content').innerHTML = rankingMarkup(rankingFor(state))
}

function trainingSummary(s: State) {
  const end = s.turn === s.rounds
  show(`<section class="panel">
    <div class="tag">Turno ${s.turn} di ${s.rounds}</div>
    <h2>${end ? 'Allenamento completato' : 'Turno completato'}</h2>
    <button class="primary">${end ? 'Torna alla stanza' : 'Prossimo turno'}</button>
  </section>`)
  $('main .primary').onclick = () => end ? room?.reset() : room?.next()
}

function render(state: State, me: string) {
  updateRanking(state)
  const pairDialog = $<HTMLDialogElement>('#pair-dialog')
  if (pairDialog.open && pairDialog.dataset.roundId !== state.roundId) pairDialog.close()
  if ($('#room-code').textContent !== room?.code) header()
  const master = state.players.find(p => p.id === state.master)!
  if (state.phase === 'lobby') {
    const focused = document.activeElement?.id
    lobby(state, me)
    if (focused === 'round-count' || focused === 'random-poles')
      document.getElementById(focused)?.focus({ preventScroll: true })
    return
  }
  if (state.phase === 'sorting') sorting(state, state.players.find(p => p.id === me)!, master)
  else if (state.players.length === 1) return trainingSummary(state)
  else if (state.phase === 'results' && state.summaryShown) roundSummary(state)
  else roundReview(state, me)
  const absent = state.players.filter(p => !p.online)
  const interrupt = $('#interrupt')
  interrupt.innerHTML = absent.length ? `<p>Offline · ${absent.map(p => escape(p.name)).join(', ')}</p>` : ''
  const host = room?.hosting
  const aiStatus = state.aiStatus
  const aiDisabled = !state.aiAvailable && state.players.some(p => p.ai)
  if (aiStatus) interrupt.innerHTML += `<p role="status">${escape(aiStatus.message)}</p>`
  if (host && state.phase === 'sorting' && aiStatus) {
    interrupt.innerHTML += `${aiStatus.canRetry ? '<button id="ai-retry">Riprova IA</button>' : ''}
      <button id="ai-abandon">Ricomincia senza IA</button>`
    if (aiStatus.canRetry) $('#ai-retry').onclick = () => room?.manageAI('ai-retry')
    $('#ai-abandon').onclick = () => confirmAction('Ricominciare senza IA?',
      'I punteggi verranno azzerati. I giocatori connessi torneranno nella stanza.',
      'Ricomincia', () => room?.manageAI('ai-abandon'))
  }
  if (host && ((absent.length && !(state.phase === 'results' && state.turn === state.rounds)) ||
    (aiDisabled && state.phase === 'results' && state.summaryShown && state.turn < state.rounds))) {
    const button = document.createElement('button')
    button.textContent = 'Interrompi partita'
    button.onclick = () => confirmAction('Interrompere la partita?',
      'I punteggi verranno azzerati. I giocatori connessi torneranno nella stanza.',
      'Interrompi', () => room?.reset())
    interrupt.append(button)
  }
}

const aiDialog = $<HTMLDialogElement>('#ai-dialog')
const aiPin = $<HTMLInputElement>('#ai-pin')
$<HTMLFormElement>('#ai-form').onsubmit = event => {
  event.preventDefault()
  message('')
  room?.addAI(aiPin.value)
  aiDialog.close()
}
aiDialog.onclose = () => { aiPin.value = '' }

$('#ranking-open').onclick = () => {
  if (!currentState) return
  $('#ranking-content').innerHTML = rankingMarkup(rankingFor(currentState))
  $<HTMLDialogElement>('#ranking-dialog').showModal()
}
$('#help').onclick = () => $<HTMLDialogElement>('#rules').showModal()
$('#leave').onclick = () => confirmAction('Uscire dalla stanza?', room?.hosting ?
  'Sei l’host. La stanza verrà chiusa per tutti.' : 'Lascerai la partita in corso.', 'Esci', exitRoom)
$('#room-code').onclick = copyCode
for (const dialog of document.querySelectorAll('dialog')) {
  const outside = (event: MouseEvent) => {
    if (event.target !== dialog) return false
    const { left, top, right, bottom } = dialog.getBoundingClientRect()
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
  }
  let startedOutside = false
  dialog.onpointerdown = event => { startedOutside = outside(event) }
  dialog.onclick = event => {
    if (startedOutside && outside(event)) dialog.close('cancel')
    startedOutside = false
  }
}

window.onoffline = () => { header(); message(notice) }
window.ononline = () => {
  header()
  message(notice)
  room?.resumeConnection()
}
window.onpagehide = () => room?.disconnect()
window.onpageshow = event => {
  if (event.persisted && room) location.reload()
}
const previousRoom = savedRoom()
if (previousRoom) connect(previousRoom)
else home()
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { updateViaCache: 'none' })
    .catch(() => message('Avvio offline non disponibile su questo dispositivo.'))
}
