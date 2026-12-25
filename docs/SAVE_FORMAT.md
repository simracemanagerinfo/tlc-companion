# Lettura dei salvataggi

Verifica preliminare su quattro file di partita. Due versioni interne osservate, 30 e 31. Il numero di versione del formato è distinto dalla versione commerciale e da GameBuildLastUpdate.

## Contenitore osservato

Blocchi consecutivi. Nei campioni ogni intestazione occupa 49 byte. Offset relativi in little endian.

| Offset | Dato |
|---|---|
| 0 | C1 83 2A 9E 22 22 22 22 |
| 8 | dimensione nominale 131072, uint64 |
| 16 | byte 02 osservato |
| 17 e 25 | lunghezze compressa e decompressa, uint64 |
| 33 e 41 | seconda coppia di lunghezze da confrontare |
| 49 | dati Kraken |

Verificare limiti, dimensioni residue e somme senza overflow prima di allocare. Imporre limiti globali anche all'output decompresso. Decodificare ciascun blocco e concatenare fino a fine file. Atteso GVAS all'inizio. Nessuna garanzia che altre varianti usino questi offset. Selezionare un decoder verificato e chiarirne le condizioni di distribuzione prima di includerlo.

## Struttura logica

Leggere header GVAS e proprietà tipizzate, mai dipendere da offset assoluti o contare stringhe nel file. Nei campioni i tipi hanno descrittori annidati con numero di figli. Validare lunghezze, profondità, indici, terminatori, conteggi e limiti della proprietà padre. Saltare proprietà ignote solo se delimitate in modo affidabile.

- GameProgress contiene dati per mondo. Quests → QuestState è una mappa PrimaryAssetId → VoyageQuestData. La chiave include PrimaryAssetName. Conservare anche il tipo.
- Status distingue FVoyageQuestStatus::Completed e ::InProgress. Conservare enum ignoti. Non dedurre lo stato da bFinished di un nodo logico.
- TaskProgress associa chiavi byte a valori uint32. La semantica varia e va provata. Conservare LastUpdate, startTime, PersistentLogicResults e PersistentLogicPersistentData per analisi mirate. Un valore positivo non garantisce il completamento.
- Discovered → EVoyageDiscoveryGroup::Location → DataAssets elenca scoperte. Item, Profession e GameVersion sono gruppi separati. Scanned è una mappa distinta.
- Locators contiene Flags e PathPoints. Una lista vuota non fornisce coordinate. Non associare per indice ai luoghi scoperti. Verificare trasformazioni, unità e assi con punti di riferimento reali.
- PersistentActors può occupare quasi tutto il file. Evitare la materializzazione completa per leggere lo stato delle missioni. Esaminare PersistentSubsystems separatamente.

I file analizzati non dimostrano un elenco esaustivo di missioni né un legame diretto fra tutte le missioni e le località.
