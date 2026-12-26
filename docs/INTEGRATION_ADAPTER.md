# Adattatore locale di eventi — contratto sperimentale v1

**Stato:** validatore e accumulatore in memoria sperimentali implementati in `app/src/integration/eventAdapter.ts`. Non esiste ancora un produttore convalidato su Update 8. Il lettore dei salvataggi resta la sorgente primaria e indipendente. Nessuna mod installata, redistribuita o richiesta.

## Confine

Un eventuale produttore esterno consegna un file JSON UTF-8 esplicitamente selezionato dall'utente, non un server remoto. Il Companion legge il file, non lo modifica e non esegue comandi del produttore. Nessun accesso alla memoria del gioco, plugin obbligatorio, account o telemetria. Il bridge può essere disabilitato senza perdere l'import dei salvataggi.

Le capability sono un **contratto di trasporto dichiarato**, non una prova che la build del gioco le supporti. La configurazione locale associa un produttore/versione/build a capacità *verificate* e alla provenienza (ufficiale, esportazione facoltativa di terzi, osservazione manuale); un campo nel JSON non può promuovere autonomamente l'origine a ufficiale. Nessuna capacità dichiarata dimostra copertura esaustiva del catalogo. File e ID sono dati opachi, mai testo attendibile, URL da seguire o codice da eseguire.

## Busta

Un oggetto JSON completo, senza compressione o encoding alternativi:

| Campo | Tipo e vincoli |
|---|---|
| schemaVersion | intero esatto 1 |
| producerId | token ASCII non vuoto 1–64, alfabeto A–Z a–z 0–9 . _ - |
| producerVersion | token come sopra |
| gameBuild | token stringa esatto, mai comparato numericamente con versione formato save o Steam build |
| sessionId | UUID casuale v4 per singolo caricamento mondo; nuova sessione su reload, rollback, cambio mondo/build/producer |
| worldKey | chiave opaca senza dati personali (stringa ID 1–256) o null; null non autorizza il join automatico |
| capabilities | insieme senza duplicati dei seguenti: position-player, position-ship, poi-transition, quest-status, task-progress, relation-reported |
| events | array 0–1000 eventi |

Ogni evento contiene seq (intero 1..9007199254740991, monotono all'interno di una sessione), observedAt (ISO 8601 UTC YYYY-MM-DDTHH:mm:ss[.SSS]Z, data valida), timeBasis (game-observed oppure capture), type e payload coerente. Se l'ora è dell'acquisizione successiva all'evento reale, usare capture; vietato stimare retroattivamente un istante esatto. L'ora d'importazione viene aggiunta dal Companion.

## Eventi

I payload contengono solo i campi previsti per il tipo. Gli ID sono stringhe 1–256 caratteri, senza controlli, path assoluti, separator NUL, e chiavi composite di tipo/asset quando serve; non rinominare per traduzione.

| type | capability | payload |
|---|---|---|
| position | position-player oppure position-ship in base a actor | actor (player/ship), x,y,z (numeri finiti), unit (m/cm), frame (ID 1–64), uncertaintyM (numero finito non negativo o null) |
| poi-transition | poi-transition | poiId, transition (enter/exit), actor=player. Solo se fonte osserva direttamente il passaggio, non da una posizione catturata dopo. |
| quest-status | quest-status | questId, status (notStarted/inProgress/completed/failed/unknown); nessun poiId implicito |
| task-progress | task-progress | questId, taskKey, value (uint32, dato grezzo senza semantica di completamento implicita) |
| relation-reported | relation-reported | questId, poiId, taskKey opzionale, role (activation/action/turnIn/observation). Solo relazione esplicita fornita dalla fonte; non sintetizzare dalla vicinanza. |

Coordinate non confrontabili tra frame o unità diverse finché trasformazione non è verificata; posizione della nave non sostituisce quella del giocatore.

Esempio **puramente sintetico**, non cattura di gioco:

```json
{
  "schemaVersion": 1,
  "producerId": "synthetic.test",
  "producerVersion": "0.1",
  "gameBuild": "synthetic-build",
  "sessionId": "a0b1c2d3-e4f5-4a67-b890-0123456789ab",
  "worldKey": null,
  "capabilities": ["poi-transition", "quest-status"],
  "events": [
    {"seq": 1, "observedAt": "2026-01-01T10:00:00Z", "timeBasis": "game-observed", "type": "poi-transition", "payload": {"poiId": "test-location-a", "actor": "player", "transition": "enter"}},
    {"seq": 2, "observedAt": "2026-01-01T10:00:02Z", "timeBasis": "game-observed", "type": "quest-status", "payload": {"questId": "test-quest-a", "status": "inProgress"}}
  ]
}
```

Questo esempio non attribuisce il compito a test-location-a: mancano worldKey, stato precedente, verifica delle capability, contesto e controllo negativo. Al massimo è una successione di osservazioni da rivedere.

## Convalida obbligatoria all'ingresso

- File locale ordinario, massimo 4 MiB misurato prima di allocare e durante la lettura; max profondità JSON 12; rifiutare encoding invalido, duplicati di chiave, tipi errati, numeri non finiti, caratteri di controllo, chiavi extra e versioni sconosciute. Nessun JSON parziale. Limiti prudenziali, non derivati dal gioco.
- Leggere dopo stabilità dimensione/modifica e verificare stabilità dopo lettura; se cambia, retry limitato e stato precedente. Mai usare file che il produttore sta ancora scrivendo. Produrre in file temporaneo e sostituire atomicamente la propria esportazione è responsabilità del produttore.
- Enforce payload schema + capability dichiarata; rifiutare o mettere in quarantena buste incompatibili prima di trasformarle; non importare metà busta. Errori redatti (categoria/riga/conteggio, non ID o dati).
- Dedup per (producerId, producerVersion, gameBuild, sessionId, seq). Stesso contenuto normalizzato = duplicato ignorato; stesso ID con contenuto diverso = conflitto, isolare la sessione, mantenere evidenza precedente e richiedere revisione. Persistenza e dedup nella stessa transazione.
- Conservare high-water seq e lacune. Ordine logico per seq, non file-arrival. Eventi tardivi possono colmare evidenza storica solo, mai sovrascrivere uno stato live più recente. Nessun confronto cross-session, clock rollback o sequenza ripartita senza nuovo ID. Dopo lacune/restart o build sconosciuta il feed è incompleto, non inventare eventi assenti.
- Separare sessione live dal mondo e slot persistiti. Un mondo non verificato richiede conferma esplicita della continuità con lo snapshot. Non correlare per mera uguaglianza di ID o timestamp fra mondi. Caricamento più vecchio crea nuova cronologia.
- Solo feed verificato e recente può fornire una proiezione provvisoria, esplicitamente indicata. TTL configurato con misure per capability, mai derivato da una costante arbitraria per inferire un evento. Interruzione/ritardo/ignoto: indicare dato non aggiornato, vista persistita conservata. Nessun evento live cambia stato autorevole dello snapshot né certifica copertura.
- Stato persistito prevalente. Se un dato live differisce, mostrare differenza (solo se visibile per policy spoiler) e mantenere le fonti separate. Un completamento persistito non torna in corso per un pacchetto tardivo.

## Stato del modulo sperimentale

- API pure `parseEnvelope(Uint8Array | string)`, `createAdapterState()`, `applyEnvelope(state, envelope)`, `acceptEnvelope(state, input)`: convalidano l’intera busta e riducono osservazioni in uno stato locale in memoria, separato da Snapshot e Catalog. Non leggono file o rete e non scrivono nel gioco. L’adattatore **non è collegato automaticamente al runtime desktop**. Il futuro lettore file e il database devono applicare stabilità, transazione persistente, TTL, conferma mondo e proiezione spoiler prima dell’utilizzo.
- Stessa sessione: identità produttore, versione, build, worldKey e capability immutabili; un cambio richiede nuovo sessionId. Conflitto su seq o identità isola l’intera sessione senza accettare parte della busta. Osservazioni tardive conservano solo evidenza storica; `highWater` non diminuisce. Gli intervalli mancanti sono compressi, non array di seq. Regressione dell’orologio entro la stessa timeBasis marca incertezza.
- Per evitare accumulo indefinito: 16 sessioni, 10.000 eventi per sessione e 20.000 complessivi in memoria. Superamento restituisce `limitExceeded` senza eviction silenziosa e senza perdere dedup. Prima di un feed reale prolungato serve persistenza e back-pressure esplicita, non un reset automatico.
- Test: `cd app && node --test tests/eventAdapter.test.mjs` (Node 24 nativo per TypeScript). 23 casi sintetici verificati sul cloud Linux con Node 24.24.0, typecheck strict ES2022 superato. Nessuna prova del gioco o di avvio Windows. I test su effettiva lettura file stabile, TTL, persistenza, correlazione e policy spoiler end-to-end appartengono all’integrazione applicativa successiva.

## Correlazione e protezione spoiler

La proposta di relazione activation usa soltanto una transizione *nuova* di missione tra due osservazioni ordinate dello stesso mondo confermato, dello stesso profilo e build, con un intervallo noto. Richiede una sola località compatibile, posizione del giocatore verificata, qualità temporale sufficiente, assenza di reload/teletrasporto/evento remoto/gap e calibratura sul campo; altrimenti nessuna proposta. Una posizione post-evento, un ID scoperto o il flag completed non sono prova di ruolo action. Per action e turnIn servono prove proprie; gestire alternative e relazioni multipli. I suggerimenti non entrano nei totali finché non confermati. Una correzione locale è personale, reversibile, non dimostra copertura.

L'UI riceve una proiezione già filtrata per mondo selezionato e spoiler attivo; non renderizzare ID grezzi, nomi, coordinate o descrizioni di missioni/POI non scoperti. Escludere contenuto nascosto anche da ricerca, contatori rivelatori, suggerimenti, export default, mappe, titoli e accessibilità. Nessun raw feed nei log o CI, nessuna rete. I dati normalizzati rimangono nel database locale cancellabile separatamente dai salvataggi.

## Test da implementare prima di attivare il bridge

| Caso sintetico | Atteso |
|---|---|
| Busta valida, ma build/capability non verificata | lettura consentita come osservazione, non stato autorevole né prova |
| Stesso evento ripetuto e file ripollato | nessun nuovo conteggio |
| Stesso seq con payload diverso | conflitto isolato, nessuna promozione |
| seq 5 arriva prima di 4 | evidenza lacuna e replay storico, nessun rollback live |
| Salvataggio più recente di un evento | stato persistito immutato |
| Feed scaduto/cambio sessione/worldKey null | live non affidabile, nessun join automatico |
| Nave in A, giocatore in B | nessuna correlazione usando posizione nave |
| Nuova quest con due POI compatibili/teletrasporto/gap | irrisolto |
| Quest attivata in A e azione confermata in B | A non conteggiata come azione; B sì, se task e stato verificati |
| Due task alternativi, copertura parziale | niente doppio conteggio, niente 100% |
| Campo ignoto, duplicate key, file troncato/troppo grande, NaN, ID con controllo | errore redatto, transazione nulla, stato precedente |
| Fonte contiene missione/POI non scoperti | nessun dato nascosto in vista, ricerca, export o accessibilità |
| Lettura con game chiuso/bridge assente | import offline continua |

Nessun test di questa specifica attesta compatibilità con un produttore reale. L'attivazione richiede prova indipendente su build esatta, piano controllato e autorizzazione per eventuale terza parte.

## Watchkeeper: importazione sperimentale di una singola osservazione

Ispezione del tag [v0.1.0-beta.12](https://github.com/DirtNasty1/Watchkeeper/releases/tag/v0.1.0-beta.12): documentazione e formato pubblico (`quests.lua`, `bridge.lua`, `ports.js`). Le righe di quest sono lette da strutture dinamiche di stato del giocatore; non enumerano necessariamente tutte le missioni. Le guide statiche sul percorso non corrispondono agli ID interni delle singole azioni. Nessuna relazione quest/task/POI esplicita, lista di luoghi per task, chiave mondo autorevole o build del gioco risulta esportata.

`app/src/integration/watchkeeperObservation.ts` accetta **solo una copia locale volontariamente selezionata** di un pacchetto JSON compatibile con il formato osservato nelle fonti, senza chiamare o installare Watchkeeper/UE4SS. È un lettore interoperabile originale; nessun codice GPL, asset o catalogo del terzo incluso. Non è integrato in UI, IPC, database, monitor o distribuzione. Eseguire i test con `cd app && node --test tests/watchkeeperObservation.test.mjs` (Node 24).

- Il tempo UTC e la seq del pacchetto rappresentano la scrittura dell'istantanea; la lista di quest viene campionata separatamente e può restare cached. Non costruire eventi di attivazione, cambio stato o ingresso POI partendo dai pacchetti; non scambiare la seq del produttore per seq per-evento.
- `sourceSession` (stringa numerica dell'esportatore) non prova la continuità del mondo. `gameBuild`, `worldKey`, `questSampleAt` restano null. La posizione del giocatore è distinta dalla nave, sempre frame non verificato, senza conversione. Posizione nulla del pawn senza nave è incerta, non un luogo visitato.
- Le righe di quest sono identità opache e task index/value grezzi. `rawStatus` resta osservazione non validata, `status` normalizzato è sempre unknown: l'esportatore può ricorrere a un ordine enum di una build precedente. I task non ricevono stati di completamento. Lista assente o vuota è indisponibile, non totale zero.
- Rifiuto schema, chiavi duplicate, ID duplicati, dimensione oltre 4 MiB, profondità oltre 12, 2.048 righe quest, massimo 256 task per quest e 25.000 task complessivi, tempo/coordinate invalidi. Non trattenere campi veicolo accessori, payload interi o titoli/narrazione. Tutte le osservazioni sono unverified e coverage unknown, mai proiettate su Snapshot e Catalog. I futuri lettori file devono misurare stabilità prima/dopo; scrittura dell'esportatore non atomica e feed vecchio possono produrre dati parziali o obsoleti.

Stato: unit test sintetici **12/12** del lettore, più **23/23** del precedente validatore, Node 24.24.0; TypeScript 7.1.2 strict con `allowImportingTsExtensions` (noEmit). Questo non certifica un formato prodotto su una partita reale, una relazione locale, la compatibilità Update 8 o l'avvio Windows. Prima di attivare serve la prova runtime autorizzata, il confronto su snapshot reali e l'intero percorso di protezione spoiler/documentazione precedentemente descritto. La modalità offline continua senza questa sorgente.
