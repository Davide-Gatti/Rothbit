# Layout Android — 0.1.4

Il riferimento del disegno è l'emulatore a 1080 × 2400 pixel e densità 420 dpi:
circa 411,43 punti logici di larghezza. Un telefono a 1080 pixel può avere una
larghezza logica diversa: contano anche la densità configurata e la dimensione
dei caratteri scelta nelle impostazioni Android.

`frontend/responsiveLayout.ts` e `frontend/useResponsiveStyles.ts` adattano le
dimensioni del disegno alla larghezza corrente, conservando percentuali, flex,
rapporti delle immagini e valori delle animazioni. Il fattore massimo è 1,15;
i caratteri di base da 12 punti e le dimensioni minime dei pulsanti da 44 punti
non vengono ridotti sotto queste soglie. Non viene disabilitato l'ingrandimento
dei caratteri di sistema.

Le etichette brevi e i titoli aggiornati usano una riga con adattamento del
carattere allo spazio disponibile. Le descrizioni possono andare a capo. Nelle
schede della Home nome e importo hanno spazi distinti e i livelli del contorno
del testo hanno gli stessi limiti del testo principale. La Home scorre con
intestazione, saldo e schede, mantenendo fissa la navigazione inferiore; anche
la scheda XAUT resta raggiungibile sugli schermi più corti. Il contenuto DeFi
include nel calcolo dello spazio finale l'altezza effettiva della navigazione.

## Verifiche del 17 ottobre 2026

Emulatore isolato, senza creare wallet, firmare o eseguire pagamenti:

| Profilo | Larghezza logica | Caratteri | Controllo visivo |
| --- | ---: | ---: | --- |
| 1080 × 2400, 420 dpi | 411,43 | 100% | Home e dettaglio Bitcoin |
| 1080 × 2340, 480 dpi | 360 | 130% | Home, ultima scheda, acquisto e pulsante finale |
| 960 × 1920, 480 dpi | 320 | 150% | Home scorrevole, ultima scheda, acquisto e pulsante finale |

Le schermate sono state controllate con una copia temporanea dell'APK che
permette le catture su un emulatore vuoto. Il bundle JavaScript è identico a
quello dell'APK da consegnare. L'APK da consegnare conserva `FLAG_SECURE` sia
nell'Activity sia nel modulo di custodia; la copia di verifica non va distribuita.

L'APK finale protetto è stato installato anche su un emulatore Android 11
(API 30, x86_64, 1080 × 2340, 480 dpi, caratteri al 130%). Superati avvio,
accesso in esplorazione, scorrimento fino a XAUT e apertura del flusso di
acquisto fino al pulsante «Configura wallet», verificati con UI Automator.
Il processo resta attivo; nessun crash osservato durante questi passaggi.

TypeScript e la suite completa di 496 test sono passati. Successivamente è
stato aggiunto e verificato anche il test che distingue l'attesa iniziale della
configurazione da un errore di connessione. I test del layout coprono le
larghezze 320/360/393/411/480, i valori non geometrici e le soglie minime.

Questi controlli non sostituiscono una prova sul Galaxy A50 fisico. Non è
garantita l'identità dei pixel fra dispositivi con font, densità o proporzioni
diversi; l'obiettivo è conservare il disegno e rendere i contenuti raggiungibili.

## Installazione

APK: `.expo/apk/rothbit-wallet-testnet-0.1.4.apk`, versione Android 5.
La firma è la stessa delle precedenti build private. Installare come
aggiornamento, senza disinstallare e senza cancellare i dati dell'app.

SHA-256:
`eb3dec5d55f6bffdea2f09e76a6d5c6f46b9f1709383d4ad8eda4921175b8a8c`.

Riferimenti React Native: [dimensioni della finestra](https://reactnative.dev/docs/usewindowdimensions)
e [proprietà del testo](https://reactnative.dev/docs/text).
