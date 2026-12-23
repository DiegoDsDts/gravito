# Gravito

Scegli un nome e crea una stanza. Se sei da solo puoi allenarti senza punteggio. Condividi il codice a sei cifre per invitare altri giocatori. L’host può aggiungere **Gravito IA** con il codice di accesso anche per giocare in due con l’IA. L’host scopre le carte quando l’IA è Master. La spiegazione di Gravito IA appare sotto le plance, una parola alla volta. In lobby l’host può attivare **Poli casuali** per estrarre due poli distinti dall’intero mazzo. Con l’interruttore spento si usano le coppie classiche. In entrambe le modalità la posizione dei due poli è casuale.

Trascina le sette parole verso il polo a cui le associ di più. Da tastiera, porta il focus su una carta e spostala con ↑ e ↓. Puoi anche prenderla con Spazio, muoverla e rilasciarla con Spazio o annullare con Esc. Quando tutti hanno confermato, il Master scopre le carte nell’ordine 1, 7, 2, 6, 3, 5, 4. La stessa parola si scopre nelle plance di tutti. Tra una rivelazione e l’altra, raccontatevi a voce perché avete scelto quelle posizioni, a partire dal Master.

Il numero sulla carta indica lo scarto in posizioni. Il colore va dal verde per una posizione identica al rosso per lo scarto massimo. Per ogni parola, il Master usa il colore dello scarto più piccolo tra gli altri giocatori. Se le plance sono più larghe dello schermo, scorri in orizzontale per vedere gli altri giocatori. La plancia del Master resta visibile.

La Distanza è la somma degli scarti assoluti delle sette posizioni rispetto al Master del turno, da 0 a 24. Il punteggio del turno è 24 meno la Distanza. Con 24 punti gli ordini coincidono. Il Master riceve il punteggio più alto tra quelli degli altri giocatori. Il ruolo passa al giocatore successivo in ordine di ingresso. Vince chi accumula più punti. In due il punteggio è comune.

La **Classifica** è consultabile dalla barra in alto durante la partita e mostra il totale dei turni conclusi. Dopo le plance, l’host apre il **Riepilogo del turno**, che mostra la classifica aggiornata e confronta gli ordini di tutte le coppie. La coppia più affine ottiene il valore più alto con la formula 24 meno la Distanza tra i suoi due ordini, anche quando il Master non è nella coppia. In caso di parità al primo posto, nessuna coppia viene indicata come più affine. Tocca il riquadro della coppia per confrontare i due ordini senza punteggi. Nel confronto, il colore di una parola dipende dallo scarto tra i due giocatori. Questo confronto non assegna punti in classifica. I nomi della coppia e quelli dei giocatori a pari punti in classifica appaiono in ordine alfabetico.

## Installazione

Apri l’indirizzo HTTPS in Chrome su Android e scegli **Installa app** o **Aggiungi alla schermata Home** dal menu. Su iPhone o iPad usa Safari, **Condividi → Aggiungi alla schermata Home** e, se presente, attiva **Apri come app web**. Avvia Gravito dall’icona. Dopo il primo caricamento online la schermata iniziale e le regole funzionano anche senza connessione.

## Architettura

Un solo Worker, `gravito`, serve la PWA e riceve i WebSocket su `/api/rooms/<codice>` alla stessa origine. Ogni dispositivo apre una connessione verso il server, anche se usa una rete diversa dagli altri. L’host controlla l’avanzamento della partita. Non deve esporre porte né ospitare il server.

Ogni stanza ha un Durable Object `GameRoom` con SQLite, fino a 20 partecipanti e una scadenza dopo 24 ore di inattività. Lo stato persistente comprende sessioni, ordini privati e operazione IA. Il server convalida i comandi e invia solo lo stato pubblico, con le posizioni di ciascuna parola a partire dalla sua rivelazione. Gli ordini completi arrivano solo nei risultati.

Il browser conserva il token della sessione e la bozza nella scheda corrente. In caso di interruzione, torna nella stessa scheda. Puoi ricaricarla. Se l’host perde definitivamente la sessione, occorre creare una nuova stanza. Il codice a sei cifre permette l’ingresso nella lobby a chi lo conosce. Condividilo solo con chi gioca.

Il Worker limita per IP e per sede Cloudflare i tentativi di creazione a 20 al minuto e le altre connessioni a 120 al minuto. Sono limiti approssimativi. Ogni socket accetta fino a 40 comandi in una finestra di 10 secondi. I ping automatici non contano.

## Sviluppo e verifiche

Con Node.js 24, dalla radice del progetto, esegui questi comandi.

```sh
npm ci
npm run build
npm run dev
```

Apri http://127.0.0.1:8787 e ricostruisci la PWA dopo le modifiche. Non servono account Cloudflare o OpenAI per lo sviluppo locale.

```sh
npm test
npm run build
npx wrangler deploy --dry-run
npm run test:rooms
npm run test:ai
npx playwright install --with-deps chromium
GRAVITO_TEST_AI_MOCK=1 npm run test:e2e
```

Le suite locali usano workerd e SQLite. La configurazione in `tests/` sostituisce la chiamata al provider e contiene solo dati fittizi. Non pubblicarla. Per usare un browser già installato imposta `CHROMIUM_PATH`. Per la verifica di installabilità imposta `PWA_CHROMIUM_PATH` al percorso di Chrome o Chromium completo.

## Prima pubblicazione su Cloudflare

1. Crea e verifica il tuo account Cloudflare. In **Workers & Pages** registra il sottodominio gratuito `workers.dev` dell’account se richiesto. In **Workers & Pages → Overview** copia l’**Account ID**. Non occorre creare manualmente un Worker, un database o un progetto Pages.
2. In **My Profile → API Tokens → Create Token** crea un token personalizzato. Seleziona **Account → Workers Scripts → Edit** e limita **Account Resources** al solo account di Gravito. Salva il token alla creazione. Per questo indirizzo non servono permessi DNS o Workers Routes.
3. In GitHub, nel repository ufficiale, apri **Settings → Secrets and variables → Actions**. In **Secrets → New repository secret** salva il token come `CLOUDFLARE_API_TOKEN`. In **Variables → New repository variable** salva l’ID come `CLOUDFLARE_ACCOUNT_ID`. L’ID abilita il job di pubblicazione. Non inserire questi valori nei file del progetto.
4. Dopo aver verificato la pull request, uniscila a `main`. Il workflow **Gravito** verifica il progetto e pubblica il Worker, gli asset e le classi SQLite definite in `wrangler.jsonc`. Se hai configurato l’account dopo il merge, usa **Actions → Gravito → Run workflow → main**. Ogni successivo push su `main` ripete i controlli prima del deploy. Le pull request eseguono solo i controlli. Non collegare un secondo sistema di build su Cloudflare.
5. In **Actions → Gravito → deploy** leggi l’URL effettivo, nella forma `https://gravito.<sottodominio>.workers.dev`. Usa questo indirizzo per tutti, anche per l’IA. Prova a completare un turno con un telefono su rete mobile e un altro su Wi-Fi, poi ricarica entrambe le schede.
6. Lascia attivo GitHub Pages fino a verifica conclusa. Rimuovere il vecchio workflow lascia online l’ultima pubblicazione. I due indirizzi hanno stanze, cache e sessioni separate. Fai finire le partite già avviate, condividi il nuovo link e reinstalla la PWA dal nuovo indirizzo. Solo allora usa **Settings → Pages → Unpublish site** in GitHub per ritirare la vecchia versione.

## IA facoltativa

Puoi fermarti al punto precedente. L’IA appare solo con tutti i valori richiesti. Per abilitarla, in **Workers & Pages → gravito → Settings → Variables and Secrets** aggiungi questi tre valori come **Secret** e applica le modifiche con **Deploy**. Restano nel Worker anche ai successivi deploy tramite GitHub.

| Nome | Valore |
| --- | --- |
| `OPENAI_API_SECRET` | Chiave di un progetto OpenAI dedicato con accesso alla Responses API e al modello scelto |
| `GRAVITO_AI_ACCESS_PIN` | Otto cifre casuali, inclusi eventuali zeri iniziali. Condividi solo il PIN con gli host autorizzati |
| `AI_PRICING` | `gpt-6-luna:<input>:<output>`, sostituendo i due segnaposto con le tariffe massime verificate in nanodollari per token |

Controlla [le tariffe ufficiali](https://developers.openai.com/api/docs/pricing/) applicabili al tuo progetto per il livello standard. Moltiplica i prezzi in USD per milione di token per 1000 e arrotonda ciascun risultato per eccesso all’intero positivo. Per l’input usa la tariffa più alta applicabile, inclusa l’eventuale scrittura in cache. Se non hai dati certi, lascia `AI_PRICING` assente. I numeri delle simulazioni non sono un listino. Il server controlla formato e corrispondenza del modello, ma non può verificare il contratto del provider o gli aggiornamenti di prezzo.

Il modello predefinito è GPT-6 Luna. Per cambiarlo modifica `AI_MODEL` in `wrangler.jsonc` e aggiorna l’identificativo e le due tariffe in `AI_PRICING`. Finché non coincidono, l’IA resta inattiva. Scegli solo modelli di testo con fatturazione per token compatibili con Responses, output strutturato, `reasoning.effort=none` e i limiti indicati sotto. Per disattivare l’IA imposta `AI_ENABLED` a `"false"` nella configurazione o rimuovi la chiave dal Worker. Le richieste già partite possono terminare.

- Il Durable Object condiviso `AIBudget` blocca nuovi accessi dopo 5 PIN errati per stanza o 30 complessivi negli ultimi 10 minuti. Le partite già autorizzate proseguono.
- Il provider riceve solo istruzioni, ruolo dell’IA, poli e sette parole. Non riceve nomi, PIN, codici stanza o risposte degli altri. Il server valida le sette posizioni distinte e le spiegazioni, mostrate una alla volta.
- Il registro condiviso prenota prima di ogni tentativo il costo di 8192 token in ingresso e 768 in uscita, con un corpo massimo di 4096 byte. Il limite giornaliero è di 60 tentativi e 2 USD stimati, con azzeramento a mezzanotte UTC. Solo consumi validi entro i limiti riducono la prenotazione. Il calcolo dipende dalle tariffe e dai limiti verificati. Controlla anche i consumi sul portale OpenAI. Il limite non copre Cloudflare o altre applicazioni.
- Per un primo collaudo a pagamento puoi impostare `AI_ACCEPTANCE` a `"true"` prima di configurare i segreti. Questo aggiunge un tetto cumulativo di 3 tentativi e 5 USD stimati, sempre nel limite giornaliero. Ripristina `"false"` per l’uso normale.
- Dopo 12 secondi la richiesta scade. In caso di errore l’host può riprovare una volta con una nuova prenotazione o ricominciare senza IA. Una chiamata interrotta da un riavvio non viene ripetuta automaticamente.
