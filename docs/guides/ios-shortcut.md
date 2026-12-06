# Apple Salute su iPhone: configurazione e limiti

La PWA usa **Comandi Rapidi** per ricevere dati da Salute. Safari e una PWA installata
non possono richiedere permessi HealthKit. Non esiste un collegamento OAuth a Salute
né una API iCloud per leggerne i dati dal server. L'installazione dalla Home non
cambia questo limite.

Il codice include configurazione guidata, ricevitore e verifica degli invii.
**Non include un comando Apple già firmato/installabile**: va costruito su iPhone.
Un futuro template condiviso tramite iCloud dovrà essere creato e verificato su un
dispositivo Apple prima di offrire un pulsante «Installa».

## Configurazione

1. Apri Winner in Safari → Condividi → Aggiungi alla schermata Home. Aprilo e accedi.
2. Vai in **Profile → Settings → Data sources** e scegli **iPhone**.
3. Conferma l'invio dei dati scelti. Passi, scale e sonno seguono le regole di
   condivisione dei gruppi; le misure aggiuntive sono private.
4. Crea una chiave e copiala: resta visibile solo fino a quando lasci la schermata.
   Copia anche l'indirizzo server. La chiave può inviare dati, non leggerli.
   Non condividerla; se la perdi, revocala e ricreala.
5. Costruisci il comando, eseguilo e torna a Winner.

Una chiave creata non significa che Salute sia collegata. «Waiting for first sync»
resta fino al primo invio accettato. «Data received» indica una ricevuta del server,
non che tutti i permessi di Salute siano concessi.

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

- URL: indirizzo copiato da Winner, termina con `/functions/v1/ingest-health`.
- Metodo **POST**.
- Intestazione `Authorization`: `Bearer ` seguito dalla chiave personale.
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

## Due sincronizzazioni giornaliere

Scegli due orari diversi nelle impostazioni; i valori iniziali sono **09:00 e 21:00**.
Sono preferenze per account e dispositivo, non timer iOS creati dal sito.

1. In Comandi Rapidi crea un'automazione **Ora del giorno**, ogni giorno, al primo orario.
2. Azione **Esegui comando → Winner for Life sync**.
3. Seleziona **Esegui immediatamente** o disattiva **Chiedi prima di eseguire**.
   Alcune versioni aggiungono il trigger dall'editor del comando: segui le opzioni
   di automazione disponibili sul tuo dispositivo.
4. Ripeti al secondo orario. I trigger usano l'ora locale dell'iPhone.
5. Torna a Winner e conferma che hai creato entrambe le automazioni.

Winner non può ispezionarle o modificarle. Cambiando gli orari nell'app, la conferma
si azzera: aggiorna anche Comandi. Salute può essere illeggibile a telefono bloccato;
la pianificazione non garantisce due invii riusciti al giorno. Se mancano dati,
sblocca il telefono e usa **Sync now**.

## Apertura dell'app

All'apertura e al ritorno in primo piano, Winner rilegge i dati **già ricevuti dal
server**. Per nuovi dati usa **Sync now**: apre il comando e verifica la ricevuta
al ritorno. Riconosce anche invii che aggiornano soltanto ieri. Senza ricevuta non
mostra successo.

La PWA non può creare un'automazione «quando apro Winner» né eseguire un comando
silenzioso in background. Consenso HealthKit e lettura diretta all'apertura
richiedono una build iOS nativa distribuita attraverso un canale Apple.

## Revoca ed errori

In **Manage connections** revoca la chiave per fermarne gli invii futuri. Elimina
anche le automazioni in Comandi. I dati precedenti restano. Puoi revocare i permessi
nelle impostazioni Privacy del comando o Salute.

| Esito | Cosa controllare |
|---|---|
| `401` | Chiave mancante, incompleta o revocata; spazio dopo `Bearer`. |
| `422` | Date reali, fuso orario, unità, limiti e campi del sonno. |
| `503` | Salvataggio non confermato: riprova la stessa richiesta. |
| Nessuna ricevuta | Esegui sbloccato, controlla permessi Salute e rete. |
| Valori manuali saltati | Previsto: le correzioni manuali sono preservate. |

## API Apple pertinenti e fonti

Documentazione verificata il 7 dicembre 2026.

- [Configurare HealthKit](https://developer.apple.com/documentation/xcode/configuring-healthkit-access):
  capability ed entitlement per il target nativo; non è una API browser.
- [Autorizzazione](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data):
  `HKHealthStore`, `isHealthDataAvailable`, `requestAuthorization`, consenso per tipo.
  Un risultato vuoto non dimostra che il permesso di lettura sia stato concesso.
- [Misure](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier):
  `stepCount`, `flightsClimbed`, `distanceWalkingRunning`, `activeEnergyBurned`,
  `appleExerciseTime`, `restingHeartRate`, `bodyMass`. Il sonno usa la categoria `sleepAnalysis`.
- Per una futura app nativa: `HKStatisticsCollectionQuery` per aggregati,
  `HKSampleQuery` per campioni, `HKAnchoredObjectQuery` per modifiche e cancellazioni;
  `HKObserverQuery` e background delivery per aggiornamenti decisi da iOS,
  senza garanzia di esecuzione a orari esatti.
- [Protezione dati](https://developer.apple.com/documentation/healthkit/protecting-user-privacy):
  il blocco del dispositivo può impedire letture in background.
- [URL dei comandi](https://support.apple.com/en-is/guide/shortcuts/apd624386f42/10.0/ios/27):
  `shortcuts://run-shortcut?name=Winner%20for%20Life%20sync` esegue un comando già presente.
- [Automazioni](https://support.apple.com/en-ph/guide/shortcuts/apd602971e63/ios):
  trigger supportati e impostazioni di esecuzione senza conferma.
- [Export Salute](https://support.apple.com/en-me/guide/iphone/iph5ede58c3d/ios):
  XML manuale, distinto dalla sincronizzazione.

## Rilascio e collaudo su iPhone

Prima del frontend applica `20261207100000_apple_health.sql` con le migrazioni
precedenti, poi distribuisci la nuova funzione. Aggiornare solo la PWA non basta.

```sh
npx supabase db push
npx supabase functions deploy ingest-health --no-verify-jwt
npm run build
```

I test locali coprono payload, isolamento account, RLS, merge, revoca e rollback.
Il test browser usa un server simulato, non HealthKit. Da collaudare su iPhone:
comando, permessi parziali, sorgenti Watch/iPhone, unità, ora legale, telefono
bloccato/sbloccato, due automazioni, rete assente, reinvio e ritorno alla PWA.
Non dichiarare il flusso collaudato su iOS prima di questa verifica.
