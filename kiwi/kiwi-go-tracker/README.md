# Kiwi Go Tracker — PWA

Tracker personale PWA, progettato per smartphone. Include profilo locale, configuratore 3D procedurale con modello sottile in metallo e serbatoio superiore traslucido, registrazioni giornaliere, cooldown, calendario, heatmap, storico pod e stime di spesa.

## Avvio locale

1. Estrai la cartella.
2. Su Windows fai doppio clic su `start-local.bat` (richiede Python 3). In alternativa esegui `python -m http.server 8000` nella cartella.
3. Apri `http://localhost:8000`.

## Installazione PWA

Pubblica l'intera cartella su un hosting HTTPS. Apri l'URL dal browser del telefono e scegli **Installa app** su Android oppure **Condividi → Aggiungi alla schermata Home** su iOS.

## Database: serve?

Per provare l'app su un solo browser non serve creare un database esterno: i profili, le registrazioni e lo storico sono salvati in `localStorage`. Il login attuale è un profilo locale dimostrativo, non un account utilizzabile da più dispositivi; cancellando i dati del browser si possono perdere anche le registrazioni. La password viene derivata con PBKDF2 prima del salvataggio, ma gli altri dati locali non sono cifrati.

Per utenti reali, sincronizzazione tra iPhone e Android, backup e accesso multi-dispositivo è consigliabile un backend. **Supabase** è una scelta semplice: autenticazione gestita, database PostgreSQL e Row Level Security. Struttura minima suggerita: `profiles`, `devices`, `puff_logs`, `pods` e `user_settings`. Ogni tabella contenente dati personali deve avere policy che permettano a un utente di leggere e modificare solo le proprie righe. Le chiavi segrete del backend non vanno mai inserite nel codice frontend.

## Note tecniche

- Three.js e OrbitControls vengono caricati on demand da CDN; se non sono disponibili, resta visibile il modello CSS di fallback.
- Il modello 3D è illustrativo e non è un file CAD o una replica dimensionale certificata del prodotto.
- La stima di circa 1.000 tiri per pod è un valore configurabile di riferimento, non una misura reale.
- Il tracker è pensato per osservare e ridurre gradualmente un comportamento, non per suggerire un livello sicuro di consumo. Le stime non sono cliniche.

## File principali

- `index.html`, `styles.css`, `theme.css`: shell e UI
- `app.js`: profili e logica funzionale
- `three-scene.js`: scena Three.js e modello procedurale
- `manifest.json`, `service-worker.js`: installazione PWA e cache offline
- `icons/`: logo, icone SVG e icone PWA
