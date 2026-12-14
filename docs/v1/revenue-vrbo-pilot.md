# Prova di rilevazione Vrbo

Il comando `revenue:vrbo-pilot` chiede a SerpApi il totale del soggiorno per ciascun ID Vrbo, con date e numero di adulti espliciti. Non scrive sul database di Horizon, non modifica tariffe e non invia notifiche.

## Configurazione locale

1. Generare la chiave nel proprio account SerpApi.
2. Impostare `SERPAPI_API_KEY` come variabile d’ambiente o aggiungerla a `.env.local` nella cartella di Horizon. Non condividere la chiave in chat, nel terminale o nel repository.
3. Eseguire il comando dalla cartella `horizon-app` con gli ID confermati. Gli ID di questo esempio sono segnaposto. Ogni esecuzione comporta una richiesta per coppia annuncio e occupazione.

```powershell
npm run revenue:vrbo-pilot -- --check-in 2027-01-15 --check-out 2027-01-17 --for-4 111111,222222,333333 --for-8 111111,222222,444444 --out ..\vrbo-rilevazione-1.json
```

Per il secondo passaggio usare date e ID identici, un nuovo file di uscita e `--previous ..\vrbo-rilevazione-1.json`. Il confronto distingue rilevazioni troppo vicine da variazioni su prezzi rilevati almeno un’ora dopo, riferiti allo stesso alloggio, date e numero di adulti. Se un prezzo non arriva, non deduce che l'alloggio sia venduto o che valga zero.

I totali sono quelli esposti da Vrbo. La prova non certifica le condizioni di cancellazione. Prima di attivare avvisi su Horizon, verificare che le offerte siano confrontabili, ricontrollare il campione in fasce diverse e convalidare l’ambiente di esecuzione. Riferimento tecnico: [SerpApi Vrbo Property](https://serpapi.com/vrbo-property-api).
