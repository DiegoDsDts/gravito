import { validLanguage, type Language } from './protocol'

const italian = {
  'GravitAI is always the Master': 'GravitAI è sempre il Master',
  'Only human players score points': 'Solo i giocatori umani ottengono punti',
  'GravitAI explanations': 'Spiegazioni di GravitAI',
  'Select a revealed card to read its explanation.': 'Tocca una carta scoperta per rileggere la spiegazione.',
  'New language from next round': 'Nuova lingua dal prossimo turno',
  'Sounds': 'Suoni',
  'Settings': 'Impostazioni',
  'Night mode': 'Modalità notte',
  'Haptic feedback': 'Feedback aptico',
  'Offline practice': 'Allenamento offline',
  'Finish practice': 'Termina allenamento',
  'Leave practice?': 'Uscire dall’allenamento?',
  'Your practice session will end.': 'L’allenamento terminerà.',
  'You are offline.': 'Sei offline.',
  ' (you)': ' (tu)',
  ' and ': ' e ',
  'AI access code': 'Codice di accesso AI',
  'Add': 'Aggiungi',
  'Add AI': 'Aggiungi AI',
  'Add GravitAI': 'Aggiungi GravitAI',
  'Arrange seven words between two poles and see how closely you match the other players.': 'Ordina sette parole tra due poli e scopri quanto sei in sintonia con gli altri giocatori.',
  'Back': 'Indietro',
  'Back to room': 'Torna alla stanza',
  'Cancel': 'Annulla',
  'Choose a name other than GravitAI.': 'Scegli un nome diverso da GravitAI.',
  'Classic pairs': 'Coppie classiche',
  'Close': 'Chiudi',
  'Closest pair this round': 'Coppia più affine del turno',
  'Code already in use. Try again.': 'Codice già in uso. Riprova.',
  'Code copied.': 'Codice copiato.',
  'Compare words →': 'Confronta le parole →',
  'Confirm': 'Conferma',
  'Connecting…': 'Connessione in corso…',
  'Connection failed. Check your network and try again.': 'Connessione non riuscita. Verifica la rete e riprova.',
  'Connection lost. Reconnecting…': 'Connessione interrotta. Riconnessione in corso…',
  'Copy code': 'Copia codice',
  'Copy room code': 'Copia codice stanza',
  'Create a room': 'Crea una stanza',
  'Enter eight digits': 'Inserisci otto cifre',
  'Enter six digits': 'Inserisci sei cifre',
  'Enter your name': 'Inserisci il tuo nome',
  'Enter your name.': 'Inserisci il tuo nome.',
  'Final standings': 'Classifica finale',
  'Got it': 'Ho capito',
  'GravitAI did not respond. The host can retry or restart without AI.': 'GravitAI non ha risposto. L’host può riprovare o ricominciare senza AI.',
  'GravitAI is sorting the words…': 'GravitAI sta ordinando le parole…',
  'GravitAI is temporarily unavailable or has reached its usage limit.': 'GravitAI è al momento indisponibile o ha raggiunto il limite di utilizzo.',
  'GravitAI is unavailable. You can remove it from the room.': 'GravitAI non è disponibile. Puoi rimuoverla dalla stanza.',
  'Invalid AI code or too many attempts. Try again in a few minutes.': 'Codice AI non valido o troppi tentativi. Riprova tra qualche minuto.',
  'Invalid action.': 'Azione non valida.',
  'Invalid name or request.': 'Nome o richiesta non validi.',
  'Invalid name.': 'Nome non valido.',
  'Join room': 'Entra nella stanza',
  'Join with code': 'Entra con codice',
  'Language': 'Lingua',
  'Leave': 'Esci',
  'Leave room': 'Esci dalla stanza',
  'Leave the room?': 'Uscire dalla stanza?',
  'Name already taken. Choose another.': 'Nome già in uso. Scegline un altro.',
  'Next round': 'Prossimo turno',
  'No points lost': 'Nessun punto perso',
  'No single pair was the closest match.': 'Nessuna coppia è stata più affine delle altre.',
  'Offline startup is unavailable on this device.': 'Avvio offline non disponibile su questo dispositivo.',
  'Pair comparison': 'Confronto della coppia',
  'Players': 'Giocatori',
  'Practice': 'Allenamento',
  'Practice complete': 'Allenamento completato',
  'Random poles': 'Poli casuali',
  'Read the code aloud or copy it manually.': 'Comunica il codice a voce o copialo manualmente.',
  'Reconnect': 'Riconnetti',
  'Rejoin room': 'Rientra nella stanza',
  'Remove': 'Rimuovi',
  'Remove AI': 'Rimuovi AI',
  'Restart': 'Ricomincia',
  'Restart without AI': 'Ricomincia senza AI',
  'Restart without AI?': 'Ricominciare senza AI?',
  'Retry AI': 'Riprova AI',
  'Reveal card': 'Scopri carta',
  'Reveal the cards': 'Scoprite le carte',
  'Room': 'Stanza',
  'Room code': 'Codice stanza',
  'Room full.': 'Stanza piena.',
  'Room not found. Check the code.': 'Stanza non trovata. Controlla il codice.',
  'Round': 'Turno',
  'Round boards': 'Plance del turno',
  'Round complete': 'Turno completato',
  'Round results': 'Risultati del turno',
  'Round summary': 'Riepilogo del turno',
  'Rounds': 'Turni',
  'Rules': 'Regolamento',
  'Scores will reset. Connected players will return to the room.': 'I punteggi verranno azzerati. I giocatori connessi torneranno nella stanza.',
  'Sending…': 'Invio…',
  'Session no longer available.': 'Sessione non più disponibile.',
  'Session opened in another tab.': 'Sessione aperta in un’altra scheda.',
  'Share the code with the other players': 'Condividi il codice con gli altri giocatori',
  'Solo practice without scoring.': 'Da solo, senza punteggio.',
  'Standings': 'Classifica',
  'Start game': 'Inizia partita',
  'Start practice': 'Inizia allenamento',
  'Stop': 'Interrompi',
  'Stop game': 'Interrompi partita',
  'Stop the game?': 'Interrompere la partita?',
  'The game has already started. Wait for the next one.': 'Partita già iniziata. Aspetta la prossima.',
  'The host will start the game.': 'L’host avvierà la partita.',
  'The room has been closed.': 'La stanza è stata chiusa.',
  'Tie · ': 'Parità · ',
  'Total points': 'Punti totali',
  'Total score · ': 'Punteggio totale · ',
  'Two poles drawn separately': 'Due poli estratti separatamente',
  'Waiting for others': 'Aspettiamo gli altri',
  'Waiting for the host…': 'In attesa dell’host…',
  'Waiting for the other players…': 'In attesa degli altri giocatori…',
  'Winner · ': 'Vince · ',
  'You are the Master': 'Sei il Master',
  'You are the host. The room will close for everyone.': 'Sei l’host. La stanza verrà chiusa per tutti.',
  'You will leave the current game.': 'Lascerai la partita in corso.',
  'Your name': 'Il tuo nome',
  'match points': 'punti di affinità',
  'of': 'di',
  'or': 'oppure',
  'point lost': 'punto perso',
  'points': 'punti',
  'points lost': 'punti persi',
  'position': 'posizione',
}

export type { Language }
const storageKey = 'gravito:language'

function initialLanguage(): Language {
  const saved = localStorage.getItem(storageKey)
  if (validLanguage(saved)) return saved
  const preferred = navigator.language.split('-')[0]
  return validLanguage(preferred) ? preferred : 'en'
}

export let language = initialLanguage()

export function setLanguage(next: Language) {
  language = next
  localStorage.setItem(storageKey, next)
}

export function t(key: keyof typeof italian): string {
  return language === 'it' ? italian[key] : key
}

// Only translate known server or connection notices, never user-provided names.
export function translateMessage(text: string) {
  return Object.hasOwn(italian, text) ? t(text as keyof typeof italian) : text
}
