# TLC Companion

Uno strumento indipendente per chi gioca a *The Last Caretaker* su Windows. La domanda a cui vogliamo rispondere è «Posso lasciare questa piattaforma o mi manca ancora qualcosa?».

**Stato del progetto** · **Alpha 0.1.0-alpha.4**: lettore offline, decoder autonomo, database, UI e planner energetico/produttivo indipendente implementati. Build, 135 test automatici e smoke Windows nativo/unpacked/portatile con fixture sintetiche verificati; il catalogo reale per località e i parametri del planner restano da validare. Nessuna release pubblicata.

## Cosa vedrà il giocatore

- Importazione automatica del salvataggio più recente all'avvio, inclusi file alla radice SaveGames; diagnostica e conteggi visibili. Account.sav escluso, nessuna modifica ai salvataggi.
- Una scheda per località con attività confermate, attività in corso e copertura del catalogo.
- Una mappa 2D con filtri e un confronto tra salvataggi dello stesso mondo.
- Pianificatore energetico/produttivo, schema 2D e manutenzione; progetti manuali separati dal save, valori ignoti/estimati espliciti.
- Modalità senza spoiler attiva al primo avvio. Nomi e dettagli delle attività sconosciute restano nascosti.
- Funzionamento offline, salvataggi aperti in sola lettura e nessuna telemetria.

Una visita, l'avvio di una missione e il completamento di un obiettivo sono eventi diversi. Con un catalogo parziale mostreremo ad esempio «3 attività note completate · copertura parziale». Il 100% richiede un elenco verificato per quella versione del gioco.

## Collaudo e limiti attuali

- Importazione read-only dei formati osservati 30/31 per le build già analizzate; test sintetici ripetibili. La compatibilità con ogni nuovo aggiornamento non è garantita.
- Il decoder Kraken è un helper autonomo con dipendenza lztans 0.1.1; vedere [decoder](decoder/README.md) per provenienza e condizioni della dipendenza. Non richiede una mod del gioco.
- Associazioni locali personali di missione o obiettivo: il valore grezzo di un task **non** è uno stato di completamento. L'editor non è un catalogo completo verificato.
- La mappa mostra soltanto coordinate verificate. In mancanza di coordinate, la lista conserva le località scoperte con etichette neutre e alias privati opzionali.
- Adattatori di eventi sperimentali. Import manuale locale del JSON Watchkeeper in Impostazioni (solo aggregati, memoria, forget); nessuna relazione o stato autorevole dedotto, nessuna mod installata, nessun feed live verificato.
- [CI Windows Alpha 4](https://github.com/simracemanagerinfo/tlc-companion/actions/runs/52149769924) e [candidato sperimentale Alpha 4](https://github.com/simracemanagerinfo/tlc-companion/actions/runs/52149769924/artifacts/17992586411): smoke importazione automatica dal percorso standard simulato, rilettura senza duplicati, UI e portable verificati. Quattro campioni privati rielaborati in Linux, nessun dato personale pubblico; prova reale Windows ancora da eseguire. Artifact scade il 3 gennaio 2027.
- [CI Windows Alpha 3](https://github.com/simracemanagerinfo/tlc-companion/actions/runs/52100694994) e [candidato sperimentale](https://github.com/simracemanagerinfo/tlc-companion/actions/runs/52100694994/artifacts/17972238227): smoke planner senza save, configurazione sintetica, calcolo, SQLite e riapertura renderer, anche in EXE portable. Misure reali del gioco, interazioni manuali e installazione MSIX ancora da verificare. L'artifact CI scade il 3 gennaio 2027.
- [Istruzioni di sviluppo](app/README.md). La [CI Windows di Alpha 2](https://github.com/simracemanagerinfo/tlc-companion/actions/runs/51975041470) ha verificato l'avvio nativo del portable EXE e l'import di fixture sintetiche (save e Watchkeeper). Il pacchetto MSIX dev non firmato è stato creato e l'archivio verificato, ma non installato. La CI costruisce candidati sperimentali, senza release automatiche. Le evidenze Windows da una fixture sintetica non sostituiscono il collaudo di una vera associazione missione-luogo.

## Documentazione

- [Requisiti e priorità](docs/REQUIREMENTS.md)
- [Architettura e fonti dati](docs/ARCHITECTURE.md)
- [Formato dei salvataggi](docs/SAVE_FORMAT.md)
- [Catalogo e criteri di verifica](docs/CATALOG.md)
- [Interfaccia](docs/UI_DESIGN.md)
- [Pianificatore energetico e produttivo](docs/ENERGY_PRODUCTION_PLANNER.md)
- [Test](docs/TEST_PLAN.md) e [distribuzione](docs/RELEASE.md)
- [Roadmap](ROADMAP.md) e [sicurezza](SECURITY.md)

Beta previste su GitHub Releases. Versione stabile prevista sul Microsoft Store. Licenza del progetto in valutazione. Non pubblicare salvataggi personali nelle issue.

Unofficial community project. This Windows companion is in development. It aims to track local progress without spoilers. No affiliation with the game developer or publisher.
