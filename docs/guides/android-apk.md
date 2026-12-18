# Guida Android: app con contapassi nativo e Health Connect (APK)

L'app Android è la stessa PWA impacchettata con **Capacitor**. In più:

- **conta i passi da sola** con il contapassi del telefono (sensore `TYPE_STEP_COUNTER`), anche con l'app chiusa;
- legge **sonno, piani e passi dell'orologio** da **Health Connect**, dove arrivano Garmin, Samsung Health, Fitbit e altre app.

I passi di ogni giorno sono il **più alto** tra contapassi del telefono e Health Connect (mai la somma: un orologio
e il telefono contano gli stessi passi).

## Garmin → Health Connect

1. Apri **Garmin Connect** → **Altro** → **Impostazioni** → **App collegate / Health Connect**.
2. Attiva la condivisione di **Passi** e **Sonno**.
3. Apri **Health Connect** (su Android 14+ è in Impostazioni → Sicurezza e privacy → Privacy → Health Connect)
   e controlla che Garmin abbia i permessi di scrittura.

## Compilare l'APK

Requisiti (già presenti su questo PC): Node 22, JDK 21, Android SDK.

```bash
npm run build          # build web
npx cap sync android   # copia la build nel progetto Android
cd android
./gradlew assembleDebug
```

L'APK è in `android/app/build/outputs/apk/debug/app-debug.apk`.

> Prima di compilare la versione "vera", crea `.env` con le chiavi Supabase: le variabili `VITE_*` vengono
> incluse nella build. Senza `.env` l'app gira in **modalità demo**, con i dati solo sul telefono.

## Installare l'APK

1. Copia `app-debug.apk` sul telefono (cavo USB, Google Drive, Telegram…), oppure con il telefono collegato:
   `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.
2. Aprilo e consenti **Installa app sconosciute** per l'app da cui lo apri.
3. Apri **Winner for Life** → **Profile → Settings → Data sources → Android**.
4. Tocca **Allow step counting** e consenti **Attività fisica**: da quel momento il telefono conta i passi da solo.
5. (Facoltativo) Tocca **Connect Health Connect** e concedi **Passi**, **Piani** e **Sonno** per sonno, piani e orologio.

## Come funziona

- Il telefono conta i passi con un chip dedicato. Un **servizio sempre attivo** (notifica "Counting your steps") ascolta il
  contapassi e registra ogni lettura appena arriva, giorno per giorno (fuso orario del profilo). Riparte da solo dopo un
  riavvio o un aggiornamento. Si spegne con l'interruttore **Count in real time, even when closed**: allora restano solo la
  lettura all'apertura e il lavoro periodico di Android (**~15 minuti**, il minimo che Android permette).
- **App aperta:** i passi si vedono quasi in diretta (la riga "This phone N" nella scheda Oggi si aggiorna a ogni lettura e
  il totale viene salvato al massimo ogni 2 secondi).
- **Schermo spento:** il contapassi non sveglia il telefono, quindi le letture arrivano a gruppi quando il telefono si sveglia
  (notifiche, rete, schermo acceso). I totali restano esatti, cambia solo quando arrivano al server.
- I passi arrivano nella classifica quasi in diretta con l'app aperta, e con **Sync now** (ultimi 30 giorni; all'apertura
  l'app recupera gli ultimi 7 giorni e riconta anche Health Connect ogni minuto).
- **Con l'app chiusa** il servizio (circa 15 secondi dopo l'ultima lettura) e, in più, il lavoro di ogni ~15 minuti
  **inviano i passi al server** (ultimi 3 giorni), con un token
  personale creato dall'app (nome "Android phone xxxx"). Il server **alza soltanto** il numero del giorno: un telefono che
  conosce solo il proprio contapassi non abbassa mai i passi di Garmin o Health Connect (anche l'app, quando sincronizza,
  non abbassa mai un numero già salvato).
  Si spegne **solo** con l'interruttore **Send steps when the app is closed** (Settings → Data sources → Android): se togli il
  token a mano, l'app ne crea uno nuovo entro un'ora.
  Se il server non fosse aggiornato (vedi sotto), l'interruttore dice *Waiting for the server to be updated* e i passi
  arrivano solo quando apri l'app.
- I passi fatti **prima di dare il permesso** non sono nel contapassi: li recupera Health Connect, se collegato.
- Il sonno: per ogni giorno di risveglio prende la sessione più lunga (i pisolini sono ignorati).
  Conta solo il tempo davvero dormito: le fasi "sveglio" sono escluse.
- Se hai inserito un dato **a mano**, la sincronizzazione **non lo sovrascrive**: conta il più alto dei due.
- Il numero dei passi di un giorno **non scende mai** con la sincronizzazione (se Garmin ha scritto di più, resta quello).

## Perché la scheda Oggi può mostrare un numero più alto del contapassi del telefono

Per ogni giorno conta il numero **più alto** tra: passi inseriti a mano, contapassi di questo telefono, Health Connect,
Garmin, iPhone (stesso account). Se un'altra fonte ha già scritto di più (es. l'iPhone con 4.305), i passi di questo
telefono non si vedono nel totale finché non lo superano. Per non perderli di vista, la scheda Oggi mostra sotto il totale
**This phone N** (solo nell'app Android).

## Se i passi sono zero o troppo pochi

1. **Settings → Data sources → Android**: "Step counter" deve dire *counting*. Se dice *this phone has none*, il telefono
   non ha il sensore: usa Health Connect o l'inserimento a mano.
2. Alcuni telefoni (Xiaomi, Huawei, OnePlus, Samsung) fermano le app in background: Impostazioni → App →
   Winner for Life → Batteria → **Nessuna restrizione**. Senza, il totale resta giusto ma arriva con ritardo.
3. Dopo un **riavvio** del telefono il contatore riparte da zero: i passi tra l'ultima lettura e lo spegnimento si perdono.
4. Per Health Connect: apri **Health Connect → Dati e accesso → Passi** e guarda se un'app scrive i passi di oggi
   (Garmin, Samsung Health, Fitbit…). Se non c'è nessuna app, Health Connect resta vuoto: serve il contapassi del telefono.

## Aggiornare il server (già fatto il 2026-12-18; serve solo se ricrei il progetto)

Una migrazione e la funzione `ingest-health` imparano il campo `source` (etichetta "Android", aumento soltanto).
Non cambia nulla per l'iPhone. Dalla cartella del progetto, già collegata al progetto Supabase:

```bash
npx supabase db push --remote
npx supabase functions deploy ingest-health --project-ref polaqebdiwycachxrdpb --no-verify-jwt
```

L'app controlla da sola che il server sia aggiornato (la risposta contiene `version: 2`) e attiva l'invio al primo
sync successivo (riprova al massimo una volta all'ora).

## Prova del sensore in un minuto (sul telefono vero)

1. Settings → Data sources → Android → **Allow step counting**.
2. Sotto "Step counter: counting" compare la riga **Sensor reading N steps since the phone started · read …**.
   Se dice *No sensor reading yet*, cammina qualche passo e riapri la pagina.
3. Cammina 100 passi, esci e rientra nella pagina: **N** deve salire di circa 100 e il numero dei passi di oggi con lui.
4. Se N non cambia mai, il telefono non dà il sensore a questa app (nessuna lettura = niente passi): dimmelo, con il modello.

## Aggiornare l'app

Ricompila e installa sopra la versione esistente (`adb install -r …`): i dati restano.
Le build di debug sono firmate con la chiave di debug di **questo PC**. Se compili da un altro PC, Android rifiuta
l'aggiornamento e va prima disinstallata la versione vecchia. Per distribuire agli amici in modo stabile, più avanti
conviene creare un keystore di release (non va mai committato: è già in `.gitignore`).
