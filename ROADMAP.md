# Roadmap

- [x] Lettura sperimentale di quattro salvataggi nei formati 30 e 31.
- [x] Ricognizione delle sorgenti dirette: nessuna API ufficiale verificata; mod opzionali documentate, adapter sintetici. Nessuna associazione reale confermata.
- [x] Lettore integrato e decoder autonomo, confronto cronologico e regressioni; importazioni reali verificate in Linux.
- [ ] Catalogo versionato e primo caso reale per luogo: editor locale manuale per quest/task implementato, prova reale ancora necessaria.
- [x] Mappa, lista, dashboard e protezione spoiler in italiano e inglese implementate; coordinate e denominatori non inventati. Smoke Windows verificato; collaudo ridimensionamento e macchina reale ancora da chiudere.
- [x] Build e smoke Windows nativo/unpacked/portable Alpha 2 verificati; candidato portable e MSIX unsigned dev creati (artifact CI, nessuna release).
- [ ] Collaudo reale del gioco, installazione/aggiornamento MSIX, audit licenze e firma. Nessuna beta completa finché manca prova reale della relazione locale.
- [x] Candidato Alpha 3, pianificatore P1: bilanci, autonomia, dimensionamento, manutenzione, schema 2D editabile e progetti locali ([specifica](docs/ENERGY_PRODUCTION_PLANNER.md)).
- [x] Alpha 4: discovery radice e sottocartelle, import automatico all'avvio, diagnostica e monitoraggio del file; Windows CI PASS.
- [ ] Collaudo manuale P1 e calibrazione parametri reali di produzione, consumi e usura. Smoke Windows di bilancio/persistenza verificato su [CI Alpha 3](https://github.com/simracemanagerinfo/tlc-companion/actions/runs/52100694994).
- [ ] Beta GitHub autorizzata, feedback e versione stabile Microsoft Store.
