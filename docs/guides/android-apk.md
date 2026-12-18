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

- Il telefono conta i passi con un chip dedicato; l'app ne legge il totale **ogni ~15 minuti anche con l'app chiusa**
  (lavoro periodico di Android) e lo salva sul telefono giorno per giorno (fuso orario del profilo).
- I passi arrivano nella classifica quando **apri l'app**, quando torna in **primo piano** e **ogni minuto** mentre
  è aperta (e con **Sync now**, ultimi 30 giorni). Con l'app chiusa i passi si contano ma **non vengono ancora inviati**.
- I passi fatti **prima di dare il permesso** non sono nel contapassi: li recupera Health Connect, se collegato.
- Il sonno: per ogni giorno di risveglio prende la sessione più lunga (i pisolini sono ignorati).
  Conta solo il tempo davvero dormito: le fasi "sveglio" sono escluse.
- Se hai inserito un dato **a mano**, la sincronizzazione **non lo sovrascrive**: conta il più alto dei due.
- Se Garmin ha già scritto un numero **più alto**, l'app non lo abbassa.

## Se i passi sono zero o troppo pochi

1. **Settings → Data sources → Android**: "Step counter" deve dire *counting*. Se dice *this phone has none*, il telefono
   non ha il sensore: usa Health Connect o l'inserimento a mano.
2. Alcuni telefoni (Xiaomi, Huawei, OnePlus, Samsung) fermano le app in background: Impostazioni → App →
   Winner for Life → Batteria → **Nessuna restrizione**. Senza, il totale resta giusto ma arriva con ritardo.
3. Dopo un **riavvio** del telefono il contatore riparte da zero: i passi tra l'ultima lettura e lo spegnimento si perdono.
4. Per Health Connect: apri **Health Connect → Dati e accesso → Passi** e guarda se un'app scrive i passi di oggi
   (Garmin, Samsung Health, Fitbit…). Se non c'è nessuna app, Health Connect resta vuoto: serve il contapassi del telefono.

## Aggiornare l'app

Ricompila e installa sopra la versione esistente (`adb install -r …`): i dati restano.
Le build di debug sono firmate con la chiave di debug di **questo PC**. Se compili da un altro PC, Android rifiuta
l'aggiornamento e va prima disinstallata la versione vecchia. Per distribuire agli amici in modo stabile, più avanti
conviene creare un keystore di release (non va mai committato: è già in `.gitignore`).
