# Avvio Android 11 — 16 ottobre 2026

L'APK 0.1.0 si installava su Android 11, mostrava uno schermo vuoto e
terminava. Il comportamento è stato riprodotto sull'immagine ufficiale Google
`system-images;android-30;aosp_atd;x86_64`, revisione 2, installata in un
emulatore temporaneo. Il Galaxy A50 segnalato dall'utente non è stato
collegato né verificato direttamente.

## Causa e correzione

Il runtime precompilato incluso in `react-native-bare-kit@0.15.0` dichiarava
API 31 nel proprio manifest e importava
`JNI_GetCreatedJavaVMs@LIBNATIVEHELPER_S`. L'app dichiarava invece API 29.
Il log del vecchio APK su Android 11 contiene:

```text
UnsatisfiedLinkError: dlopen failed: library "libnativehelper.so" not found
needed by .../lib/x86_64/libbare-kit.so
```

`react-native-bare-kit@0.15.6` include la
[correzione ufficiale della risoluzione JVM](https://github.com/holepunchto/bare-kit/pull/115).
Il nuovo runtime dichiara API 29 e non importa quella libreria, su ARM64 e
x86_64. I tre sorgenti modificati dalle patch di custodia hanno gli stessi
hash originali nelle due versioni; la policy non è stata modificata.

Il nuovo runtime usa Bare module 7. `bare-pack@2.2.5` genera le condizioni
`addon` necessarie. Inoltre bare-worker prepara un bundle per i thread senza
ereditare tutte le risoluzioni del worklet principale: i 27 binding nel bundle
finale richiedono direttamente gli URI `linked:` già risolti dal bundler.
Il generatore accetta solo le strutture note dei binding e si ferma se
cambiano. Non vengono modificati gli addon nativi o le operazioni crittografiche.

## Verifiche

- `npm run android:prepare`: riuscito.
- `npm run check`: TypeScript riuscito, 484 test passati, nessun errore.
- `:app:assembleRelease`: riuscito per ARM64 e x86_64.
- Firma verificata con apksigner e identica a quella dell'APK precedente.
- Nessuna credenziale locale configurata trovata nel bundle, controllando
  sia UTF-8 sia UTF-16.
- Installazione come aggiornamento dello stesso APK che terminava su Android 11.
- Schermata iniziale visibile; due ulteriori avvii a freddo riusciti, con
  processo attivo e senza eccezioni fatali nei log dei rispettivi processi.

Non sono stati creati wallet o eseguite transazioni. Questa verifica riguarda
l'avvio, non certifica invii reali o il funzionamento sul telefono dell'utente.

## Artefatto

File: `.expo/apk/rothbit-wallet-testnet-0.1.1.apk`, versione Android 0.1.1,
versionCode 2, circa 103,4 MiB. SHA-256:

```text
ff07224e4313f43ef68f784ce2cabeba03a0a197daac242d0bdeb7d3db1666d0
```

La firma resta quella di sviluppo per prove private. Il codice JavaScript è
incluso e non richiede Metro. La rete resta testnet; Ethereum e MoonPay non
sono configurati in questo APK e richiedono backend online autenticati.
Il vecchio APK e il suo checksum sono conservati separatamente.
