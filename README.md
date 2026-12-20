# Gravito

[Gioca a Gravito](https://diegodsdts.github.io/gravito/) da solo o con altri giocatori. Scegli un nome e crea una stanza. Se sei da solo, scegli il numero di turni e premi **Inizia allenamento** per giocare senza punti. Per giocare in gruppo, condividi il codice di sei cifre e avvia la partita quando tutti sono entrati. In lobby l’host può attivare **Poli casuali** per estrarre due poli distinti dall’intero mazzo. Con l’interruttore spento si usano le coppie classiche. In entrambe le modalità la posizione dei due poli è casuale.

Trascina le sette parole verso il polo a cui le associ di più. Da tastiera, porta il focus su una carta e spostala con ↑ e ↓. Puoi anche prenderla con Spazio, muoverla e rilasciarla con Spazio o annullare con Esc. Quando tutti hanno confermato, il Master scopre le carte nell’ordine 1, 7, 2, 6, 3, 5, 4. La stessa parola si scopre nelle plance di tutti. Tra una rivelazione e l’altra, raccontatevi a voce perché avete scelto quelle posizioni, a partire dal Master.

Il numero sulla carta indica lo scarto in posizioni. Il colore va dal verde per una posizione identica al rosso per lo scarto massimo. Per ogni parola, il Master usa il colore dello scarto più piccolo tra gli altri giocatori. Se le plance sono più larghe dello schermo, scorri in orizzontale per vedere gli altri giocatori. La plancia del Master resta visibile.

La Distanza è la somma degli scarti assoluti delle sette posizioni rispetto al Master del turno, da 0 a 24. Il punteggio del turno è 24 meno la Distanza. Con 24 punti gli ordini coincidono. Il Master riceve il punteggio più alto tra quelli degli altri giocatori. Il ruolo passa al giocatore successivo in ordine di ingresso. Vince chi accumula più punti. In due il punteggio è comune.

La **Classifica** è consultabile dalla barra in alto durante la partita e mostra il totale dei turni conclusi. Dopo le plance, l’host apre il **Riepilogo del turno**, che mostra la classifica aggiornata e confronta gli ordini di tutte le coppie. La coppia più affine ottiene il valore più alto con la formula 24 meno la Distanza tra i suoi due ordini, anche quando il Master non è nella coppia. In caso di parità al primo posto, nessuna coppia viene indicata come più affine. Tocca il riquadro della coppia per confrontare i due ordini senza punteggi. Nel confronto, il colore di una parola dipende dallo scarto tra i due giocatori. Questo confronto non assegna punti in classifica. I nomi della coppia e quelli dei giocatori a pari punti in classifica appaiono in ordine alfabetico.

## Installazione

Apri l’indirizzo HTTPS in Chrome su Android e scegli **Installa app** o **Aggiungi alla schermata Home** dal menu. Su iPhone o iPad usa Safari, **Condividi → Aggiungi alla schermata Home** e, se presente, attiva **Apri come app web**. Avvia Gravito dall’icona. Dopo il primo caricamento online la schermata iniziale e le regole funzionano anche senza connessione.

## Sviluppo e test

Servono Node.js 24 e npm. Dalla radice del progetto esegui:

```sh
npm ci
npm run dev
```

Apri http://localhost:5173/gravito/ in più schede. Usa localhost o HTTPS per le API che richiedono un contesto sicuro. Il server di sviluppo usa PeerJS Cloud per impostazione predefinita. Per prove locali senza signaling pubblico puoi eseguire `npx peerjs --host 127.0.0.1 --port 9100` e, in un secondo terminale, `VITE_SIGNAL_PORT=9100 npm run dev -- --host 127.0.0.1`.

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run preview
```

La build controlla i tipi, genera `dist/` e include il service worker. In anteprima apri http://localhost:4173/gravito/. I test Playwright avviano autonomamente signaling locale, Vite e anteprima sulle porte 9100, 5180 e 4180. Fermare prima altri servizi su queste porte. Usano contesti browser indipendenti e canali WebRTC. Con Chromium già installato puoi impostare `CHROMIUM_PATH` al suo eseguibile e `PWA_CHROMIUM_PATH` a una versione desktop completa per il test del manifest.

## Struttura

- `src/data/` contiene i CSV con le parole e le coppie di poli. Ogni turno estrae due poli secondo la modalità scelta e sette parole distinte, escludendo i poli estratti. Le estrazioni di turni diversi sono indipendenti.
- `src/engine.ts` gestisce fasi, estrazioni, conferme, punteggi e rotazione. Conserva gli ordini separatamente dallo stato pubblico e trasmette solo la posizione delle parole già scoperte fino al riepilogo finale.
- `src/protocol.ts` definisce i messaggi e valida le richieste. `src/network.ts` collega ciascun ospite al solo host con PeerJS, gestisce codici, ritentativi e sincronizzazione. L’host è il primo Master e rimane il solo responsabile dello stato anche quando il ruolo passa ad altri.
- `src/main.ts`, `src/style.css`, `src/sort.ts` e `src/round-boards.ts` gestiscono schermate, riordino e plance della rivelazione.
- `scripts/cache.mjs` calcola una versione dai contenuti della build e di `src/sw.js`. Il worker aggiorna la cache completa, inclusi i mazzi incorporati nel bundle, ed elimina le versioni precedenti. Una partita già aperta prosegue con il codice caricato. Riapri dopo l’aggiornamento per usare la nuova versione.

## Pubblicazione

In **Settings → Pages → Source** seleziona **GitHub Actions**. Ogni push su `main` avvia `.github/workflows/pages.yml`, che esegue i test unitari, compila e pubblica `dist/`. Puoi anche avviarlo dalla scheda Actions. Per cambiare percorso aggiorna `base` in Vite e `id` nel manifest. Il percorso corrente è `/gravito/`.

## Limiti della rete

Il servizio pubblico di PeerJS è necessario per trovare l’host e negoziare le connessioni. NAT restrittivi e firewall possono richiedere un relay TURN raggiungibile. I server ICE predefiniti di PeerJS non garantiscono copertura né disponibilità. Il prototipo non richiede un account, un database o servizi a pagamento.

Usa il codice con persone di fiducia. L’host vede tecnicamente gli ordini inviati, anche prima della rivelazione. I normali client ricevono le conferme e, durante la rivelazione, le posizioni delle sole parole scoperte. Lo stato della partita, l’identità della stanza e gli ordini in corso vengono salvati nella sessione della scheda o finestra. Dopo una ricarica nella stessa scheda, sia l’host sia gli ospiti si riconnettono con lo stesso codice e riprendono il turno. I tentativi automatici si mettono in pausa quando il browser è offline e ripartono al ritorno della rete. Un browser che elimina la sessione può perdere i dati locali. La partita resta sospesa finché l’host è offline o il suo dispositivo è in sospensione. Se un partecipante non torna, l’host può interrompere la partita e ripartire dalla stanza con i presenti.
