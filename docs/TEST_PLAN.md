# Collaudo

Usare dati sintetici nella CI. Confrontare in locale i campioni autorizzati senza stampare ID personali. Registrare comandi, ambiente, build ed esito effettivo.

| Caso | Esito atteso |
|---|---|
| Formati 30 e 31 | ID unici, conteggi coerenti con mappa e stati |
| Blocco troncato, lunghezza enorme, ricorsione o formato ignoto | Errore leggibile, nessuna scrittura sul save, ultimo stato valido conservato |
| Salvataggio in corso, notifiche duplicate | Attesa di stabilità, tentativi limitati e un solo import |
| Cambio profilo, rollback, partita diversa | Nessun confronto automatico fra mondi incompatibili |
| Missione vicino ad A con azione a B | A suggerito come attivazione, B conteggiato solo dopo prova |
| Due POI vicini, nave distante dal giocatore o attivazione remota | Nessuna attribuzione automatica |
| Tutto completato con catalogo parziale o totale zero | Nessun 100% |
| Build nuova o prerequisiti sconosciuti | Copertura sospesa e osservazioni conservate |
| Evento live duplicato, assente o fuori ordine | Nessun doppio conteggio, lettura offline disponibile |
| Spoiler e cambio IT/EN | Nessuna anticipazione in ricerca, mappa, esportazione o accessibilità |
| Avvio senza rete, installazione, aggiornamento e rimozione | Funzioni locali disponibili e file del gioco invariati |

Misurare tempi e picco di memoria su una partita grande. Confrontare hash dei salvataggi prima e dopo a gioco chiuso. Testare una nuova missione e un completamento con coppie prima/dopo quando disponibili. Elencare le prove non eseguite.

## Planner energetico e produttivo

Aggiungere alla CI i casi sintetici elencati nella [specifica del planner](ENERGY_PRODUCTION_PLANNER.md#criteri-di-accettazione-test-sintetici-riproducibili), test di indipendenza dal save, persistenza, accessibilità e regressione della protezione spoiler. Registrare separatamente misura reale per build e correttezza matematica dei test sintetici.

Includere anche i [test di deterioramento e manutenzione](ENERGY_PRODUCTION_PLANNER.md#criteri-di-accettazione-aggiuntivi-dati-sintetici-non-valori-del-gioco): salute, soglie, stato operativo, resa, budget riparazioni e scenari a dati ignoti. Separare misure con macchina attiva, rientro in zona e riavvio a gioco chiuso; documentare i risultati non verificati.
