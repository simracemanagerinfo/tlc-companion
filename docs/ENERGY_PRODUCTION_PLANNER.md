# Pianificatore energetico e produttivo (Energy & Production Planner)

Decisione di prodotto: 27/12/2026. Requisito approvato: integrare un modulo indipendente che consenta di dimensionare impianti e capire visivamente quali macchinari servono, quanto consumano e per quanto tempo possono funzionare. Non sostituisce la checklist delle missioni.

## Ambito e priorità

- MVP: modalità manuale offline, catalogo tecnico versionato, bilancio elettrico e delle risorse, dimensionamento batterie/pannelli/turbine/serbatoi, autonomia e tempi di riempimento, mappa schematica 2D editabile, salvataggio locale dei progetti e test. Deve funzionare senza importare un save e senza dipendere da servizi remoti.
- Integrare nella UI IT/EN esistente come sezione autonoma. Il percorso P0 delle missioni rimane prioritario; implementare il planner nella tranche P1 del mandato corrente, senza prolungarne la scadenza. Se incompleto, consegnare quanto verificato con backlog esplicito.
- Evoluzione: importare in un progetto separato i macchinari, inventari dei serbatoi, posizioni/orientamenti e connessioni realmente leggibili dal save o da una sorgente diretta autorizzata. Valutare capacità per build, senza promettere dati non provati. Mostrare origine, istante e stato di verifica; separare dati osservati e modifiche del progetto. Non modificare la partita.
- Non simulare trasporto automatico fra località se non esiste nel gioco; collegamenti fra impianti diversi sono manuali o scenari ipotetici esplicitamente marcati. Nessun motore 3D, clonazione grafica del gioco, mod obbligatoria o automazione della partita.

## Flusso utente

1. Creare un progetto (es. nave, raffineria, base) e scegliere build, unità, durata desiderata, margine di sicurezza e scenario giorno/notte.
2. Aggiungere dal catalogo macchinari, produttori, accumulatori e serbatoi, quantità, livello di utilizzo, stato acceso/spento, carica/livello iniziale, eventuali limiti di portata e fonti. Parametri personalizzabili con indicatori di valori modificati.
3. Collegare porte compatibili nello schema 2D, oppure usare il calcolo aggregato rapido con reti dichiarate. Non sommare reti scollegate come se fossero una unica.
4. Vedere bilanci in tempo reale al variare delle quantità, deficit/surplus, autonomia, prossima causa di arresto, raccomandazioni e numero di unità necessarie. Permettere di impostare un obiettivo di produzione o autonomia e calcolare i componenti mancanti.
5. Salvare, duplicare, riaprire e confrontare scenari locali; supportare reset/undo delle modifiche del progetto. Nessun accesso in scrittura alle cartelle di gioco.

## Mappa impianti 2D (requisito MVP)

Vista distinta dalla mappa geografica dei POI: canvas top-down/schematico leggero, navigabile con pan/zoom, fit-to-view, griglia opzionale. Ogni macchina ha un simbolo originale riconoscibile (non asset estratto dal gioco), nome, quantità e stato. Icone specifiche almeno per pannelli, turbine, batterie, generatore, torre di distillazione, serbatoi e consumatori generici; porte di ingresso/uscita e linee direzionali per elettricità, petrolio, gasolio, benzina e altri fluidi/materiali. Legenda con colore, simboli e testo, non solo colore.

- Inserimento e disposizione manuale tramite drag & drop o azioni da tastiera; allineamento e rotazione semplificati; selezione e pannello proprietà con valori e flussi. Collegare/scollegare porte con controllo di tipo e direzione.
- Layout automatico iniziale per impianti numerosi, gruppi/zone e filtri per risorsa; evidenziare rete selezionata e componenti scollegati. Zoom lontano: icona, nome/quantità, indicatore; zoom vicino: flussi e dettagli. La selezione sincronizza la mappa, la lista e il riepilogo.
- Evidenza immediata di deficit, sovraccarico, serbatoio pieno/vuoto, input/output bloccato e valori incerti; mostrare motivo e azione suggerita.
- Le coordinate manuali sono del progetto, non coordinate geografiche della partita. Le posizioni importate, se disponibili, vanno distinte da quelle ipotetiche; non inventare dimensioni, orientamenti o connessioni mancanti. Non dichiarare rappresentazione 1:1 nelle viste schematiche.

## Catalogo e dati

Catalogo di macchine separato da quello di missioni. Record con ID stabile, titolo IT/EN, build/intervallo verificato, porte e direzione, consumo elettrico attivo/idle (kW), produzione elettrica nominale (kW), capacità energetica (kWh), capacità liquidi (L), input/output per risorsa (L/h o unità/h, kg/h quando applicabile), profili di generazione, eventuali limiti di portata e regole di arresto. Ogni parametro ha provenienza, metodo di misura, data, build e stato (`verified`, `estimated`, `unknown`, `user_override`). Non trattare dati ignoti come zero, non usare valori obsoleti come certi, non copiare indiscriminatamente database di terzi. Valori inseriti dall'utente restano locali e modificabili. Protezione spoiler attiva: mostrare macchine note/sbloccate se documentabile o aggiunte esplicitamente dall'utente; in assenza di save offrire categorie generiche e scelta esplicita di visualizzare il catalogo tecnico completo, senza missioni o località nascoste.

Acquisire dati preferibilmente da misure in gioco: flusso sui connettori, differenza di livello dei serbatoi/batterie su un intervallo reale misurato e PECO Grid Scan 2000 ove disponibile. Fonti comunitarie da usare come punto di partenza, da convalidare per build, non come garanzia:
- https://thelastcaretaker.wiki.gg/wiki/Distillation_Tower
- https://thelastcaretaker.wiki.gg/wiki/Large_Electric_Generator
- https://thelastcaretaker.wiki.gg/wiki/Peco_Grid_Scan_2000
- https://thelastcaretakergame.org/guides/electric-generators
- https://thelastcaretakergame.org/guides/cables

Esempi di valori candidati (da verificare su Update 8, non costanti universali): torre 60 kW, 20.000 L/h petrolio → 10.000 L/h gasolio + 3.600 L/h benzina, più plastica; generatore grande fino a 30 kW con 6.000 L/h benzina; piccolo fino a 10 kW con 2.000 L/h. Separare risultati misurati da ipotesi e non confondere kW con kWh né ore reali con orologio accelerato.

## Motore di calcolo e dimensionamento

Modulo puro, deterministico e testabile indipendente dalla UI, da SaveReader e dal ProgressEngine. Input validati, unità esplicite, arrotondare verso l'alto i conteggi di macchine solo a fine calcolo. Gestire zero, null, valori negativi/non finiti, scenari impossibili e risorse incompatibili. Non promettere autonomia infinita quando l'equilibrio è solo stimato.

- Carico medio: somma per rete di quantità × [utilizzo × potenza attiva + (1-utilizzo) × potenza idle]; mostrare anche picco simultaneo. Stati spenti separati. Margine configurabile, senza doppio conteggio.
- Saldo per risorsa: produzione − consumo. Autonomia = scorta utilizzabile / deficit positivo. Tempo riempimento = spazio libero / surplus positivo. Segnalare nessuna variazione con saldo zero e arresto con riserva esaurita o uscita piena, se applicabile. Considerare tutti gli output simultanei e il limite più vicino, non solo il prodotto desiderato. Simulare arresti e ripartenze con intervalli/step e conservazione delle quantità, evitando livelli fuori capacità.
- Batterie: kWh necessari = energia del deficit integrato nell'intervallo desiderato + riserva, tenendo conto dei livelli iniziali, soglia minima, efficienza e limiti di carica/scarica se verificati; mostrare quantità intera per tipo e verificare sia energia sia potenza. In modalità base senza produzione residua: N = ceil(carico kW × ore reali × (1+margine) / kWh utilizzabili per batteria).
- Solare/eolico: distinguere picco nominale da produzione effettiva. Profilo giornaliero a intervalli con potenza solare nulla di notte, eolico variabile, scenari conservativo/medio/favorevole modificabili, durata giorno/notte da configurare o misurare per build. Verificare che produzione copra carico durante il giorno e ricarica prevista per la notte; dimensionare insieme accumulatori e generatori, mostrare eventuali intervalli di deficit nonostante energia giornaliera sufficiente. Non inventare rendimento o meteo: parametri sconosciuti espliciti, risultati condizionali.
- Generatori a combustibile: includere carburante richiesto e disponibilità del serbatoio; se producono anche gas considerare regole di arresto e/o sfiato solo se verificato. Non rappresentare un ciclo petrolio→benzina→elettricità come autosufficiente senza bilancio completo.
- Presentare riepilogo per rete e per risorsa, grafico temporale di carica/consumo, colli di bottiglia, materiali/componenti mancanti se catalogati. Risultati etichettati come stima/simulazione, mai telemetria se non connessi al gioco.

## Criteri di accettazione (test sintetici riproducibili)

| Caso | Esito |
|---|---|
| 3 serbatoi gasolio da 22.000 L ciascuno, 1 benzina da 22.000 L, inizialmente vuoti; torre con rate candidati, alimentazione e input sufficienti, nessun altro consumo | Per ottenere 66.000 L gasolio servono 132.000 L petrolio e si generano 23.760 L benzina; capacità benzina insufficiente di 1.760 L; se entrambe le uscite devono disporre di spazio, blocco prima dell'obiettivo (~61.111 L gasolio). |
| Serbatoio benzina 22.000 L, un generatore con consumo 6.000 L/h a pieno carico | Autonomia 3 h 40 min; meno autonomia aggiungendo generatore, nessun consumo se spento. |
| Carico costante 10 kW, zero produzione per 6 ore reali, batterie sintetiche da 20 kWh utilizzabili, margine 20%, senza perdite | 72 kWh richiesti → 4 batterie; evidenziare se la capacità di scarica non basta. |
| Pannelli con profilo giorno/notte, carico diurno e notturno | Zero solare di notte, deficit coperto solo da accumulo/altre sorgenti; ricarica insufficiente segnalata anche con picco nominale elevato. |
| Due reti scollegate, porte con fluidi incompatibili, dato assente, output pieno | Nessuno scambio implicito fra reti; collegamento invalido rifiutato, incertezza visibile, arresto coerente con regole. |
| Inserimento di macchina, connessione, modifica quantità, salvataggio e riapertura | Schema e lista coerenti, layout e parametri persistiti, bilanci aggiornati; nessuna modifica al gioco. |
| Import non supportato/solo parziale, cambio build e anti-spoiler | Planner manuale disponibile, campi mancanti non inventati, dati non più verificati segnalati, niente contenuto sconosciuto rivelato per errore. |

Aggiungere test unitari del motore, integrazione catalogo/progetto e test UI del flusso manuale; usare fixture sintetiche nella CI. Documentare esito e limiti, distinguendo test algoritmici da validazioni effettive nel gioco. Se la sorgente diretta o il parser non bastano, il modulo manuale rimane utilizzabile.
