# Guida notifiche: messaggi della chat anche con l'app chiusa

Ognuno le attiva da **Profile → Settings → Notifications → Phone notifications**.

| Dove | App aperta / in background | App chiusa |
| --- | --- | --- |
| iPhone (app aggiunta alla Home, iOS 16.4+) | sì | sì, con Web Push (passi 1–3) |
| Android, app installata dal browser (Chrome) | sì | sì, con Web Push (passi 1–3) |
| Android, APK | sì (notifica dell'app) | sì, solo con Firebase (passo 4) |
| Browser del computer | sì | sì, con Web Push (passi 1–3) |

Regole (uguali a quelle dell'app): niente notifiche per i propri messaggi; nella chat di gruppo solo quando
qualcuno ti menziona con `@`; nelle chat dirette sempre. Una nuova notifica della stessa chat sostituisce la precedente.
Toccandola si apre la chat.

Come funziona: un trigger sul database (`chat_messages`, migrazione `20261219120000_push.sql`) chiama la funzione
`chat-push`, che invia la notifica ai telefoni registrati (`push_subscriptions`). Il segreto tra database e funzione
(`push_secret`) lo crea la migrazione dentro Vault: nessuno deve copiarlo.

## Setup una volta sola (owner)

Stato: passi 1–3 fatti il 2026-12-19 (migrazione applicata, segreti VAPID impostati, funzione pubblicata).
Il sito usa la nuova chiave dopo il prossimo push su `main`. Il passo 4 (Firebase) non è fatto.

### 1. Database

```bash
npx supabase db push
```

### 2. Chiavi Web Push (VAPID)

```bash
npx web-push generate-vapid-keys
```

Stampa una **Public Key** e una **Private Key**.

```bash
npx supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<tua-email>
```

⚠️ La chiave **privata** va solo nei segreti di Supabase: mai in `.env`, mai nel repository.

La chiave **pubblica** serve anche all'app:

- in `.env` (per l'APK e il dev server): `VITE_VAPID_PUBLIC_KEY=<public>`
- per il sito su GitHub Pages: `VITE_VAPID_PUBLIC_KEY` in `.github/workflows/deploy.yml` (è pubblica, come la
  chiave publishable di Supabase), poi ripubblica il sito.

Se un giorno cambi le chiavi, ognuno deve spegnere e riaccendere l'interruttore (l'app lo rifà anche da sola all'apertura).

### 3. Funzione

```bash
npx supabase functions deploy chat-push --no-verify-jwt
```

`--no-verify-jwt` perché la chiama il database, non un utente: la funzione controlla il segreto `x-push-secret`.

### 4. Android APK (facoltativo, gratis)

L'APK è una WebView: Web Push lì non funziona, serve **Firebase Cloud Messaging**.

1. Vai su <https://console.firebase.google.com> → **Crea progetto** (Analytics non serve).
2. **Aggiungi app → Android**, nome pacchetto `com.winnerforlife.app`. Scarica `google-services.json` e mettilo in
   `android/app/google-services.json` (è in `.gitignore`: non finisce nel repository).
3. **Impostazioni progetto → Account di servizio → Genera nuova chiave privata**: scarica un file JSON.
   Caricalo come segreto (PowerShell):

   ```powershell
   npx supabase secrets set FCM_SERVICE_ACCOUNT="$(Get-Content -Raw percorso\al\file.json)"
   ```

   Poi **cancella** quel file dal computer (o tienilo in un posto sicuro): dà accesso all'invio di notifiche.
4. In `.env` aggiungi `VITE_ANDROID_PUSH=true` e ricompila l'APK (`docs/guides/android-apk.md`).

⚠️ Non mettere `VITE_ANDROID_PUSH=true` senza `google-services.json`: l'app si chiuderebbe attivando le notifiche.

Senza il passo 4 l'APK avvisa comunque dei nuovi messaggi finché l'app è aperta o in background.

## Ogni amico

1. iPhone: apri il sito in Safari → **Condividi → Aggiungi alla schermata Home**, poi apri l'app dalla Home.
2. **Profile → Settings → Notifications → Phone notifications** → consenti le notifiche.
3. Se compare "only while the app is open", il server non è ancora pronto (passi 1–3): riprova più tardi.

## Se non arrivano

- Supabase → **Edge Functions → chat-push → Logs**: un errore per dispositivo dice cosa non va.
- iPhone: Impostazioni → Notifiche → Winner for Life deve essere attivo; la modalità Full immersion può bloccarle.
- Android: Impostazioni → App → Winner for Life → Notifiche → canale **Messages** attivo.
