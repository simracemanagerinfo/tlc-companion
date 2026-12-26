# TLC Companion

Uno strumento indipendente per chi gioca a *The Last Caretaker* su Windows. La domanda a cui vogliamo rispondere è «Posso lasciare questa piattaforma o mi manca ancora qualcosa?».

**Stato del progetto** · Alpha sperimentale in sviluppo. Il lettore offline, il decoder autonomo, il database locale e l'interfaccia sono implementati; il collaudo Windows e il catalogo reale per località sono ancora da validare. Nessuna release pubblicata.

## Cosa vedrà il giocatore

- Una scheda per località con attività confermate, attività in corso e copertura del catalogo.
- Una mappa 2D con filtri e un confronto tra salvataggi dello stesso mondo.
- Modalità senza spoiler attiva al primo avvio. Nomi e dettagli delle attività sconosciute restano nascosti.
- Funzionamento offline, salvataggi aperti in sola lettura e nessuna telemetria.

Una visita, l'avvio di una missione e il completamento di un obiettivo sono eventi diversi. Con un catalogo parziale mostreremo ad esempio «3 attività note completate · copertura parziale». Il 100% richiede un elenco verificato per quella versione del gioco.

## Collaudo e limiti attuali

- Importazione read-only dei formati osservati 30/31 per le build già analizzate; test sintetici ripetibili. La compatibilità con ogni nuovo aggiornamento non è garantita.
- Il decoder Kraken è un helper autonomo con dipendenza lztans 0.1.1; vedere [decoder](decoder/README.md) per provenienza e condizioni della dipendenza. Non richiede una mod del gioco.
- Associazioni locali personali di missione o obiettivo: il valore grezzo di un task **non** è uno stato di completamento. L'editor non è un catalogo completo verificato.
- La mappa mostra soltanto coordinate verificate. In mancanza di coordinate, la lista conserva le località scoperte con etichette neutre e alias privati opzionali.
- Adattatori di eventi e Watchkeeper sperimentali, non attivati nel runtime. Nessuna integrazione ufficiale provata e nessun dato condiviso con modalità online.
- [Istruzioni di sviluppo](app/README.md). La CI costruisce candidati sperimentali, senza release automatiche. Le evidenze Windows da una fixture sintetica non sostituiscono il collaudo di una vera associazione missione-luogo.

## Documentazione

- [Requisiti e priorità](docs/REQUIREMENTS.md)
- [Architettura e fonti dati](docs/ARCHITECTURE.md)
- [Formato dei salvataggi](docs/SAVE_FORMAT.md)
- [Catalogo e criteri di verifica](docs/CATALOG.md)
- [Interfaccia](docs/UI_DESIGN.md)
- [Test](docs/TEST_PLAN.md) e [distribuzione](docs/RELEASE.md)
- [Roadmap](ROADMAP.md) e [sicurezza](SECURITY.md)

Beta previste su GitHub Releases. Versione stabile prevista sul Microsoft Store. Licenza del progetto in valutazione. Non pubblicare salvataggi personali nelle issue.

Unofficial community project. This Windows companion is in development. It aims to track local progress without spoilers. No affiliation with the game developer or publisher.
