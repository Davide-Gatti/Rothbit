# Icona e schermata iniziale — 0.1.7

- Icona: `frontend/images/rothbit-ui.png`, nelle cinque densità Android e come
  icona adattiva. Il margine della versione adattiva protegge il simbolo dalle
  maschere circolari o quadrate del launcher.
- Avvio: `frontend/images/rothbitFull.jpeg`, centrata e proporzionata sul fondo
  scuro. Il tema iniziale la usa già prima del primo frame React; l'app mostra
  poi la stessa immagine per una breve introduzione di 650 ms. Il logo non
  supera 320 punti, né l'88% dello spazio disponibile.
- Android 12 e successivi: il tema specifico usa la stessa immagine nel logo
  della schermata di avvio gestita dal sistema; segue l'introduzione completa
  dell'app, con la scritta non tagliata.

`scripts/android-branding.cjs` genera le risorse dai due originali, che non
vengono modificati. `plugins/withAppBranding.cjs` conserva la configurazione
quando Expo rigenera Android. Anche `npm run apk:android` prepara queste
risorse prima di Gradle, senza richiedere un prebuild pulito.

Verificati: TypeScript, 39 controlli esistenti su configurazione di sicurezza,
onboarding e barra Android, XML delle risorse e dimensioni delle dieci icone
bitmap. La build Android con risorse specifiche API 31 è compilata nell'APK.
La verifica delle risorse non sostituisce una prova sul telefono fisico.

APK: `.expo/apk/rothbit-wallet-testnet-0.1.7.apk`, versionCode 8, stessa firma
delle versioni precedenti. Installare come aggiornamento senza disinstallare
l'app o cancellarne i dati.

SHA-256: `22be2027c37aa907226338bea38b37b939fad1c451cf6c83ad26da1b84b52b6a`.
Verificati anche il contenuto delle due immagini nell'APK, la risorsa adattiva
compilata e il tema di avvio per Android 12 e successivi.

Riferimento: [schermate iniziali Android](https://developer.android.com/develop/ui/views/launch/splash-screen).

## Aggiornamento 0.1.8

Nome visualizzato: **Rothbit Wallet**. Package `com.rothbit.wallet.dev` e firma
restano gli stessi per consentire l'aggiornamento del wallet installato.
L'introduzione React usa il 100% dello spazio disponibile, senza il precedente
limite di 320 punti; il tema nativo precedente ad Android 12 usa un quadrato di
360 dp, adatto alla larghezza in punti del Galaxy A50. Android 12 conserva il
badge di avvio del sistema, seguito dall'introduzione a tutta larghezza.
Il foreground dell'icona adattiva passa dal 64% al 58% della dimensione totale
(circa il 9% più piccolo); le icone bitmap hanno un margine del 5% per lato.

La barra delle sezioni diventa trasparente, senza bordo o ombra. Lo sfondo
principale continua dietro i tasti Android. Lo spazio di sicurezza è ora
interno alla schermata React: `RothbitSystemBarsModule` espone esclusivamente
la geometria delle barre, in punti, senza cambiare il modulo di custodia.
`useNavigationInsets` legge gli inset iniziali, li aggiorna al cambio degli
inset, delle dimensioni della finestra e al ritorno in primo piano, e rimuove
le sottoscrizioni quando la schermata viene smontata. Gli inset reali non
passano attraverso la scala del design. Il plugin elimina anche il vecchio
padding nativo durante la rigenerazione, evitando di riservare due volte lo
stesso spazio. I pulsanti delle sezioni restano sopra l'area dei tasti Android.

Validazione: TypeScript, compilazione release, test della migrazione degli
inset, del loro aggiornamento e della pulizia delle sottoscrizioni, controlli
esistenti su sicurezza, onboarding e proporzioni. Verificati nome, versione,
firma e corrispondenza tra sorgenti e bundle dell'APK. Installazione e apertura
nell'emulatore isolato con profilo 360 dp e navigazione Android a tre tasti.
Il risultato visivo sul Galaxy A50 richiede la prova dell'aggiornamento sul
telefono fisico.

APK: `.expo/apk/rothbit-wallet-testnet-0.1.8.apk`, versionCode 9.
SHA-256: `91dddbc9b17d6e01a40438c1bbda3b257add14debe85d8f999b5ec1107702fde`.

## Correzione della posizione della barra — 0.1.9

La richiesta precisa che **rettangolo e icone devono sovrapporsi all'area dei
pulsanti di Android**, invece di fermarsi sopra di essa. Ripristinati fondo
`#010020`, bordo superiore, ombra ed elevazione originali. Il contenitore
delle sezioni conserva lo spazio di sicurezza, mentre la barra assoluta
compensa i suoi margini con `bottom: -navigation.bottom` e i corrispondenti
inset laterali. Questo sposta il rettangolo e tutti i suoi figli, senza
allungare il rettangolo lasciando le icone nella posizione precedente.
Gli inset restano misure effettive in punti, indipendenti dalla scala grafica.

Restano le modifiche 0.1.8 a nome, icona e immagine iniziale. APK:
`.expo/apk/rothbit-wallet-testnet-0.1.9.apk`, versionCode 10. TypeScript e
controlli esistenti su inset, rigenerazione Android, proporzioni e sicurezza
superati. La posizione sul dispositivo fisico va confermata dopo
l'aggiornamento.

## Regolazione della barra e pulsante WhatsApp — 0.1.10

La barra conserva rettangolo e icone e compensa metà dell'inset inferiore:
`bottom: -navigation.bottom / 2`. Con i tre tasti da 48 dp è 24 dp più in alto
rispetto a 0.1.9 e 24 dp più in basso rispetto alla posizione 0.1.8.

Il pulsante Conferma della quarta sezione ereditava `position: relative`
dallo stile aggiornato della liquidità: veniva disposto dopo lo sfondo alto
384 punti e poi ulteriormente spostato dal suo `top: 320`. La variante della
tokenizzazione ora imposta esplicitamente `position: absolute`, centrata nel
riquadro. La quarta sezione è scorrevole con spazio sufficiente a portare il
pulsante sopra la barra sui display più bassi. Numero WhatsApp, messaggio,
mercato, data, ora e gestione del codice di invito restano quelli esistenti.

Verificati TypeScript, quattro file di test relativi a inset, sistema Android,
proporzioni e liquidità, geometria su 27 combinazioni di dimensioni/inset e
apertura WhatsApp simulata con mercato, data e ora selezionati. Compilazione
release, firma e corrispondenza del bundle ai sorgenti confermate. La prova
visiva sul telefono fisico resta da effettuare dopo l'aggiornamento.

APK: `.expo/apk/rothbit-wallet-testnet-0.1.10.apk`, versionCode 11.
SHA-256: `59602cb41f28e393e5a76645a3f248960cbfdbc88cbf210274c31a02447d3a50`.

## Frecce Indietro e allineamento dei titoli — 0.1.11

La barra scende di altri 4 dp rispetto a 0.1.10 con i tasti Android. Lo
spostamento aggiuntivo è limitato da metà dell'inset: in assenza di barra
Android non viene introdotto un offset fuori schermo.

I quattro header di Compra/Vendi, Invia, Ricevi e Scambia usano una freccia
geometrica realizzata con bordi di una View, al posto del carattere `‹` che
poteva essere tagliato dal layout del testo con ridimensionamento automatico.
La freccia conserva il verso a sinistra, è bianca ed è decorativa: etichetta
accessibile e azione rimangono sul pulsante esistente. La sua dimensione segue
la scala grafica e non l'ingrandimento dei caratteri del sistema.

I titoli occupano lo spazio centrale con `flex: 1`, `minWidth: 0` e allineamento
centrato. Pulsante Indietro e spazio laterale opposto hanno uguale larghezza,
minimo 44 dp e nessuna riduzione flex: il titolo Scambia non viene spinto a
sinistra dalla sua maggiore lunghezza o dall'ingrandimento del testo.

Verificati TypeScript, sette file di test pertinenti, controlli frontend
esistenti per Scambia/Invia/Ricevi e geometria dei controlli su larghezze
320/360/393/411/480 dp. La prova visiva sul telefono fisico resta da effettuare.

APK release compilato: `.expo/apk/rothbit-wallet-testnet-0.1.11.apk`, versionCode 12.
Firma invariata e sorgente degli header corrispondente al bundle compilato.
SHA-256: `239c707a124e8706af9c3aca57d34707b7f162d11b95576438d53a36c570d51d`.
