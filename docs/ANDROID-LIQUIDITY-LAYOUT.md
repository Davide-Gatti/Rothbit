# Liquidità e barra Android — 0.1.5

La 0.1.4 adattava le dimensioni generali ma lasciava la sezione Monetizza con
coordinate assolute e titoli a più livelli senza gli stessi limiti di misura.
Con i caratteri ingranditi, il testo poteva andare a capo sopra i campi.

Le schede Aggiungi e Rimuovi ora seguono il flusso verticale dello ScrollView:
altezza automatica, distanze fra schede, pulsante di aggiunta dentro la propria
scheda e messaggio di validazione che occupa spazio. Il ritiro segue il deposito
indipendentemente dall'altezza raggiunta. Contorno, maschera e colore dei titoli
condividono larghezza, altezza e adattamento su una riga. Anche le etichette
brevi si adattano; gli importi digitati considerano spazio misurato, lunghezza
e ingrandimento dei caratteri. Il selettore Fondi/Singolo ha altezza naturale
per mostrare anche le descrizioni delle due opzioni.

Le aree invisibili di chiusura della tastiera basate su coordinate fisse sono
state sostituite da un contenitore di sfondo e dalla chiusura durante lo
scorrimento. Il ritaglio automatico dei figli dello ScrollView è disabilitato
in questa sezione per evitare la scomparsa dei livelli grafici dopo lo scroll.
Il fondo della sezione è opaco per evitare che traspaiano le schede della Home.

## Navigazione Android

Il tema mantiene trasparente la barra Android, disabilita lo scrim automatico
di contrasto e usa pulsanti chiari sul fondo blu scuro. L'Activity riserva il
vero inset della navigazione prima del contenuto React, senza usare un'altezza
fissa o dipendente dal fattore del design. La navigazione dell'app resta sopra
i tasti del telefono. Il plugin `plugins/withSystemBars.cjs` conserva questi
valori e la gestione degli inset quando Expo rigenera Android.

La protezione `FLAG_SECURE` resta attiva nell'APK da distribuire. La copia
temporanea per le catture sull'emulatore vuoto non deve essere distribuita.

## Verifiche del 17 ottobre 2026

- TypeScript e suite completa: 499 test superati. Dopo il piccolo aggiustamento
  finale del selettore, ripassati anche TypeScript e i 19 test mirati di
  interfaccia, selettore e configurazione della barra.
- Emulatore con System UI completa: navigazione a tre tasti; 360 punti con
  caratteri al 130% e 320 punti con caratteri al 150%. Controllati titoli, campi,
  importo lungo, scorrimento fino a Rimuovi e apertura del selettore immobili.
- Emulatore Android 11 API 30 ATD: installazione dell'APK protetto come
  aggiornamento, apertura, accesso alla liquidità e scorrimento fino a Rimuovi.
  L'immagine ATD non fornisce una System UI completa: la barra a tre tasti è
  stata verificata visivamente sull'altro emulatore.
- Test del plugin: aggiornamento del tema senza duplicati, conservazione delle
  impostazioni dei picker, gestione degli inset inserita una sola volta e
  conservazione della protezione dello schermo.

Le verifiche non hanno creato wallet né firmato o inviato operazioni. La prova
sul Galaxy A50 fisico resta da eseguire dopo l'aggiornamento.

APK: `.expo/apk/rothbit-wallet-testnet-0.1.5.apk`, versionCode 6, stessa firma
delle build private precedenti. Installare con **Aggiorna**, senza disinstallare
e senza cancellare i dati.

SHA-256 dell'APK consegnato:
`671ad3f8efa31abd9a0d3aeacb088f07ed03a3c40357a229b11067802a27bf70`.
Il confronto dei sorgenti incorporati nelle mappe di compilazione conferma
la corrispondenza dei 44 file frontend fra copia verificata e build finale.
Le chiavi private dei servizi non compaiono nel bundle JavaScript o nei DEX.

Riferimento Android: [trasparenza e contrasto della navigazione a tre tasti](https://developer.android.com/develop/ui/views/layout/edge-to-edge).
