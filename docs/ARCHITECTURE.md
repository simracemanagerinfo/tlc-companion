# Architettura proposta

Un'app desktop con interfaccia React e TypeScript, un processo separato per decodifica e normalizzazione e un archivio locale SQLite. Il primo prototipo deve provare lettura e confezionamento Windows prima di fissare runtime e dipendenze. Registrare la decisione con misure di memoria, licenze e risultato su Windows.

## Confini

- SaveReader produce Snapshot con build, versione formato, istante del salvataggio, chiave locale del mondo, stati per questId, dati per taskKey, insiemi delle scoperte e posizioni disponibili. Gli ID sono opachi. Mai usare il nome tradotto come chiave.
- GameEvents è una sorgente opzionale di eventi normalizzati con fonte, sessione, istante, tipo, questId, taskKey, poiId e posizione se disponibili. Dichiarare le capacità effettive per build. Eventi duplicati o fuori ordine non possono sovrascrivere uno stato salvato più recente. Tenere separati dati live provvisori e persistiti.
- Catalog conserva definizioni versionate, riferimenti geografici, relazioni e prove. ProgressEngine confronta questi dati con Snapshot senza accedere ai file. Un mondo può avere più slot manuali. Separare cronologie divergenti dopo il caricamento di un vecchio salvataggio.
- UI riceve una proiezione già filtrata per spoiler. Escludere contenuti nascosti anche da ricerca, espor­tazioni predefinite, descrizioni accessibili e suggerimenti.
- Database fuori dalle cartelle di gioco. Transazione unica per importazione, deduplicazione per contenuto e mondo, migrazioni testate. Non conservare il salvataggio grezzo.

## Ordine di acquisizione

1. Verificare API, SDK, memoria condivisa documentata, stream o log prodotti dal gioco. Raccogliere solo dati minimi. Annotare capacità e versioni effettivamente provate.
2. Se utile valutare un adattatore facoltativo per dati esportati da una mod compatibile. Nessuna installazione automatica. Il client può importare eventi locali validati e limitati in dimensione.
3. Confrontare i salvataggi successivi. Eventi ricostruiti hanno un intervallo temporale e un grado di incertezza. Una posizione presa dopo l'evento non è il luogo dell'evento.
4. Integrazione manuale nel catalogo locale con revisione. Conservare sempre la provenienza.

In caso di conflitto visualizzare un avviso con entrambe le fonti. Per lo stato persistito prevale il salvataggio valido selezionato. Nessun aggiornamento automatico della versione Store fuori dallo Store.

## Planner indipendente

Catalogo tecnico versionato, motore di bilancio puro e deterministico, modello locale dei progetti e del grafo di porte/connessioni separate dal SaveReader/ProgressEngine; UI React/TypeScript per schema 2D. Import eventuale da Snapshot/GameEvents tramite adattatore opzionale con provenienza e campi non disponibili espliciti, nessuna scrittura sul gioco. Vedi [specifica](ENERGY_PRODUCTION_PLANNER.md).
