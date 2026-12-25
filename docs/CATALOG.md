# Catalogo indipendente

Una missione può iniziare in un luogo, richiedere operazioni in altri e terminare altrove. Un obiettivo può essere globale o accettare diverse destinazioni alternative.

## Record

| Entità | Campi essenziali |
|---|---|
| POI | id stabile, alias per build, titolo localizzato, coordinate opzionali e sistema di riferimento |
| Missione | assetId, intervallo di build verificato, titolo opzionale, prerequisiti noti |
| Obiettivo | questId, taskKey, regola di completamento verificata, gruppo di alternative |
| Relazione | obiettivo o missione, poiId, ruolo, fonte, evidenza, build, stato di revisione |
| Copertura | poiId, categoria, build, parziale o verificata, giustificazione e revisore |

Ruoli separati per attivazione, azione, consegna e semplice osservazione. Ammettere più relazioni. Tenere le correzioni dell'utente in un livello locale reversibile.

## Procedura sul campo

1. Registrare posizione del giocatore, ora e stato prima dell'avvicinamento. Se disponibile solo la nave, dichiararlo. Registrare attraversamento dell'area e nuova missione come eventi separati.
2. Confrontare il primo stato successivo. Se una sola località compatibile è vicina nell'intervallo, suggerire un collegamento di attivazione. Conservare distanza, incertezza e alternative. Calibrare soglie su osservazioni reali per build.
3. Se ci sono più luoghi, un salto temporale, teletrasporto, cambio slot, caricamento o sblocco remoto, lasciare il caso irrisolto. Mai scegliere solo il punto più vicino.
4. Verificare con identificatore esplicito, prova controllata o osservazioni indipendenti revisionate. Ripetere per l'azione e la consegna. L'avvio vicino al molo non dimostra che la missione si svolga lì.
5. Un'associazione manuale è valida per la vista personale. Per includerla nel catalogo condiviso servono prova riproducibile, provenienza e revisione. Nessun salvataggio nel contributo.

## Calcolo

Deduplicare attività per identità e vincoli alternativi. Contare solo obiettivi locali applicabili e confermati. Escludere le semplici attivazioni dal totale delle azioni. Se copertura, prerequisiti o stato sono incerti, mostrare conteggi noti e indicare cosa resta da verificare. Zero attività note non equivale a completamento. Mostrare una percentuale solo con copertura verificata, denominatore positivo e stati interpretabili. Un aggiornamento sconosciuto sospende la certificazione di copertura senza cancellare le osservazioni precedenti.
