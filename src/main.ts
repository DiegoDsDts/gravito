import { languagePicker, localizePage } from './localize'
import { Game } from './engine'
import { cardLabel, practiceDeck, setRoundCards } from './cards'
import { language, setLanguage, t, translateMessage } from './i18n'
import './style.css'
import { avatar, atmosphere } from './universe'
import { celebrate } from './feedback'
import logo from './logo.svg?raw'
import { Room } from './network'
import { sortable } from './sort'
import { RoundBoards } from './round-boards'
import { maxRoundPoints, closestPair, compareNames, rankingFor } from './scoring'
import { rankingMarkup } from './ranking'
import { colorForGap } from './card-colors'
import { $, escape } from './markup'
import { forgetRoom, restoreOrder, savedRoom, saveOrder, type SavedRoom } from './session'
import { drawModes, defaultDrawMode, type DrawMode, minCards, maxCards, validAIPin, validName, validLanguage, type RevealedWord, type State, type Player } from './protocol'

atmosphere()
const offlinePractice = $('#offline-practice')
const main = $('main')
function codePairs(code: string) {
  return (code.match(/.{1,2}/g) ?? []).map(pair => `<span>${escape(pair)}</span>`).join('')
}
const confirmLabel = () => `${t('Confirm')} <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></svg>`
let practice: Game | undefined
let room: Room | undefined
let currentState: State | undefined
$('#settings-open').onclick = () => $<HTMLDialogElement>('#settings').showModal()
const theme = $<HTMLInputElement>('#theme')
function updateTheme() {
  const light = document.documentElement.classList.contains('light')
  theme.checked = !light
  $<HTMLMetaElement>('meta[name="theme-color"]').content = light ? '#f8f8fb' : '#111218'
}
theme.onchange = () => {
  const light = document.documentElement.classList.toggle('light', !theme.checked)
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
let redraw: () => void

function message(text: string) {
  notice = text
  $('#notice').textContent = navigator.onLine || practice ? translateMessage(text) : t('You are offline.')
}

function show(html: string) {
  main.innerHTML = html
  if (main.querySelector('.home')) main.after(offlinePractice)
  else main.before(offlinePractice)
  window.scrollTo(0, 0)
}
function header() {
  const playing = !!room || !!practice
  offlinePractice.hidden = navigator.onLine || !!practice
  $('#brand').innerHTML = playing ? logo + 'Gravito' :
    `<span class="status">` + (navigator.onLine ? 'Online' : 'Offline') + `</span>`
  const copy = $('#room-code')
  copy.hidden = !room
  copy.innerHTML = codePairs(room?.code ?? '')
  $('#leave').hidden = !playing
  document.documentElement.classList.toggle('in-room', playing)
}

function home(error = '', joining = false) {
  redraw = () => home(notice, joining)
  room?.disconnect()
  room = undefined
  pendingPin = undefined
  updateRanking(undefined)
  const pairDialog = $<HTMLDialogElement>('#pair-dialog')
  if (pairDialog.open) pairDialog.close()
  boardId = ''
  header()
  message(error)
  show(`<section class="home">
    <div class="identity">${logo}<h1>Gravito</h1></div>
    <form id="enter">
      <label for="name">${t('Your name')}</label>
      <input id="name" maxlength="18" autocomplete="nickname" placeholder="${t('Enter your name')}" value="${escape(displayName)}" required>
      ${joining ? `<label for="code">${t('Room code')}</label>
        <input id="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="off" placeholder="564192" title="${t('Enter six digits')}" required value="${escape(code)}">
        <button class="primary">${t('Join room')}</button>
        <button type="button" class="back">${t('Back')}</button>` :
        `<button class="primary"><span class="plus" aria-hidden="true"></span>${t('Create a room')}</button>
        <div class="divider">${t('or')}</div>
        <button type="button" class="outline" id="join"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5"/></svg>${t('Join with code')}</button>`}
    </form>
  </section>`)
  const name = $<HTMLInputElement>('#name')
  name.oninput = () => { displayName = name.value }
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
      name.setCustomValidity(t('Enter your name.'))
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
    update: render,
    notice: text => {
      if (text) clearPendingPin()
      message(text)
    },
    pinRejected: reason => {
      if (!pendingPin) return
      try {
        if (localStorage.getItem(pinKey) === pendingPin) localStorage.removeItem(pinKey)
      } catch {}
      clearPendingPin()
      $('#pin-error').textContent = translateMessage(reason)
      aiDialog.showModal()
    },
    failed: reason => {
      const session = savedRoom()
      if (session) retryRoom(session, reason)
      else home(reason, !!code)
    }
  }, saved)
  message('')
  header()
  showConnecting()
  room.open()
}

function showConnecting() {
  redraw = showConnecting
  show(`<section><h2>${t('Connecting…')}</h2><button class="back">${t('Cancel')}</button></section>`)
  $('.back').onclick = exitRoom
}

function retryRoom(saved: SavedRoom, reason: string) {
  redraw = () => retryRoom(saved, reason)
  message(reason)
  show(`<section class="panel"><h2>${t('Rejoin room')} <span class="code-pairs">${codePairs(saved.code)}</span></h2>
    <button class="primary">${t('Reconnect')}</button><button class="back">${t('Leave room')}</button></section>`)
  $('main .primary').onclick = () => connect(saved)
  $('.back').onclick = exitRoom
}

function nextPracticeRound() {
  if (!practice) return
  practice.next()
  render(practice.state, practice.state.master)
}

offlinePractice.onclick = () => {
  room?.disconnect()
  room = undefined
  pendingPin = undefined
  practice = new Game(displayName || 'Player', practiceDeck)
  header()
  message('')
  nextPracticeRound()
}

function finishPractice() {
  practice = undefined
  boardId = ''
  const saved = savedRoom()
  if (saved) connect(saved)
  else home()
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
    message('Code copied.')
    setTimeout(() => { if (notice === 'Code copied.') message('') }, 1800)
  } catch {
    message('Read the code aloud or copy it manually.')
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
  let hint = ''
  if (!host) hint = t('The host will start the game.')
  else if (bot && !s.aiAvailable) hint = t('GravitAI is unavailable. You can remove it from the room.')
  else if (!canStart) hint = t('Waiting for the other players…')
  else if (solo) hint = t('Solo practice without scoring.')
  const mode = s.drawMode ?? defaultDrawMode
  const labels = { random: t('Random'), balanced: t('Balanced'), close: t('Close links') }
  const hints = {
    random: t('Any word can appear with any pair of poles.'),
    balanced: t('A few clear links, more room for interpretation.'),
    close: t('All words are chosen for the two poles.'),
  }
  const setting = (id: string, label: string, value: number, min: number, max: number) =>
    `<label>${label} ${host ? `<select id="${id}" aria-label="${label}">${Array.from({ length: max - min + 1 }, (_, i) =>
      `<option ${i + min === value ? 'selected' : ''}>${i + min}</option>`).join('')}</select>` : value}</label>`
  show(`<section class="panel">
    <h1>${t('Room')}</h1>
    <p class="muted">${t('Share the code with the other players')}</p>
    <button id="copy" aria-label="${t('Copy code')}"><b class="code-pairs">${codePairs(room!.code)}</b>
      <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.6" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/></svg></button>
    <div class="row game-settings">
      ${setting('round-count', t('Rounds'), s.rounds, 1, 30)}
      ${setting('card-count', t('Cards'), s.cardCount, minCards, maxCards)}
    </div>
    <div class="draw-setting">
      <label class="row">${t('Word draw')} ${host ? `<select id="draw-mode" aria-describedby="draw-hint">${drawModes.map(key =>
        `<option value="${key}" ${key === mode ? 'selected' : ''}>${labels[key]}</option>`).join('')}</select>` : labels[mode]}</label>
      <small id="draw-hint">${hints[mode]}</small>
    </div>
    <div class="row"><b>${t('Players')} (${s.players.length})</b></div>
    ${s.players.map((p, i) => `<div class="row person">
      <span>${avatar(p.name)}${escape(p.name)}${p.id === me ? t(' (you)') : ''}</span>
      ${p.ai ? host ? `<label class="master-option">${t('Always Master')}
        <input type="checkbox" id="permanent-ai" role="switch" ${s.permanentAI ? 'checked' : ''}>
      </label><button id="ai-remove" aria-label="${t('Remove AI')}" title="${t('Remove AI')}">×</button>` :
        `<small>${s.permanentAI ? t('Always Master') : 'AI'}</small>` :
        !p.online && host ? `<button data-remove="${p.id}">${t('Remove')}</button>` :
        `<small>${i === 0 ? 'Host' : p.online ? 'Online' : 'Offline'}</small>`}
      </div>`).join('')}
    ${host && s.aiAvailable && !bot && s.players.length < 20 ? `<button type="button" class="outline" id="ai-add">${t('Add AI')}</button>` : ''}
    ${host ? `<button class="primary" ${canStart ? '' : 'disabled'}>${solo ? t('Start practice') : t('Start game')}</button>` : ''}
    <p class="muted">${hint}</p>
  </section>`)
  $('#copy').onclick = copyCode
  if (host) {
    const rounds = $<HTMLSelectElement>('#round-count')
    const count = $<HTMLSelectElement>('#card-count')
    const permanent = main.querySelector<HTMLInputElement>('#permanent-ai')
    const draw = $<HTMLSelectElement>('#draw-mode')
    const configure = () => room?.configure(+rounds.value, +count.value, !!permanent?.checked, draw.value as DrawMode)
    if (permanent) permanent.onchange = configure
    rounds.onchange = count.onchange = draw.onchange = configure
    $('main .primary').onclick = () => room?.next()
    const add = main.querySelector<HTMLButtonElement>('#ai-add')
    if (add) {
      add.disabled = !!pendingPin
      add.onclick = () => {
        let saved: string | null = null
        try { saved = localStorage.getItem(pinKey) } catch {}
        if (validAIPin(saved)) requestAI(saved)
        else aiDialog.showModal()
      }
    }
    const removeAI = main.querySelector<HTMLButtonElement>('#ai-remove')
    if (removeAI) removeAI.onclick = () => room?.manageAI('ai-remove')
    main.querySelectorAll<HTMLElement>('[data-remove]').forEach(el => el.onclick = () => room?.remove(el.dataset.remove!))
  }
}

async function introducePoles(board: HTMLElement) {
  board.inert = true
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const poles = [...board.querySelectorAll<HTMLElement>('.pole')]
  const bounds = poles.map(pole => pole.getBoundingClientRect())
  const width = Math.max(...bounds.map(b => b.width))
  const scale = Math.min(1.55, (document.documentElement.clientWidth - 32) / width)
  const left = (document.documentElement.clientWidth - width * scale) / 2
  const animations = poles.map((pole, i) => {
    const rect = bounds[i]
    const x = left - rect.left
    const y = (innerHeight - rect.height) / 2 - rect.top + (i ? 1 : -1) * (rect.height * scale / 2 + 10)
    return pole.animate([
      { transform: `translate(${x}px, ${y}px) scale(${scale})` },
      { transform: 'none' }
    ], { delay: 4000, duration: reduced ? 0 : 850, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'backwards' })
  })
  for (const element of board.querySelectorAll(':scope > :not(.pole-slot)')) {
    animations.push(element.animate([{ opacity: 0 }, { opacity: 1 }],
      { delay: reduced ? 4000 : 4450, duration: reduced ? 0 : 400, fill: 'backwards' }))
  }
  let lastTap = -Infinity
  function tap(event: MouseEvent) {
    if (!board.isConnected || !event.detail) return
    if (event.timeStamp - lastTap <= 350) {
      for (const animation of animations) animation.finish()
    }
    lastTap = event.timeStamp
  }
  document.addEventListener('click', tap, true)
  await Promise.all(animations.map(animation => animation.finished))
  document.removeEventListener('click', tap, true)
  board.inert = false
}

function sorting(s: State, self: Player, master: Player) {
  const role = s.players.length === 1 ? t('Practice') : `<strong class="master-badge">${self === master ? t('You are the Master') : 'Master · ' + escape(master.name)}</strong>`
  const fresh = boardId !== s.roundId
  if (fresh) {
    boardId = s.roundId
    order = restoreOrder(s.roundId, s.words)
    pending = false
  }
  if (self.ready) {
    const waiting = s.players.filter(p => !p.ready)
    if (fresh || !main.querySelector('.waiting')) {
      show(`<section class="panel waiting">${logo}<p class="tag">${t('Round')} ${s.turn} ${t('of')} ${s.rounds}</p>
        <h2>${t('Waiting for others')}</h2>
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
    <div class="row"><span class="tag">${t('Round')} ${s.turn} ${t('of')} ${s.rounds}</span>
    ${role}</div>
    <div class="pole-slot"><div class="pole">${escape(cardLabel(s.poles[0]))}</div></div>
    <div id="cards" style="--count:${order.length}">${order.map(word => `<button aria-pressed="false"><i class="body" aria-hidden="true"></i><b>${escape(cardLabel(word))}</b><span></span><i class="grip" aria-hidden="true"></i></button>`).join('')}</div>
    <div class="pole-slot"><div class="pole bottom">${escape(cardLabel(s.poles[1]))}</div></div>
    <div class="sr" id="position" aria-live="polite"></div>
    <button class="primary confirm-order">${confirmLabel()}</button>
    <div id="interrupt"></div>
  </section>`)
  if (fresh) void introducePoles($('.board'))
  sortable($('#cards'), order, () => {
    if (!practice) saveOrder(s.roundId, order)
  })
  const submit = $<HTMLButtonElement>('main .primary')
  if (pending) {
    submit.disabled = true
    submit.textContent = t('Sending…')
  }
  submit.onclick = () => {
    if (pending) return
    if (practice) {
      if (practice.submit(self.id, s.roundId, order)) render(practice.state, self.id)
      return
    }
    pending = true
    submit.disabled = true
    submit.textContent = t('Sending…')
    saveOrder(boardId, order)
    room?.submit(boardId, [...order])
    setTimeout(() => {
      if (s.roundId !== boardId) return
      pending = false
      const button = main.querySelector<HTMLButtonElement>('.confirm-order')
      if (!button) return
      button.disabled = false
      button.innerHTML = confirmLabel()
    }, 5000)
  }
}

let roundBoards: RoundBoards | undefined

function associationMarkup(item: RevealedWord) {
  const versions = item.explanations
  if (!versions) return ''
  const code = versions[language] ? language : Object.keys(versions).find(validLanguage)
  if (!code || !versions[code]) return ''
  return `<p lang="${code}">${escape(versions[code])}</p>${code === language ? '' :
    `<small>${t('New language from next round')}</small>`}`
}

function roundReview(s: State, me: string) {
  if (roundBoards?.roundId !== s.roundId || !roundBoards.root.isConnected) {
    show(`<section class="results">
      <div class="tag">${t('Round')} ${s.turn} ${t('of')} ${s.rounds}</div>
      <h2 id="review-title">${t('Reveal the cards')}</h2>
      <div class="pole">${escape(cardLabel(s.poles[0]))}</div>
      <div class="reveal-boards" tabindex="0" role="region" aria-label="${t('Round boards')}"></div>
      <div class="pole bottom">${escape(cardLabel(s.poles[1]))}</div>
      <aside id="ai-explanation" aria-live="polite" hidden>
        <strong>✦ GravitAI</strong><div></div>
      </aside>
      <div id="recap-controls"></div>
      <div id="interrupt"></div>
    </section>`)
    roundBoards = new RoundBoards($('.reveal-boards'), s, (position, step) =>
      room?.reveal(s.roundId, position, step), item => {
      const panel = $('#ai-explanation')
      panel.hidden = false
      $('#ai-explanation div').innerHTML = associationMarkup(item)
    })
  }
  const aiMaster = s.players.some(p => p.id === s.master && p.ai)
  roundBoards.update(s, me === s.master || (aiMaster && !!room?.hosting))
  if (s.phase !== 'results') return

  $('#review-title').textContent = t('Round results')
  if (room!.hosting) {
    $('#recap-controls').innerHTML = `<button class="primary">${t('Round summary')}</button>`
    $('#recap-controls button').onclick = () => room?.showSummary(s.roundId)
  } else {
    $('#recap-controls').innerHTML = `<p class="muted">${t('Waiting for the host…')}</p>`
  }
}

let lastCelebration = ''
function scoreChart(s: State) {
  const max = maxRoundPoints(s.cardCount)
  return `<ol class="score-chart">${s.roundScores.map((points, index) => {
    const fraction = points / max
    return `<li><span>${t('Round')} ${s.turn - s.roundScores.length + index + 1}</span>
      <div class="track"><div style="width:${fraction * 100}%;background:hsl(${fraction * 133} 60% 59%)"></div></div>
      <b>${points} / ${max}</b></li>`
  }).join('')}</ol>`
}

function roundSummary(s: State) {
  const end = s.turn === s.rounds
  const aiDisabled = !s.aiAvailable && s.players.some(p => p.ai)
  const ranking = rankingFor(s)
  const winners = ranking.filter(p => p.points === ranking[0].points)
  const duo = s.players.length === 2
  const outcome = duo ? t('Total score · ') + ranking[0].points :
    (winners.length > 1 ? t('Tie · ') : t('Winner · ')) + winners.map(p => escape(p.name)).join(', ')
  const pair = duo ? undefined : closestPair(s.results)
  const pairPlayers = pair?.ids.map(id => s.players.find(p => p.id === id)!)
    .sort((a, b) => compareNames(a.name, b.name)) ?? []
  show(`<section class="panel round-summary">
    <div class="tag">${t('Round')} ${s.turn} ${t('of')} ${s.rounds}</div>
    <h2 id="summary-title">${t('Round summary')}</h2>
    ${duo ? scoreChart(s) : pair ? `<button id="pair-open" class="affinity" aria-haspopup="dialog">
      <span class="binary">${pairPlayers.map(p => avatar(p.name)).join('')}</span>
      <strong>${t('Closest pair this round')}</strong>
      <span class="affinity-names">${pairPlayers.map(p => escape(p.name)).join(t(' and '))}</span>
      <span class="muted">${pair.points} ${t('match points')}</span>
      <span class="affinity-action">${t('Compare words →')}</span>
    </button>` : `<div class="affinity">
      <h3>${t('Closest pair this round')}</h3>
      <p>${t('No single pair was the closest match.')}</p>
    </div>`}
    ${end || duo ? `<p class="round-outcome">${outcome}</p>` : ''}
    ${duo ? '' : `<div class="row"><b>${end ? t('Final standings') : t('Standings')}</b><small>${t('Total points')}</small></div>
    ${rankingMarkup(ranking)}`}
    ${s.revealed?.some(item => item.explanations) ? `<details class="ai-history">
      <summary>✦ ${t('GravitAI explanations')}</summary>
      ${s.revealed.filter(item => item.explanations).map(item =>
        `<details><summary>${escape(cardLabel(item.word))}</summary>${associationMarkup(item)}</details>`).join('')}
    </details>` : ''}
    ${room!.hosting ? `<button class="primary" ${!end && (s.players.some(p => !p.online) || aiDisabled) ? 'disabled' : ''}>${end ? t('Back to room') : t('Next round')}</button>`
      : `<p class="muted">${t('Waiting for the host…')}</p>`}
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
  $('#pair-content').innerHTML = `<div class="pole">${escape(cardLabel(state.poles[0]))}</div>
    <div class="pair-boards">
      ${players.map((player, index) => {
        const { order } = state.results.find(result => result.id === player.id)!
        const otherOrder = state.results.find(result => result.id === players[1 - index].id)!.order
        return `<section class="pair-board" aria-label="${escape(player.name)}">
          <h3>${escape(player.name)}</h3>
          <ol class="board-cards">${order.map((word, position) => {
            const gap = Math.abs(position - otherOrder.indexOf(word))
            return `<li style="background-color:${colorForGap(gap, state.words.length)}">${escape(cardLabel(word))}</li>`
          }).join('')}</ol>
        </section>`
      }).join('')}
    </div>
    <div class="pole bottom">${escape(cardLabel(state.poles[1]))}</div>`
  dialog.showModal()
}

function updateRanking(state: State | undefined) {
  currentState = state
  const available = !!state && state.players.length > 2
  $('#ranking-open').hidden = !available
  const dialog = $<HTMLDialogElement>('#ranking-dialog')
  if (!available && dialog.open) dialog.close()
  if (available && dialog.open) $('#ranking-content').innerHTML = rankingMarkup(rankingFor(state))
}

function trainingSummary(s: State) {
  const end = s.turn === s.rounds
  const done = practice ? t('Finish practice') : t('Back to room')
  show(`<section class="panel">
    <div class="tag">${t('Round')} ${s.turn} ${t('of')} ${s.rounds}</div>
    <h2>${end ? t('Practice complete') : t('Round complete')}</h2>
    <button class="primary">${end ? done : t('Next round')}</button>
  </section>`)
  $('main .primary').onclick = () => {
    if (practice) return end ? finishPractice() : nextPracticeRound()
    if (end) room?.reset()
    else room?.next()
  }
}

function render(state: State, me: string) {
  setRoundCards(state.cardLabels)
  redraw = () => {
    // Rebuild translated markup without changing the socket, round or private order.
    main.replaceChildren()
    render(state, me)
  }
  if (pendingPin && state.players.some(player => player.ai)) {
    try { localStorage.setItem(pinKey, pendingPin) } catch {}
    pendingPin = undefined
  }
  updateRanking(state)
  const pairDialog = $<HTMLDialogElement>('#pair-dialog')
  if (pairDialog.open && pairDialog.dataset.roundId !== state.roundId) pairDialog.close()
  if ($('#room-code').textContent !== room?.code) header()
  const master = state.players.find(p => p.id === state.master)!
  if (state.phase === 'lobby') {
    const focused = document.activeElement?.id
    lobby(state, me)
    if (focused === 'round-count' || focused === 'card-count' || focused === 'draw-mode' || focused === 'permanent-ai')
      document.getElementById(focused)?.focus({ preventScroll: true })
    return
  }
  if (state.phase === 'sorting') sorting(state, state.players.find(p => p.id === me)!, master)
  else if (state.players.length === 1) return trainingSummary(state)
  else if (state.phase === 'results' && state.summaryShown) roundSummary(state)
  else roundReview(state, me)
  const absent = state.players.filter(p => !p.online)
  const interrupt = $('#interrupt')
  let controls = absent.length ? `<p>Offline · ${absent.map(p => escape(p.name)).join(', ')}</p>` : ''
  const host = room?.hosting
  const aiStatus = state.aiStatus
  const aiDisabled = !state.aiAvailable && state.players.some(p => p.ai)
  if (aiStatus) controls += `<p role="status">${escape(translateMessage(aiStatus.message))}</p>`
  const showRecovery = host && state.phase === 'sorting' && aiStatus
  if (showRecovery) {
    controls += `${aiStatus.canRetry ? `<button id="ai-retry">${t('Retry AI')}</button>` : ''}
      <button id="ai-abandon">${t('Restart without AI')}</button>`
  }
  interrupt.innerHTML = controls
  if (showRecovery) {
    if (aiStatus.canRetry) $('#ai-retry').onclick = () => room?.manageAI('ai-retry')
    $('#ai-abandon').onclick = () => confirmAction(t('Restart without AI?'),
      t('Scores will reset. Connected players will return to the room.'),
      t('Restart'), () => room?.manageAI('ai-abandon'))
  }
  if (host && ((absent.length && !(state.phase === 'results' && state.turn === state.rounds)) ||
    (aiDisabled && state.phase === 'results' && state.summaryShown && state.turn < state.rounds))) {
    const button = document.createElement('button')
    button.textContent = t('Stop game')
    button.onclick = () => confirmAction(t('Stop the game?'),
      t('Scores will reset. Connected players will return to the room.'),
      t('Stop'), () => room?.reset())
    interrupt.append(button)
  }
}

const pinKey = 'gravito:ai-pin'
let pendingPin: string | undefined
function clearPendingPin() {
  pendingPin = undefined
  const add = main.querySelector<HTMLButtonElement>('#ai-add')
  if (add) add.disabled = false
}

function requestAI(pin: string) {
  const add = main.querySelector<HTMLButtonElement>('#ai-add')
  if (!room || pendingPin || !add) return
  pendingPin = pin
  add.disabled = true
  room.addAI(pin)
}

const aiDialog = $<HTMLDialogElement>('#ai-dialog')
const aiPin = $<HTMLInputElement>('#ai-pin')
$<HTMLFormElement>('#ai-form').onsubmit = event => {
  event.preventDefault()
  message('')
  requestAI(aiPin.value)
  aiDialog.close()
}
aiDialog.onclose = () => {
  aiPin.value = ''
  aiPin.setCustomValidity('')
  $('#pin-error').textContent = ''
}

$('#ranking-open').onclick = () => {
  if (!currentState) return
  $('#ranking-content').innerHTML = rankingMarkup(rankingFor(currentState))
  $<HTMLDialogElement>('#ranking-dialog').showModal()
}
$('#help').onclick = () => $<HTMLDialogElement>('#rules').showModal()
$('#leave').onclick = () => practice
  ? confirmAction(t('Leave practice?'), t('Your practice session will end.'), t('Leave'), finishPractice)
  : confirmAction(t('Leave the room?'), room?.hosting ?
  t('You are the host. The room will close for everyone.') : t('You will leave the current game.'), t('Leave'), exitRoom)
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
languagePicker.onchange = () => {
  if (!validLanguage(languagePicker.value)) return
  setLanguage(languagePicker.value)
  room?.updateLanguage()
  localizePage()
  updateTheme()
  message(notice)
  redraw()
}
localizePage()

const previousRoom = savedRoom()
if (previousRoom) connect(previousRoom)
else home()
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { updateViaCache: 'none' })
    .catch(() => message('Offline startup is unavailable on this device.'))
}
