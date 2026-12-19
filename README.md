# Gravito

[Gioca a Gravito](https://diegodsdts.github.io/gravito/) da solo o con altri giocatori. Scegli un nome e crea una stanza. Se sei da solo, scegli il numero di turni e premi **Inizia allenamento** per giocare senza punti. Per giocare in gruppo, condividi il codice di cinque caratteri e avvia la partita quando tutti sono entrati. In lobby l’host può attivare **Poli casuali** per estrarre due poli distinti dall’intero mazzo. Con l’interruttore spento si usano le coppie classiche. In entrambe le modalità la posizione dei due poli è casuale.

Trascina le sette parole verso il polo a cui le associ di più. Da tastiera, porta il focus su una carta e spostala con ↑ e ↓. Puoi anche prenderla con Spazio, muoverla e rilasciarla con Spazio o annullare con Esc. Una volta confermato, aspetta gli altri. Nei risultati, le curve collegano ogni parola alla stessa parola nell’ordine del Master. Il numero sulla carta indica lo scarto in posizioni. Con più di due giocatori puoi scegliere chi confrontare con il Master.

La Distanza è la somma degli scarti assoluti delle sette posizioni rispetto al Master del turno, da 0 a 24. Il Master riceve la Distanza più bassa degli altri. Il ruolo passa al giocatore successivo in ordine di ingresso. Vince il totale minore. In due il punteggio è comune.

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

- `src/data/` contiene i CSV originali (250 parole, 100 coppie). Ogni turno estrae due poli secondo la modalità scelta e sette parole distinte, escludendo i poli estratti. Le estrazioni di turni diversi sono indipendenti.
- `src/engine.ts` gestisce fasi, estrazioni, conferme, punteggi e rotazione. Conserva gli ordini separatamente dallo stato pubblico fino all’ultima conferma.
- `src/protocol.ts` definisce i messaggi e valida le richieste. `src/network.ts` collega ciascun ospite al solo host con PeerJS, gestisce codici, ritentativi e sincronizzazione. L’host è il primo Master e rimane il solo responsabile dello stato anche quando il ruolo passa ad altri.
- `src/main.ts`, `src/style.css` e `src/sort.ts` implementano le schermate, il layout e il riordino con Pointer Events, cattura del puntatore e trasformazioni CSS.
- `scripts/cache.mjs` calcola una versione dai contenuti della build e di `src/sw.js`. Il worker aggiorna la cache completa, inclusi i mazzi incorporati nel bundle, ed elimina le versioni precedenti. Una partita già aperta prosegue con il codice caricato. Riapri dopo l’aggiornamento per usare la nuova versione.

## Pubblicazione

In **Settings → Pages → Source** seleziona **GitHub Actions**. Ogni push su `main` avvia `.github/workflows/pages.yml`, che esegue i test unitari, compila e pubblica `dist/`. Puoi anche avviarlo dalla scheda Actions. Per cambiare percorso aggiorna `base` in Vite e `id` nel manifest. Il percorso corrente è `/gravito/`.

## Limiti della rete

Il servizio pubblico di PeerJS è necessario per trovare l’host e negoziare le connessioni. NAT restrittivi e firewall possono richiedere un relay TURN raggiungibile. I server ICE predefiniti di PeerJS non garantiscono copertura né disponibilità. Il prototipo non richiede un account, un database o servizi a pagamento.

Usa il codice con persone di fiducia. L’host vede tecnicamente gli ordini inviati, anche prima della rivelazione. I normali client ricevono solo le conferme finché tutti sono pronti. Lo stato della partita, l’identità della stanza e gli ordini in corso vengono salvati nella sessione della scheda o finestra. Dopo una ricarica, sia l’host sia gli ospiti si riconnettono automaticamente con lo stesso codice e riprendono il turno. Un browser che elimina la sessione può perdere i dati locali. La partita resta sospesa finché l’host è offline o il suo dispositivo è in sospensione. Se un partecipante non torna, l’host può interrompere la partita e ripartire dalla stanza con i presenti.
