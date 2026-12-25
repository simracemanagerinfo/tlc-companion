# Distribuzione

Beta tramite GitHub Releases contrassegnate come pre-release. Stabili tramite Microsoft Store in MSIX. Nella pagina delle versioni stabili inserire il collegamento allo Store quando disponibile. Aggiornamenti Store gestiti dal relativo canale.

Prima del rilascio verificare licenza del progetto, dipendenze, decoder, catalogo, marchi e risorse originali. Documentare build ripetibile, lockfile, commit, note IT/EN, compatibilità, limiti, checksum e test Windows. Il checksum verifica l'integrità rispetto al valore distribuito. Documentare lo stato della firma della beta.

Provare su Windows pulito accesso in sola lettura alla cartella reale dei salvataggi anche nel pacchetto MSIX, importazione manuale, aggiornamento e disinstallazione. Verificare che pacchetti e log non contengano dati personali, salvataggi o segreti. Preparazione degli artefatti separata dalla pubblicazione, che richiede approvazione del responsabile.
