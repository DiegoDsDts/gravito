import './style.css'
import { Room } from './network'
import { sortable } from './sort'
import { validName, type State, type Player } from './protocol'

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const main = $('main')
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const logo = '<img src="' + import.meta.env.BASE_URL + 'logo.svg" alt="">'
const offline = 'Sei offline. Per giocare con gli altri serve una connessione a Internet.'
let room: Room | undefined
let displayName = sessionStorage.getItem('name') || ''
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
  $('#leave').hidden = !room
}

function home(error = '', joining = false) {
  room?.leave()
  room = undefined
  boardId = ''
  header()
  message(error)
  show(`<section class="home">
    <div class="identity">${logo}<h1>Gravito</h1></div>
    <p class="intro">Sette parole, due poli. Quanto siete in sintonia?</p>
    <form id="enter">
      <label for="name">Il tuo nome</label>
      <input id="name" maxlength="18" autocomplete="nickname" placeholder="Inserisci il tuo nome" value="${escape(displayName)}" required>
      ${joining ? `<label for="code">Codice stanza</label>
        <input id="code" maxlength="5" minlength="5" autocapitalize="characters" autocomplete="off" placeholder="ABCDE" required value="${escape(code)}">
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
    field.oninput = () => code = field.value = field.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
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
    sessionStorage.setItem('name', displayName)
    if (!joining) code = ''
    room = new Room(displayName, code, {
      notice: message, update: render, failed: reason => home(reason, joining)
    })
    message('')
    header()
    show('<section><h2>Connessione in corso…</h2><button class="back">Annulla</button></section>')
    $('.back').onclick = () => home('', joining)
    room.open()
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
  const canStart = s.players.length > 1 && s.players.every(p => p.online)
  show(`<section class="panel">
    <h1>Stanza</h1>
    <p class="muted">Condividi il codice con gli altri giocatori</p>
    <button id="copy" aria-label="Copia codice"><b>${room!.code}</b>
      <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.6" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/></svg></button>
    <div class="row"><b>Giocatori (${s.players.length})</b>
      <label>Turni ${host ? `<select aria-label="Turni">${Array.from({ length: 30 }, (_, i) =>
        `<option ${i + 1 === s.rounds ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>` : s.rounds}</label></div>
    ${s.players.map((p, i) => `<div class="row person">
      <span>${escape(p.name)}${p.id === me ? ' (tu)' : ''}</span>
      ${!p.online && host ? `<button data-remove="${p.id}">Rimuovi</button>` :
        `<small>${i === 0 ? 'Host' : p.online ? 'Online' : 'Offline'}</small>`}
      </div>`).join('')}
    ${host ? `<button class="primary" ${canStart ? '' : 'disabled'}>Inizia partita</button>` : ''}
    <p class="muted">${host ? canStart ? '' : 'In attesa degli altri giocatori…' : 'L’host avvierà la partita.'}</p>
  </section>`)
  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(room!.code); message('Codice copiato.'); setTimeout(() => { if (notice === 'Codice copiato.') message('') }, 1800) }
    catch { message('Comunica il codice a voce o copialo manualmente.') }
  }
  if (host) {
    $('select').onchange = () => room?.configure(+$<HTMLSelectElement>('select').value)
    $('main .primary').onclick = () => room?.next()
    main.querySelectorAll<HTMLElement>('[data-remove]').forEach(el => el.onclick = () => room?.remove(el.dataset.remove!))
  }
}

function sorting(s: State, self: Player, master: Player) {
  const fresh = boardId !== s.roundId
  if (fresh) {
    boardId = s.roundId
    order = [...s.words]
    pending = false
  }
  if (self.ready) {
    const waiting = s.players.filter(p => !p.ready)
    show(`<section class="panel">${logo}<p class="tag">Turno ${s.turn} di ${s.rounds}</p>
      <h2>Ordine confermato</h2><p>In attesa di</p>
      ${waiting.map(p => `<div class="person">${escape(p.name)}${p.online ? '' : ' · Offline'}</div>`).join('')}
      <div id="interrupt"></div></section>`)
    return
  }
  // Other players' confirmations must not replace a board under the pointer.
  if (!fresh && main.querySelector('#cards')) return
  show(`<section class="board">
    <div class="row"><span class="tag">Turno ${s.turn} di ${s.rounds}</span>
    <span>${self === master ? 'Sei il Master' : 'Master · ' + escape(master.name)}</span></div>
    <p class="muted">Trascina le parole verso il polo più vicino.</p>
    <div class="pole">${escape(s.poles[0])}</div>
    <div id="cards">${order.map(word => `<button aria-pressed="false"><span></span>${escape(word)}<i aria-hidden="true"></i></button>`).join('')}</div>
    <div class="pole bottom">${escape(s.poles[1])}</div>
    <div class="sr" id="position" aria-live="polite"></div>
    <button class="primary">Conferma ordine</button>
    <div id="interrupt"></div>
  </section>`)
  sortable($('#cards'), order)
  const submit = $<HTMLButtonElement>('main .primary')
  submit.onclick = () => {
    if (pending) return
    pending = true
    submit.disabled = true
    submit.textContent = 'Invio…'
    room?.submit(boardId, [...order])
    setTimeout(() => {
      if (!submit.isConnected) return
      pending = false
      submit.disabled = false
      submit.textContent = 'Riprova a confermare'
    }, 5000)
  }
}

function results(s: State, master: Player) {
  const end = s.turn === s.rounds
  const ranking = [...s.players].sort((a, b) => a.total - b.total)
  const winners = ranking.filter(p => p.total === ranking[0].total)
  const outcome = s.players.length === 2 ? 'Distanza totale · ' + ranking[0].total :
    (winners.length > 1 ? 'Parità · ' : 'Vince ') + winners.map(p => escape(p.name)).join(', ')
  const columns = [master, ...s.players.filter(p => p !== master)]
  const reference = s.results.find(r => r.id === master.id)!.order
  show(`<section class="results">
    <div class="tag">Turno ${s.turn} di ${s.rounds}</div>
    <h2>${end ? outcome : 'Risultati del turno'}</h2>
    <div class="pole">${escape(s.poles[0])}</div>
    <div class="scroll"><div class="compare" style="--count:${columns.length}">
    ${columns.map(p => {
      const result = s.results.find(r => r.id === p.id)!
      return `<div class="column">
        <b>${escape(p.name)}</b><small>${p === master ? 'Master · ' : ''}Distanza ${result.distance}</small>
        ${result.order.map((word, i) => `<div class="cell ${p !== master && word === reference[i] ? 'match' : ''}">${escape(word)}</div>`).join('')}
      </div>`
    }).join('')}</div></div>
    <div class="pole bottom">${escape(s.poles[1])}</div>
    <p class="muted">In verde le parole nella stessa posizione del Master.</p>
    <div class="panel"><div class="row"><b>${end ? 'Classifica finale' : 'Classifica'}</b><small>Distanza totale</small></div>
    ${ranking.map(p => `<div class="person row"><span>${escape(p.name)}</span><b>${p.total}</b></div>`).join('')}
    ${room!.hosting ? `<button class="primary" ${!end && s.players.some(p => !p.online) ? 'disabled' : ''}>${end ? 'Torna alla stanza' : 'Prossimo turno'}</button>`
      : '<p class="muted">In attesa dell’host…</p>'}
    <div id="interrupt"></div></div>
  </section>`)
  if (room!.hosting) $('main .primary').onclick = () => end ? room?.reset() : room?.next()
}

function render(state: State, me: string) {
  const master = state.players.find(p => p.id === state.master)!
  if (state.phase === 'lobby') return lobby(state, me)
  if (state.phase === 'sorting') sorting(state, state.players.find(p => p.id === me)!, master)
  else results(state, master)
  const absent = state.players.filter(p => !p.online)
  const interrupt = $('#interrupt')
  interrupt.innerHTML = absent.length ? `<p>Offline · ${absent.map(p => escape(p.name)).join(', ')}</p>` : ''
  if (absent.length && room?.hosting && !(state.phase === 'results' && state.turn === state.rounds)) {
    interrupt.innerHTML += '<button>Interrompi partita</button>'
    $('#interrupt button').onclick = () => confirmAction('Interrompere la partita?', 'I punteggi verranno azzerati. I giocatori connessi torneranno nella stanza.', 'Interrompi', () => room?.reset())
  }
}

$('#help').onclick = () => $<HTMLDialogElement>('#rules').showModal()
$('#leave').onclick = () => confirmAction('Uscire dalla stanza?', room?.hosting ?
  'Sei l’host. La stanza verrà chiusa per tutti.' : 'Lascerai la partita in corso.', 'Esci', () => home())
window.onoffline = window.ononline = () => { header(); message(notice) }
window.onbeforeunload = event => {
  if (room?.hosting) { event.preventDefault(); event.returnValue = true }
}
home()
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { updateViaCache: 'none' })
    .catch(() => message('Avvio offline non disponibile su questo dispositivo.'))
}
