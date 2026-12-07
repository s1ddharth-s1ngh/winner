# Apple Health: two-step setup

## Release status

The app-side flow is implemented. **There is no published, tested Winner shortcut yet.**
Keep installation disabled until the template below has been built and tested on an iPhone.
A shortcut-editor URL is not an installer. This workspace runs on Windows; Apple signing
and an end-to-end Health permission test cannot be performed here.

These are maintainer instructions. Users must never build actions, enter server details,
copy a key, or follow this document to connect.

## User experience

1. **Add Winner shortcut** opens its public iCloud share link. Confirm **Add Shortcut**.
2. Return to Winner and tap **Connect Apple Health**. Approve the Health, file and network
   permissions in Shortcuts. Winner supplies the account configuration automatically.

The shortcut returns to Winner, which displays **Connected** only after a server receipt
for that specific connection. Installation, a created token, and a success callback are
not proof that Health data was received. Empty/denied Health access must not send fake zeros.
Existing shortcuts still support **Sync now**. Automatic scheduling is optional and separate.

## Template configuration contract (version 1)

Publish a credential-free shortcut named exactly **Winner for Life sync**. No import
questions, Ask for Input actions, manual paste, or account-specific defaults.
The Connect button invokes Apple's documented `shortcuts://x-callback-url/run-shortcut`
scheme with `input=text` and this JSON in the URL-encoded `text` parameter:

```json
{
  "version": 1,
  "endpoint": "https://PROJECT.supabase.co/functions/v1/ingest-health",
  "token": "wfl_<64 lowercase hex characters>",
  "timezone": "Europe/Rome"
}
```

Winner creates a personal write-only token, stores only its SHA-256 hash on the server,
and passes the secret directly to the installed shortcut. Never log this URL, copy it
to the clipboard, embed it in the public share link, or return it as shortcut output.
Browser storage contains only the setup step and connection ID. A retry after a reload
replaces only that attempt's unused token.

Implement these actions once, inside the shared template:

1. When **Shortcut Input** has a value, use **Get Dictionary from Input**. Require version
   1, a valid token, the HTTPS Winner endpoint, and a timezone. The public template should
   allowlist the deployed Winner server instead of uploading to arbitrary endpoints.
2. Save this dictionary as a private configuration file in the shortcut's app folder,
   using a fixed name such as `Winner-health.json`. Turn off **Ask Where to Save** and
   enable overwrite. Reconnecting replaces the previous account configuration. Never
   include this personal file in the exported or shared public shortcut.
3. Without input (normal sync or an automation), read and decode the same file. If missing,
   show "Open Winner and tap Connect Apple Health", then stop. Do not prompt for details.
4. Read Health and send today's and yesterday's data using the reference below. Use the
   configured timezone for day boundaries and formatting. POST to `endpoint`, with
   `Authorization: Bearer <token>` from the saved file.
5. Treat HTTP errors or a response without `ok: true` as failures. End with **Stop and
   Output** containing only a harmless fixed string such as `done`. Never output Health
   data, the input dictionary or the saved file: Apple appends output to `x-success`.
   Winner supplies `x-success`, `x-cancel`, and `x-error`, preserving the deployment path.
   A callback may reopen Safari rather than the installed PWA; returning to the original
   Winner window also refreshes its receipt.

Permissions remain Apple's native confirmations. A website cannot silently install a
shortcut, accept Health permissions, or create a personal iOS automation.

## Publish once, enable for everyone

Test a clean installation on an iPhone, then share the credential-free shortcut as an
iCloud link. Set the GitHub Actions repository variable `APPLE_HEALTH_SHORTCUT_URL` to
`https://www.icloud.com/shortcuts/<32 hex characters>`. The deployment workflow maps it
to `VITE_APPLE_HEALTH_SHORTCUT_URL`. Use the latter in `.env` for local development.
Without a link, easy setup stays unavailable and existing connections can still sync.
Never substitute a fabricated link or an unsigned file.

A generated file first needs Apple's signing process on a Mac
(`shortcuts sign --mode anyone --input ... --output ...`) and device testing.
The current installer intentionally accepts only an iCloud share link.

## Health action reference for the template maintainer

## Costruire il comando

In Comandi Rapidi crea un comando chiamato esattamente **Winner for Life sync**.
Le etichette delle azioni dipendono da lingua e versione di iOS.

Invia **ieri e oggi**, in due richieste separate a ogni esecuzione: il mattino
completa i totali di ieri dopo l'ultimo invio serale. Usa lo stesso fuso orario del
profilo Winner. Ogni invio rappresenta totali giornalieri, non incrementi.

### Passi e piani saliti

1. Calcola inizio e fine del giorno (mezzanotte locale; per oggi usa adesso come
   fine). Non sottrarre semplicemente 24 ore nei cambi di ora legale.
2. **Trova campioni di Salute / Find Health Samples**, tipo **Passi / Steps**, per
   quel giorno. Scegli una sorgente coerente: Apple Watch oppure iPhone.
3. Se esistono campioni, estrai i valori e usa **Calcola statistiche → Somma**.
   Aggiungi il numero a un **Dizionario**, chiave `steps`.
4. Ripeti con **Piani saliti / Flights Climbed**, chiave `flights`.
5. Aggiungi `date`, testo con **Formatta data → Personalizzato → yyyy-MM-dd**.

Assenza di campioni può significare permessi negati. **Ometti il campo**, non
inviare zero come sostituto. Se il dizionario contiene solo la data, salta l'invio.
Uno zero misurato esplicitamente è invece valido.

Confronta il risultato con Salute. Sommare campioni grezzi, anche raggruppati per
giorno, non garantisce la stessa deduplicazione e priorità delle sorgenti di
Salute. Una sola sorgente evita molti doppioni, ma può perdere i periodi senza
orologio: verifica questo limite sul dispositivo.

### Sonno facoltativo

Scegli una sola sorgente e la sessione notturna principale che termina nel giorno
considerato. Escludi **A letto / In Bed** e **Sveglio / Awake**.

- `sleep_start`: inizio del primo tratto addormentato, ISO 8601 con fuso orario.
- `sleep_end`: fine dell'ultimo tratto addormentato, stesso formato.
- `sleep_minutes`: somma dei tratti addormentati non sovrapposti in minuti.

Se usi Core/Deep/REM, non aggiungere anche il totale generico Asleep. Non includere
pisolini o sorgenti duplicate. L'intervallo inizio/fine include i risvegli: invia
`sleep_minutes` per il sonno effettivo. I vecchi comandi con solo inizio/fine sono
ancora accettati. Ometti tutti i campi se manca una sessione.

### Altre misure facoltative

Aggiungi solo i campi desiderati; converti le unità prima di inviare.

| Campo JSON | Tipo Salute | Unità | Calcolo |
|---|---|---|---|
| `distance_km` | Distanza camminata + corsa | km | Somma giornaliera, una sorgente |
| `active_energy_kcal` | Energia attiva | kcal | Somma giornaliera, una sorgente |
| `exercise_minutes` | Minuti di esercizio | minuti | Somma giornaliera, una sorgente |
| `resting_heart_rate_bpm` | Frequenza cardiaca a riposo | battiti/minuto | Ultimo campione del giorno |
| `weight_kg` | Peso | kg | Ultimo campione del giorno |

Non ridatare a oggi misure registrate ieri. Disponibilità e azioni in Comandi
dipendono da versione iOS, dispositivi e permessi. Non importiamo cartelle cliniche,
farmaci, ECG o l'intero archivio. Queste misure sono private e non assegnano stelle.
Le impostazioni mostrano gli ultimi sette giorni ricevuti con misure aggiuntive e
permettono di eliminarne tutto lo storico.

### Invio

Aggiungi **Ottieni contenuti dell'URL / Get Contents of URL**:

- URL: valore `endpoint` della configurazione salvata.
- Metodo **POST**.
- Intestazione `Authorization`: `Bearer ` seguito dal valore `token` della configurazione salvata.
- Corpo **JSON**: i campi del dizionario, con numeri e date nei formati indicati.

Struttura di esempio: sostituisci i valori con variabili, non numeri fissi.

```json
{
  "date": "2026-12-07",
  "steps": 9488,
  "flights": 12,
  "sleep_start": "2026-12-06T23:10:00+01:00",
  "sleep_end": "2026-12-07T07:05:00+01:00",
  "sleep_minutes": 450,
  "distance_km": 6.4,
  "active_energy_kcal": 430
}
```

Nel primo test aggiungi **Mostra risultato** sulla risposta. Controlla `ok: true`;
`skipped` indica valori manuali conservati. Su errore riprova con la data originale.
Il reinvio aggiorna la stessa riga senza sommare nuovamente i totali. Sono accettati
oggi e i sette giorni precedenti. Il sonno appartiene al giorno del risveglio.

Non inserire credenziali amministrative Supabase nel comando. Il token personale
`wfl_…` è verificato tramite hash SHA-256. `verify_jwt = false` è intenzionale perché
l'autenticazione viene effettuata dal ricevitore.

## Optional scheduling

Users may create a Time of Day automation in Shortcuts, choose **Winner for Life sync**,
and select **Run Immediately**. This runs without input and loads the saved configuration.
The app no longer asks users to save times that it cannot activate. Health can be unavailable
while the device is locked; **Sync now** remains available.

## Release verification

The existing backend requires migration `20261207100000_apple_health.sql` and the
`ingest-health` edge function. This UI change introduces no database migration.

- Fresh install: Add Shortcut, return, Connect. No typing, pasting, editing, or file picker.
- First-run file/network/Health confirmations; partial and denied Health access.
- No data, phone locked, offline, cancelled install/run, and repeated taps.
- Safari and installed PWA return, iOS unloading the page, and deployment subpaths.
- Reload/retry without treating another connection's receipt as success.
- Reconnect with a different account: configuration overwrite and old-key revocation.
- Correct days, units, Watch/iPhone totals, and daylight saving changes.
- Sync now and an automation with no input; no exposed configuration output.
- Disconnect stops uploads; manual entries remain unchanged.

Automated tests validate the web handoff and receipt logic, not the iOS shortcut itself.
Keep installation disabled until these device checks pass.

## Apple references

- [Run a shortcut with input](https://support.apple.com/en-bw/guide/shortcuts/apd624386f42/10.0/ios/27)
- [Success, cancellation and error callbacks](https://support.apple.com/en-mk/guide/shortcuts/apdcd7f20a6f/ios)
- [Signing exported shortcuts on a Mac](https://support.apple.com/en-hk/guide/shortcuts-mac/-apd455c82f02/mac)
- [HealthKit authorization](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data)
- [Personal automations](https://support.apple.com/en-ph/guide/shortcuts/apd602971e63/ios)
