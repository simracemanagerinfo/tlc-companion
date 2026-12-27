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

## Deterioramento e manutenzione (requisito P1 del planner)

Obiettivo: confrontare configurazioni non solo per potenza nominale, ma anche per energia effettivamente erogata, affidabilità, autonomia prima della manutenzione e costo in materiali/energia/tempo. Vale per tutti i macchinari con usura documentata; primo confronto tra turbine Whisper/Cyclone/Typhoon e pannelli solari, inclusi Luminor, se noti nel catalogo dell'utente.

### Dati e verifica

- Estendere catalogo e istanze con durabilità attuale/massima (% visualizzata), eventuale usura per ora reale di funzionamento/movimento, dipendenza dal meteo e dallo stato operativo, funzione di resa in relazione alla salute, soglie di arresto, regole e materiali per riparazione (quantità per tipo, energia e tempo se misurabili), soglie configurabili di avviso/manutenzione. Conservare build, provenienza e stato di verifica per ogni campo.
- Le note ufficiali Update 3.5 indicano una riduzione dell'usura delle turbine e una modifica del costo elettrico di riparazione. Esperienze comunitarie riportano manutenzione più frequente delle turbine (anche Typhoon) rispetto ai pannelli. Non trasformare queste osservazioni in tassi precisi, non assumere usura zero per Luminor, né un rapporto lineare universale tra durabilità e output. Verificare su Update 8/build selezionata prima di dichiarare i valori certi.
- Fonti iniziali:
  - https://steamcommunity.com/app/1783560/discussions/0/804596796626077049/?l=english (note ufficiali Update 3.5)
  - https://steamcommunity.com/app/1783560/discussions/0/728028898691023122/ (esperienze Typhoon)
  - https://steamcommunity.com/app/1783560/discussions/0/572667758936959721/ (esperienze usura)
  - https://steamcommunity.com/app/1783560/discussions/0/581684470096299946/ (note ufficiali beta Update 6 sul recupero della simulazione dei moduli lontani; non prova l'usura a gioco chiuso).
- Protocollo di misura: riparare a un livello noto e annotare build, tipo, durabilità iniziale/finale, tempo reale attivo, stato, vento/meteo, posizione relativa (evitare collisioni), output ai connettori, materiali ed energia prima/dopo una riparazione. Ripetere per turbine/pannelli e condizioni differenti. Separare macchine presenti e funzionanti da quelle inattive. Per fenomeni di ricaricamento/catch-up fare prove distinte: rientro dopo allontanamento in gioco, salvataggio/uscita completa/riavvio, controllo a parità di stato. Non assumere simulazione a gioco chiuso o degrado mentre una zona è scaricata senza verifica. Se non è possibile misurare, parametri manuali e scenari ipotetici chiaramente etichettati; valori ignoti non equivalgono a zero.
- Eventuale importazione di durabilità, ultimi stati e materiali disponibili solo se ricavabili in modo verificato dalle fonti già ammesse. Nessuna lettura della memoria non documentata o intervento sul gioco per riparare automaticamente.

### Motore e interfaccia

- Simulare lo stato per macchina nel tempo con profilo di usura definito per build o utente, limitato a [0%,100%]. Applicare alla produzione la funzione di resa documentata/inserita; interrompere solo alle soglie note. Se non nota, mostrare la produzione nominale e dichiarare l'impossibilità di stimare la perdita effettiva; nessuna falsa precisione.
- Calcolare il tempo alla soglia di manutenzione (per modello lineare esplicitamente selezionato: (durabilità attuale − soglia) / perdita percentuale in punti/ora, solo durante gli intervalli previsti dal modello), prossimi interventi su orizzonte configurabile, costo per intervento e aggregato in unità di ciascun materiale, energia e tempo quando noti. Se il costo dipende dal livello di danno, modellare fasce/curve documentate invece di una proporzione arbitraria. Permettere soglia programmata e budget materiali; simulare riparazione solo quando prevista e risorse sufficienti, senza toccare il gioco.
- Confrontare scenario tutto solare + batterie, misto solare/eolico e prevalentemente eolico a parità di carico, margine, profilo meteo/giorno-notte e durata. Mostrare energia utile, deficit residui, numero di componenti, kWh accumulo, tempo di autonomia, perdite di resa, frequenza di interventi e fabbisogno materiali per l'intero orizzonte. Non convertire materiali in valuta inventata e non dichiarare sempre un vincitore con dati mancanti.
- Nella mappa 2D mostrare a colpo d'occhio percentuale di salute e stato (normale, da riparare, critico, ignoto) con simboli/testo oltre al colore; filtro manutenzione, elenco interventi ordinabile per urgenza, proprietà con durabilità e perdita di resa, avvisi confrontabili con gli altri colli di bottiglia. Distinguere salute osservata, inserita e futura simulata.
- La modalità base del planner resta funzionante se mancano dati di usura; consentire di escludere la simulazione di manutenzione dichiarandolo nel riepilogo. Nessuna dipendenza dal parser per il modello manuale.

### Criteri di accettazione aggiuntivi (dati sintetici, non valori del gioco)

| Caso | Esito |
|---|---|
| Turbina sintetica al 100%, perdita lineare 2 punti percentuali/ora di funzionamento, soglia 80% | Manutenzione dopo 10 ore attive; 5 ore attive + 5 spente lasciano 90% se usura configurata solo durante funzionamento. |
| Turbina al 50%, funzione lineare sintetica di resa, 10 kW nominali, meteo al fattore 1 | Produzione 5 kW; il bilancio segnala l'eventuale deficit e aggiorna l'autonomia. Senza funzione verificata/inserita, non dedurre automaticamente 5 kW. |
| 4 interventi previsti, ciascuno con 2 ferro e 1 rame | Budget aggregato 8 ferro e 4 rame; scorta insufficiente segnalata. Con costi ignoti risultato parziale; nessun costo zero inventato. |
| Scenario solare ed eolico con uguale produzione nominale, profilo notturno/meteo e usura differenti | Confronto su energia utile, accumulo, deficit e materiali; niente raccomandazioni assolute se mancano parametri. |
| Durabilità o tasso ignoto, cambio build, rientro dopo gioco chiuso non verificato | Stato ignoto/stima esplicita, nessuna perdita applicata come fatto certo; planner base disponibile. |
| Riparazione simulata, salvataggio/riapertura progetto, filtro mappa 2D | Stato, previsione e budget coerenti; nessuna modifica al salvataggio reale. |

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
