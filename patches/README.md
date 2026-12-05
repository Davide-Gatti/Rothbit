# Policy Android di custodia v2

`custody-v2.json` contiene patch esatte delle versioni fissate di WDK Core,
Secure Storage, pear-wrk-wdk e BareKit. Ogni file ha SHA-256 del contenuto
originale e contenuto finale; le revisioni possono accettare anche gli hash esatti
delle patch precedenti verificate. Un file assente usa l'hash della stringa vuota.
Core beta.14 pubblica soltanto src pur dichiarando dist: la patch include la
compilazione e le dichiarazioni dell'intero src, oltre alle modifiche source.
Le licenze originali sono conservate.

BareKit è fissato a `react-native-bare-kit@0.15.6`: la versione `0.15.0`
includeva un runtime Android con minimo API 31 e importava
`JNI_GetCreatedJavaVMs@LIBNATIVEHELPER_S`, incompatibile con Android 10 e 11.
La correzione ufficiale risolve la JVM a runtime invece di collegare
`libnativehelper` ([Bare Kit #115](https://github.com/holepunchto/bare-kit/pull/115)).
I tre sorgenti modificati dalla policy di custodia hanno gli stessi hash
originali nelle versioni 0.15.0 e 0.15.6; le patch restano identiche.
Il test del runtime controlla anche il minimo Android del componente
precompilato e l'assenza dell'import Android 12 sulle due architetture.
Il bundle viene generato con `bare-pack@2.2.5`: le risoluzioni degli addon
devono conservare la condizione `addon` richiesta da Bare module 7.
Il vecchio bundler 2.2.1 scriveva risoluzioni semplici che il nuovo runtime
non utilizzava. I binding nel bundle finale richiedono direttamente l'URI
`linked:` già verificato dal bundler: bare-worker ricostruisce un bundle per
i thread e non deve dipendere dall'eredità della mappa di risoluzione del
worklet principale. Le librerie e i sorgenti installati restano invariati;
un binding con struttura inattesa ferma la generazione.

`node scripts/apply-custody-patches.mjs` verifica prima tutte le versioni e gli
hash, poi applica i file. Il postinstall npm e la generazione bundle eseguono
lo stesso controllo. Un file già applicato viene accettato solo se coincide
esattamente; divergenze o nuove versioni devono fallire, senza patch parziali
silenziose. Non usare `npm ci --ignore-scripts` per produrre una build.

Le modifiche aggiungono iniezione SecureStorage, recupero dell'inventario
staged, autenticazione obbligatoria nei percorsi Core, generazioni di sessione,
dispose e terminate effettivi, proxy revocabili e resume protetto. Il servizio
custody HRPC ricifra e verifica byte per byte mediante le primitive AES-GCM
ufficiali, senza derivare nuovamente dalla mnemonica. BareKit ha un timer C++
scoped al worklet `rothbit-custody`: il valore negativo riservato di linger
trasporta i millisecondi residui della policy, mentre Bare riceve il suo normale
linger -1. La durata viene ricavata dall'orologio Android, non da Date.now().

Gli archivi npm ufficiali delle quattro versioni sono stati confrontati con
tutti gli hash di partenza. La verifica della build Android debug include
compilazione Kotlin e C++ per arm64-v8a e x86_64. Test e limiti sono descritti
in SECURITY.md; le prove sul dispositivo rimangono obbligatorie.

Il caricatore automatico degli indirizzi attende un worklet inizializzato e una
rete configurata. Un blocco o cambio di generazione durante la lettura annulla
l’esito precedente; lo sblocco riattiva il caricamento senza aggirare la custodia.

Il provider registra lo storage prima degli effetti figli, ma pubblica l’inventario
recuperato soltanto in un effetto React. La pubblicazione aggiunge solo gli
identificativi mancanti e non aggiorna i sottoscrittori durante il render.
