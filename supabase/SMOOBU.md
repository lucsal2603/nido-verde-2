# Collegamento con Smoobu — ATTIVO dal 3/12/2026

Stato al 3/12/2026: chiavi salvate da Federica dal gestionale (Collegamenti), migrazione 007 applicata
(con la correzione `where true` per pg_safeupdate), 013 applicata (le chiusure possono superare 30 notti),
funzione `smoobu` pubblicata senza verifica JWT, Skyroom = 3592441, Starsbox = 3592442, prima lettura fatta
(chiusure invernali importate), prova su data lontana (14/9/2028 Starsbox) mandata e annullata, prenotazioni
del sito già portate su Smoobu, timer `smoobu-invia` e `smoobu-sincronizza` accesi.
Smoobu vuole sempre un'email: per chiusure e prenotazioni senza email si manda federica@ilnidotragliulivi.com.
3/12/2026: Federica ha collegato Airbnb a Smoobu (Portali). Le 3 prenotazioni Airbnb (6/3, 3/4 x2) sono state
"collegate" alle righe del vecchio .ics, nessun doppione. Timer `leggi-calendari` spento.
**Ancora da fare**: su Airbnb togliere il calendario importato del sito (passo 9). Webhook (passo 7) registrato il 4/12/2026 (id Smoobu 61468): i cambi su Smoobu arrivano al sito in pochi secondi; la lettura ogni 15 minuti resta come rete di sicurezza.

---


Smoobu diventa il "centro" dei calendari: Airbnb (e in futuro Booking ecc.) si collegano a Smoobu, e il sito
si collega a Smoobu. Oggi è tutto **pronto ma spento**: niente è stato applicato al database, niente è stato
pubblicato, nessuna chiamata a Smoobu è mai partita.

La regola d'oro non cambia: **sul sito la stessa notte dello stesso Nido non può essere presa due volte**
(vincolo nel database). Se Smoobu porta notti già prese sul sito, nulla viene sovrascritto: compare un
avviso tra i *conflitti* del gestionale.

## Cosa c'è di pronto

| File | Cosa fa |
|---|---|
| `supabase/migrations/007_smoobu.sql` | Aggiunge a `prenotazioni` le colonne `smoobu_id`, `smoobu_importata`, `smoobu_inviata`; nuovi canali `vrbo` e `smoobu`; tabella `smoobu_appartamenti` (quale appartamento Smoobu è quale Nido); tabella `smoobu_coda` (cosa mandare a Smoobu); il "grilletto" che riempie la coda; le funzioni `smoobu_importa`, `smoobu_segna_inviata`, `smoobu_accoda_esistenti`, `smoobu_listino`. Permessi come in `003_permessi.sql`: il gestionale può solo leggere, scrive solo il server. **Nessun timer.** |
| `supabase/functions/smoobu/index.ts` | La funzione che parla con Smoobu (firma HMAC). Indirizzi: `/smoobu/sincronizza`, `/smoobu/invia`, `/smoobu/prezzi`, `/smoobu/appartamenti`, `/smoobu/webhook?k=…`. |

Finché nella tabella `segreti` manca la chiave `smoobu`:
- il grilletto non mette nulla in coda;
- la funzione risponde `{"attivo": false}` e non chiama Smoobu.

La migrazione si può quindi applicare anche prima di avere l'abbonamento (è stata provata su un database
Postgres 16 di prova, con le migrazioni 001–005: si applica anche due volte di fila senza errori).

### Come funziona, una volta acceso

1. **Sito/gestionale → Smoobu.** Ogni prenotazione nuova, chiusura di date, annullamento o cambio di date sui
   Nidi collegati finisce in `smoobu_coda`. Ogni minuto `/smoobu/invia` la svuota:
   - prenotazione *confermata* o *da confermare* → creata su Smoobu (canale 70 "Homepage", si può cambiare);
   - notte chiusa dal gestionale → creata su Smoobu come prenotazione sul canale 11 "Blocked channel";
   - annullata o cancellata qui → annullata su Smoobu (`DELETE`, su Smoobu resta come annullata);
   - date o Nido cambiati → annullata e ricreata (l'API di Smoobu non permette di cambiare le date);
   - solo dati dell'ospite/prezzo/nota cambiati → aggiornata (`PUT`).
   - Anche le prenotazioni *in attesa di pagamento* vengono mandate: la data è tenuta per chi deve pagare.
   - Nella nota su Smoobu c'è il segno `[NV:…]` con l'id della nostra riga: serve a riconoscerla come nostra.
   - Se Smoobu rifiuta (notti già occupate là, es. Airbnb nello stesso istante) → avviso nei conflitti, nessun nuovo tentativo.
   - Errori passeggeri → nuovo tentativo dopo 2, 4, 8… minuti, fino a 8 volte (poi resta in coda con l'errore).
2. **Smoobu → sito.** `/smoobu/sincronizza` (ogni 15 minuti) legge tutte le prenotazioni di Smoobu dei prossimi
   2 anni, annullate comprese, e il webhook avvisa subito a ogni cambio. Le prenotazioni di Airbnb/Booking/ecc.
   entrano come `tipo = 'esterna'`, canale `airbnb`/`booking`/`vrbo`/`smoobu`, con nome, email e telefono
   dell'ospite; le date chiuse su Smoobu entrano come `chiusura`. Hanno `smoobu_importata = true`.
3. **Niente giri a vuoto.** Le righe importate da Smoobu non tornano mai in coda; le scritture fatte dalla
   funzione stessa non fanno scattare il grilletto. Eccezione voluta: se Federica riapre dal gestionale una
   notte chiusa *su Smoobu*, la chiusura viene tolta anche da Smoobu.
4. **Niente doppioni.** `smoobu_id` è unico; le prenotazioni Airbnb già lette dai vecchi calendari `.ics`
   vengono "adottate" (stesso Nido, stesse date) invece di essere duplicate.
5. **Chi comanda.** Per le prenotazioni nate sul sito comanda il sito: se qualcuno le annulla su Smoobu, il
   sito non le annulla da solo (c'è di mezzo un pagamento) ma mette un avviso nei conflitti.
   Per quelle nate su Smoobu comanda Smoobu: vanno modificate là.
6. **Prezzi (facoltativo).** `/smoobu/prezzi` manda a Smoobu il prezzo di ogni notte in stagione dei prossimi
   365 giorni, calcolato con le stesse regole del sito (feriale/weekend/festivi/luglio-agosto). Non parte da solo.

## Attivazione, passo per passo

> Nessuna chiave va mai scritta in chat, in email, nel codice o su GitHub.

**1. Federica (proprietaria) — su Smoobu**
1. Attiva l'abbonamento e collega Airbnb a Smoobu (connessione ufficiale, non il calendario iCal).
2. Controlla che esistano i due appartamenti "Skyroom" e "Starsbox".
3. *Impostazioni → Avanzate → API Keys* → **Crea API Key** (etichetta per es. "Sito Il Nido").
   **Spunta "Guest Data (PII)"**: senza, Smoobu manda nome, email e telefono degli ospiti vuoti.
4. **Genera secret**: Smoobu lo mostra **una volta sola**. Servono entrambi: *API key* e *API secret*.
5. Li inserisce lei stessa nella tabella privata `segreti` con un modulo sicuro (per es. il Table Editor di
   Supabase, connessa con il suo account), come due righe:
   - `smoobu` = API key
   - `smoobu_segreto` = API secret

   Va fatto **dopo** il passo 2.1 (la migrazione). Inserire la chiave è l'interruttore: finché i Nidi non sono
   collegati (passo 2.4) non parte comunque nulla verso Smoobu.

**2. Noi — sul progetto Supabase**
1. Applicare `supabase/migrations/007_smoobu.sql` (SQL editor o `supabase db push`).
2. Aggiungere in `segreti` la riga `smoobu_webhook` = una parola lunga e casuale (es. 40 caratteri generati).
3. Pubblicare la funzione **senza verifica JWT** (il timer e Smoobu non mandano un JWT; la funzione controlla da sé):
   `supabase functions deploy smoobu --no-verify-jwt`
4. *(dopo che Federica ha inserito le chiavi)* Leggere gli id degli appartamenti:
   `POST https://eotnswintalpllxmeknt.supabase.co/functions/v1/smoobu/appartamenti` con
   `Authorization: Bearer <chiave timer>` → poi
   ```sql
   insert into public.smoobu_appartamenti (nido_id, appartamento, nome_smoobu) values
     ('skyroom', <id Skyroom>, 'Skyroom'), ('starsbox', <id Starsbox>, 'Starsbox');
   ```
   Nota: il grilletto mette in coda solo se c'è la chiave *e* il Nido è collegato. Le prenotazioni fatte prima
   non sono in coda: per questo al passo 6 si rimette in coda tutto il futuro.
5. **Prima lettura di prova** (non manda nulla a Smoobu): `POST …/smoobu/sincronizza`.
   Controllare in `prenotazioni` (righe con `smoobu_importata = true`) e in `conflitti`: le prenotazioni Airbnb
   devono risultare "collegate" alle righe che venivano dal calendario `.ics`, non duplicate.
   Se si vuole essere prudenti, prima fare una prova su date lontane: creare a mano su Smoobu una prenotazione
   finta tra molti mesi, verificarla qui, poi annullarla su Smoobu e rilanciare la lettura.
6. **Primo invio**: `select public.smoobu_accoda_esistenti();` (mette in coda le nostre prenotazioni e chiusure
   future) e poi `POST …/smoobu/invia` più volte finché la coda è vuota. Controllare su Smoobu.
   Prova consigliata: dal gestionale chiudere una notte lontana, verificare che compaia su Smoobu, riaprirla.
7. Registrare il webhook su Smoobu: URL
   `https://eotnswintalpllxmeknt.supabase.co/functions/v1/smoobu/webhook?k=<smoobu_webhook>`
   da *Impostazioni → Avanzate → API* (campo webhook) oppure con `POST /api/users/webhooks` `{"webhookUrl": "…"}`.
8. Accendere i timer e spegnere quello vecchio dei calendari `.ics`:
   ```sql
   select cron.schedule('smoobu-invia', '* * * * *', $$
     select net.http_post(url := 'https://eotnswintalpllxmeknt.supabase.co/functions/v1/smoobu/invia',
       headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select valore from public.segreti where chiave = 'timer')),
       body := '{}'::jsonb, timeout_milliseconds := 30000);
   $$);
   select cron.schedule('smoobu-sincronizza', '*/15 * * * *', $$
     select net.http_post(url := 'https://eotnswintalpllxmeknt.supabase.co/functions/v1/smoobu/sincronizza',
       headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select valore from public.segreti where chiave = 'timer')),
       body := '{}'::jsonb, timeout_milliseconds := 60000);
   $$);
   select cron.unschedule('leggi-calendari');
   ```
9. **Federica su Airbnb**: togliere il calendario importato del sito (il link `.ics` della funzione `calendari`)
   e qualsiasi altro collegamento iCal, perché ora Airbnb riceve le notti da Smoobu. Altrimenti le notti
   del sito arriverebbero ad Airbnb due volte e le prenotazioni Airbnb tornerebbero indietro due volte.
10. *(facoltativo, da decidere con Federica)* Prezzi: `POST …/smoobu/prezzi`, ed eventualmente un timer giornaliero.

**Per spegnere tutto in un attimo**: cancellare la riga `smoobu` da `segreti` (la coda smette di riempirsi e
la funzione risponde `attivo: false`) e togliere i due timer con `cron.unschedule`. Si può riaccendere
`leggi-calendari` rilanciando `004_timer.sql`.

## Fatti dell'API di Smoobu verificati nella documentazione

Fonte: <https://docs.smoobu.com/> (pagina unica, letta il 30/11/2026), sezioni *Authentication*, *Rate Limit*,
*Create Booking*, *Get Bookings*, *Cancel Reservation*, *Update Booking*, *Post Rates*, *Get Apartment-IDs*,
*Webhooks*, *Webhook Management API*, *Channels*, *Change Log*.

- **Indirizzo**: `https://login.smoobu.com` + `/api/…`.
- **Autenticazione**: la vecchia intestazione `Api-Key` è **dismessa dal 31 ottobre 2026** (quindi già oggi non
  funziona più). Si usa **HMAC**: intestazioni `X-API-Key`, `X-Timestamp` (UTC ISO 8601, entro 5 minuti),
  `X-Nonce` (UUID v4, mai ripetuto), `X-Signature` = Base64(HMAC-SHA256(secret, testo)), dove il testo è
  `METODO\npercorso\nquery ordinata alfabeticamente (RFC 3986)\ntimestamp\nnonce\nsha256 esadecimale del corpo\nAPI key`.
  La nostra implementazione riproduce esattamente la firma dell'esempio GET della documentazione (verificato).
- **Limite**: 700 richieste al minuto (dal 17/09/2026), poi `429`; intestazioni `X-RateLimit-Limit`,
  `X-RateLimit-Remaining`, `X-RateLimit-Retry-After` (Unix timestamp).
- **Prenotazioni**: `GET /api/reservations` (filtri `from`/`to`, `arrivalFrom/To`, `departureFrom/To`,
  `modifiedFrom/To`, `showCancellation`, `excludeBlocked`, `apartmentId`; pagine `page`, `pageSize` max 100;
  risposta `page_count`, `bookings[]` con `id`, `type` = `reservation` / `modification of booking` /
  `cancellation`, `arrival`, `departure`, `apartment{id,name}`, `channel{id,name}`, `guest-name`, `email`,
  `phone`, `adults`, `children`, `price`, `notice`, `reference-id`, `is-blocked-booking`);
  `GET /api/reservations/{id}`; `POST /api/reservations` (obbligatori `arrivalDate`, `departureDate`,
  `apartmentId`; `channelId` di serie 70; risposta `{id}`; se le date sono occupate: `400` "There exists
  already a reservation…"); `PUT /api/reservations/{id}` (solo orari, prezzo, ospite, nota, adulti/bambini,
  lingua — **non le date**); `DELETE /api/reservations/{id}` (annulla: resta su Smoobu come annullata).
- **Canali** (elenco ufficiale): 11 "Blocked channel", 13 "Direct booking", 14 "Booking.com", 70 "Homepage",
  74 "Airbnb", 110 "Blocked channel auto". "Si può usare solo un canale che l'utente ha."
- **Prezzi**: `POST /api/rates` con `apartments[]` e `operations[]` (`dates` singole o `aaaa-mm-gg:aaaa-mm-gg`,
  `daily_price`, `min_length_of_stay`); `GET /api/rates`.
- **Appartamenti**: `GET /api/apartments` → `apartments[{id, name}]`.
- **Webhook**: corpo JSON `{action, user, data}`; azioni `newReservation`, `updateReservation`,
  `cancelReservation`, `deleteReservation` (data = la prenotazione), `updateRates`, `onlineCheckInUpdate`,
  `newMessage`. Registrazione: dalle impostazioni API di Smoobu oppure `POST /api/users/webhooks`
  (`webhookUrl` https). Nessuna scelta degli eventi: arrivano tutti.

## Cosa NON è stato possibile verificare (rischi e domande aperte)

1. **Il webhook non è firmato**: la documentazione non descrive nessuna firma sulle chiamate in uscita, né il
   metodo HTTP (si presume POST), né i ritentativi. Per questo: parola segreta nel link (`?k=`) e, soprattutto,
   la funzione **non si fida del contenuto**: rilegge ogni prenotazione da Smoobu con la firma HMAC.
   La lettura ogni 15 minuti recupera eventuali webhook persi.
2. **Chiudere date via API**: la documentazione non spiega come "bloccare" date. Usiamo una prenotazione sul
   canale 11 "Blocked channel" (presente nell'elenco canali); non è confermato che così risulti
   `is-blocked-booking = true` né che Smoobu la passi ad Airbnb come blocco. Da provare su una data lontana.
   In alternativa, cambiare `smoobu_canale_chiusure` in `segreti`.
3. **Canale 70 "Homepage"** per le nostre prenotazioni: è il valore di serie, ma "si può usare solo un canale
   che l'utente ha". Se Smoobu risponde "Channel … not found", impostare `smoobu_canale_sito` (es. 13 "Direct booking").
4. **Campi obbligatori**: nome, cognome, email, telefono, indirizzo… sono obbligatori "a seconda delle
   impostazioni del booking tool (Form Content)". Mandiamo nome/cognome/email/telefono; per le chiusure
   "Chiuso"/"Il Nido". Se Smoobu chiede altri campi, la creazione fallisce con 400 → finisce nei conflitti.
5. **Filtro `from`/`to`**: documentato solo come "bookings in the range"; non è detto se prenda le prenotazioni
   che *si sovrappongono* al periodo o solo quelle che *iniziano* nel periodo. Una prenotazione già iniziata
   ieri potrebbe non comparire. La funzione annulla le importate "sparite" solo se finiscono da oggi in poi:
   **da controllare alla prima lettura** con una prenotazione in corso.
6. **Nome del canale** nelle prenotazioni lette: l'esempio della documentazione mostra id diversi dall'elenco
   ufficiale (465885 "Airbnb"), quindi il canale si riconosce dal **nome** (contiene "airbnb", "booking.com",
   "vrbo"/"homeaway", "blocked").
7. **Dati degli ospiti**: arrivano solo se la chiave ha la spunta "Guest Data (PII)" (novità del 22/10/2026).
8. **Prenotazioni di più di 30 notti o più di 4 persone** da Smoobu: il database del sito non le accetta
   (regole esistenti); la durata finisce nei conflitti, le persone vengono lasciate vuote.
9. **Prezzi**: mandarli a Smoobu può **sovrascrivere i prezzi di Airbnb** se in Smoobu è attiva la
   sincronizzazione prezzi. Va deciso con Federica. Non vengono mandati: la chiusura fuori stagione, il soggiorno
   minimo, i prezzi delle coccole. Le notti fuori stagione (novembre–febbraio) **non** risultano chiuse su
   Smoobu/Airbnb: Federica deve chiuderle là (o lo aggiungiamo in futuro come chiusure).
10. **Nido 3**: non è collegato (nessun appartamento Smoobu); le sue prenotazioni restano solo sul sito.
11. **Momento del passaggio**: tra lo spegnimento del `.ics` e l'attivazione del webhook c'è una piccola
    finestra; meglio farlo in un momento tranquillo, poi lanciare subito `sincronizza`.
12. **Il segno `[NV:…]` nella nota** è visibile su Smoobu (e forse all'ospite, se Smoobu mostra le note): da
    verificare; serve solo a evitare doppioni se una risposta di Smoobu va persa.
13. **Modifiche a Smoobu di prenotazioni nate sul sito** (es. Federica sposta le date da Smoobu): non vengono
    riportate sul sito; vanno fatte dal gestionale.
14. La documentazione chiede di contattare Smoobu prima di iniziare a sviluppare: utile scrivere loro per
    confermare i punti 1–5.
