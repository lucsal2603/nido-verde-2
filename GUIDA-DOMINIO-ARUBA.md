# Collegare ilnidotragliulivi.com al sito del Nido

Guida passo passo per far aprire il sito del Nido (oggi su https://lucsal2603.github.io/nido-verde-2/) all'indirizzo **ilnidotragliulivi.com**, il dominio comprato su Aruba.

Ci vogliono circa 30 minuti di lavoro, più qualche ora di attesa perché internet "si accorga" del cambio. Non serve saper programmare: basta seguire i passi nell'ordine.

> Gli indirizzi di GitHub indicati qui sotto sono stati verificati il 30 novembre 2026 sulla documentazione ufficiale di GitHub ("Managing a custom domain for your GitHub Pages site", docs.github.com). Se passa molto tempo prima di fare il lavoro, conviene ricontrollarli lì.

---

## Prima di iniziare: la cosa più importante

**La posta di Federica (federica@ilnidotragliulivi.com) deve continuare a funzionare.**

La posta dipende da alcune righe della configurazione del dominio che si chiamano **record MX** (e, di solito, anche alcune righe **TXT** con scritto `v=spf1...` e righe che contengono `_domainkey` o `_dmarc`, e righe CNAME come `mail`, `pop3`, `imap`, `smtp`, `webmail`).

- **Non cancellare e non modificare** nessun record MX.
- **Non cancellare e non modificare** i record TXT che parlano di posta (`v=spf1`, `dkim`, `dmarc`) e i CNAME che riguardano la posta.
- Tocchiamo **solo** i record del sito: quelli con nome vuoto o `@` (il dominio "nudo") e quello con nome `www`.

Consiglio: prima di cambiare qualunque cosa, **fai uno screenshot di tutta la pagina dei DNS** di Aruba. Se qualcosa va storto, si può rimettere tutto com'era.

Servono:
- le credenziali dell'Area Clienti di Aruba (admin.aruba.it);
- l'accesso all'account GitHub **lucsal2603** (lo ha Luca).

---

## Passo 1. Aggiungere il dominio su GitHub (da fare per primo)

GitHub consiglia di dichiarare il dominio nel repository **prima** di cambiare i DNS, così nessun altro può "agganciarlo".

1. Vai su https://github.com/lucsal2603/nido-verde-2 ed entra con l'account lucsal2603.
2. In alto clicca **Settings** (Impostazioni), poi nella colonna a sinistra **Pages**.
3. Nella sezione **Custom domain** scrivi: `ilnidotragliulivi.com` (senza www, senza https).
4. Clicca **Save**.

GitHub crea da solo, nel repository, un file chiamato **CNAME** che contiene solo la riga `ilnidotragliulivi.com`. Non va cancellato: è quello che dice a GitHub qual è il dominio del sito. (Se il sito viene pubblicato con GitHub Actions invece che da un ramo, il file non serve, ma non fa danni.) Dopo il salvataggio, chi lavora sul codice deve fare `git pull` per avere anche lui il file, altrimenti al primo invio successivo rischia di cancellarlo.

Facoltativo ma consigliato: per sicurezza GitHub permette anche di **verificare** il dominio (dal proprio profilo: Settings, poi Pages, poi "Add a domain"); ti chiederà di aggiungere su Aruba un record TXT con un codice. Si fa insieme al passo 2.

In questo momento GitHub mostrerà un avviso tipo "DNS check unsuccessful": è normale, si sistema dopo il passo 2.

---

## Passo 2. Cambiare i DNS su Aruba

1. Entra in https://admin.aruba.it con le credenziali di Aruba.
2. Scegli il dominio **ilnidotragliulivi.com**.
3. Nel menu cerca **Gestione DNS e named server** (oppure "Pannello DNS").
4. Se c'è un'opzione per usare i DNS di Aruba con "configurazione personalizzata" o "gestione avanzata", attivala: serve per poter modificare i singoli record.

### 2a. Record A (il dominio senza www)

Cerca i record di tipo **A** con nome vuoto, `@` o `ilnidotragliulivi.com`. Probabilmente ce n'è già uno che punta a un server di Aruba (l'hosting o la pagina di parcheggio): **quello va modificato o cancellato**, perché altrimenti il sito si aprirebbe a volte da Aruba e a volte da GitHub.

Devono esserci esattamente questi **4 record A**, tutti con nome vuoto o `@`:

| Tipo | Nome | Valore |
|------|------|--------|
| A | @ (vuoto) | 185.199.108.153 |
| A | @ (vuoto) | 185.199.109.153 |
| A | @ (vuoto) | 185.199.110.153 |
| A | @ (vuoto) | 185.199.111.153 |

Il TTL (durata) può restare quello proposto da Aruba (per esempio 3600).

### 2b. Record AAAA (stessa cosa, per IPv6)

Se Aruba permette di aggiungere record di tipo **AAAA**, aggiungi questi 4, sempre con nome vuoto o `@`. Se ce ne sono già altri AAAA con nome vuoto che puntano ad Aruba, cancellali.

| Tipo | Nome | Valore |
|------|------|--------|
| AAAA | @ (vuoto) | 2606:50c0:8000::153 |
| AAAA | @ (vuoto) | 2606:50c0:8001::153 |
| AAAA | @ (vuoto) | 2606:50c0:8002::153 |
| AAAA | @ (vuoto) | 2606:50c0:8003::153 |

Se il pannello non permette gli AAAA, va bene lo stesso: bastano i record A.

### 2c. Record CNAME per www

Cerca il record con nome **www**. Se è di tipo A, cancellalo. Poi crea (o modifica) questo:

| Tipo | Nome | Valore |
|------|------|--------|
| CNAME | www | lucsal2603.github.io |

Attenzione: il valore è `lucsal2603.github.io` **senza** `/nido-verde-2` e senza `https://`. Alcuni pannelli vogliono un punto finale (`lucsal2603.github.io.`): se Aruba lo aggiunge da solo, va bene.

### 2d. Cose da NON fare

- Non toccare i record **MX** (posta).
- Non toccare i record **TXT** della posta (`v=spf1`, `dkim`, `dmarc`) e i CNAME della posta (`mail`, `pop3`, `imap`, `smtp`, `webmail`, `autodiscover`...).
- Non creare record con l'asterisco (`*`): GitHub li sconsiglia per sicurezza.
- Non cambiare i "name server" del dominio: restano quelli di Aruba.

Salva le modifiche.

---

## Passo 3. Aspettare

I cambi ai DNS possono metterci **fino a 24 ore** per arrivare ovunque (di solito molto meno, spesso un'ora o due). Nel frattempo è normale che:

- da un telefono il sito si apra e dal computer no, o viceversa;
- il browser dica "connessione non sicura" per qualche ora: il certificato HTTPS non è ancora pronto. Non c'è nulla di rotto.

Per controllare, si può usare un sito come https://dnschecker.org scrivendo `ilnidotragliulivi.com` e scegliendo il tipo A: quando compaiono i quattro indirizzi 185.199.x.153, è fatta.

---

## Passo 4. Attivare HTTPS (il lucchetto)

1. Torna su GitHub: repository nido-verde-2, **Settings**, poi **Pages**.
2. Quando il controllo DNS diventa verde ("DNS check successful"), spunta **Enforce HTTPS**.

Se la casella è grigia, GitHub sta ancora preparando il certificato: può volerci **fino a 24 ore**. Riprova più tardi. Se dopo un giorno è ancora grigia, prova a cancellare il dominio nel campo Custom domain, salvare, riscriverlo e salvare di nuovo.

---

## Passo 5. Controllare che tutto funzioni

- [ ] https://ilnidotragliulivi.com apre il sito, con il lucchetto.
- [ ] https://www.ilnidotragliulivi.com porta allo stesso sito (GitHub fa il reindirizzamento da solo).
- [ ] Il vecchio indirizzo https://lucsal2603.github.io/nido-verde-2/ porta al nuovo dominio.
- [ ] Il calendario mostra le date libere e una prenotazione di prova arriva nel gestionale.
- [ ] https://ilnidotragliulivi.com/gestionale/ si apre e Federica riesce a entrare.
- [ ] **Federica riceve e invia mail** da federica@ilnidotragliulivi.com (mandatevi una mail di prova da e verso un indirizzo Gmail).

Se la posta non funziona più, la prima cosa da controllare è che i record MX siano ancora quelli dello screenshot iniziale.

---

## Dopo il trasloco: cose da aggiornare

Una volta che il sito risponde sul nuovo dominio, vanno sistemate queste cose (le fa Luca):

### Supabase (database e accesso al gestionale)
- [ ] In Supabase, progetto del Nido: **Authentication**, poi **URL Configuration**.
  - **Site URL**: `https://ilnidotragliulivi.com`
  - **Redirect URLs** (lista consentita): aggiungere `https://ilnidotragliulivi.com/gestionale/` e `https://www.ilnidotragliulivi.com/gestionale/` (o `https://ilnidotragliulivi.com/**`). Lasciare per qualche settimana anche quelli vecchi di github.io, poi toglierli.
- [ ] Il link nella mail di **reimpostazione password** del gestionale: il codice (`gestionale/gestionale.js`) usa l'indirizzo della pagina in cui ci si trova, quindi funziona da solo **purché** il nuovo indirizzo sia nella lista dei Redirect URLs. Fare una prova reale di "password dimenticata" dal nuovo dominio.
- [ ] Controllare i **modelli delle mail** di Supabase (Authentication, Email Templates): se contengono link scritti a mano con github.io, sostituirli.
- [ ] Se ci sono impostazioni CORS o funzioni che controllano l'origine delle richieste, aggiungere il nuovo dominio.

### Il sito
- [ ] In `index.html`, nei meta tag di condivisione, sostituire `https://lucsal2603.github.io/nido-verde-2/` con `https://ilnidotragliulivi.com/` in: `og:url`, `og:image`, `twitter:image`.
- [ ] Aggiungere in `index.html` il tag `<link rel="canonical" href="https://ilnidotragliulivi.com/">` (oggi non c'è).
- [ ] Quando il sito sarà pronto per essere trovato su Google, aggiornare `robots.txt` (oggi blocca tutto) e, se serve, togliere `noindex` dalle pagine che devono comparire.
- [ ] Cercare nel codice altri riferimenti a `github.io` o `/nido-verde-2/` e sostituirli.
- [ ] Ricontrollare l'anteprima di condivisione (per esempio incollando il link su WhatsApp).

### Servizi esterni
- [ ] **Google Business Profile** (scheda Google del Nido): aggiornare il sito web con `https://ilnidotragliulivi.com`.
- [ ] **Instagram**: aggiornare il link nella bio.
- [ ] **Airbnb** e **Smoobu**: i collegamenti dei calendari (iCal) **non cambiano**, perché non passano dal dominio del sito. Se in futuro il sito esporterà un calendario iCal, andrà aggiornato il suo indirizzo. Aggiornare invece l'eventuale link al sito nei profili.
- [ ] **Stripe** (quando arriverà): usare già il nuovo dominio per gli indirizzi di ritorno dopo il pagamento.
- [ ] Firme email, biglietti da visita, voucher regalo e materiale stampato.

---

## Cose ancora da confermare con Federica

Le pagine `condizioni.html` e `privacy.html` contengono delle parti evidenziate con la scritta **[DA CONFERMARE: ...]**. Vanno completate prima di aprire le prenotazioni online:

1. Acconto: importo, entro quando, e quando si paga il saldo.
2. Metodo di pagamento online (Stripe o altro) e da quando.
3. Politica di cancellazione: il sito oggi dice "fino a 5 giorni prima, rimborso totale o cambio data una sola volta"; confermare e definire cosa succede dopo quel termine, in caso di mancato arrivo o partenza anticipata, e i tempi di rimborso.
4. Numero minimo di notti.
5. Preavviso minimo per prenotare online.
6. Se la prenotazione dal sito è confermata subito in automatico o dopo conferma di Federica / pagamento dell'acconto.
7. Tassa (imposta) di soggiorno del Comune di Viverone: se c'è, quanto, esenzioni, come si paga.
8. Nuovi codici **CIR** e **CIN** (quelli nel piè di pagina del sito sono vecchi: vanno aggiornati anche lì).
9. Classificazione esatta della struttura (per esempio "struttura turistico ricettiva extra-alberghiera" e tipologia).

Quando ci sono le risposte, basta sostituire il testo evidenziato e togliere la classe `da-confermare`.
