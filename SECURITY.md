# Sicurezza del wallet Rothbit

Il runtime attivo usa Bitcoin e Ethereum L1 ERC-4337 WDK beta.20 con Pimlico.
Seed, derivazione e firma restano sotto il controllo dell’utente nel dispositivo.
La verifica locale non costituisce un audit né una certificazione del deployment.
Vedere [migrazione e limiti verificati](docs/ETHEREUM-MIGRATION.md).

## Runtime e firma

Rothbit usa `WdkAppProvider`, bundle BareKit e hook ufficiali.
Il provider ospita un solo worklet isolato che registra Bitcoin e Ethereum ERC-4337.
Il thread React Native invoca le operazioni tramite proxy HRPC; la derivazione
delle chiavi e la firma avvengono nei moduli WDK sul dispositivo. Il backend
dei servizi non riceve seed o chiavi private.

`runtime/useRothbitWallet.ts` espone creazione, importazione, lock/unlock e
operazioni separate per le due reti. `walletOperations.ts` valida gli input e
converte gli interi restituiti come stringhe da HRPC in bigint. Errori dei
provider e risposte incomplete vengono propagati: non diventano saldi zero
o transazioni riuscite.

La piccola estensione Bitcoin nel modulo locale usa il client ufficiale
IBtcClient del manager WDK per leggere gli UTXO. Non implementa derivazione,
selezione degli input o firma. Il lifecycle WDK chiude i client di rete.

## Configurazione Ethereum

Il proxy autenticato conserva la chiave Pimlico sul server, usa upstream fisso per
chain ID 1 o 11155111 e percorsi separati bundler/paymaster. Prima della readiness
verifica chain ID RPC, EntryPoint v0.7, codice dei contratti, decimali USDT, catalogo
e corrispondenza del paymaster nelle quote Pimlico. Mainnet fissa il contratto
USDT ufficiale; Sepolia richiede un token di test esplicito. Nessun fallback verso
ETH o sponsorizzazione. Metodi, dimensione, richieste concorrenti e timeout sono
limitati; gli errori upstream non vengono riflessi con possibili credenziali.
Le chiavi server non sono variabili Expo. Il token condiviso è solo per sviluppo;
le sessioni utente di produzione devono essere gestite dal servizio autenticato.
Un cambio configurazione termina il worklet e richiede un nuovo sblocco.

## Seed e storage

Creazione e importazione usano gli hook WDK e
`@tetherto/wdk-react-native-secure-storage`. La creazione genera una mnemonica
BIP-39 di 24 parole e la restituisce al chiamante per il backup e la conferma.
Non registrare le parole in log, analytics o persistenza applicativa.

Il provider inietta una policy Android in `@tetherto/wdk-react-native-secure-storage`.
La cifratura di seed ed entropia resta AES-256-GCM nel runtime ufficiale WDK.
La chiave casuale WDK viene avvolta con AES-256-GCM da una chiave non esportabile
Android Keystore distinta per wallet. La recovery crea un nuovo wallet con una
nuova chiave Keystore senza eliminare i record precedenti invalidati. Il modulo nativo preferisce StrongBox, usa TEE quando StrongBox
non è disponibile e legge `KeyInfo` della chiave realmente generata. La policy
vincola crittograficamente l'accesso a biometria forte o credenziale del dispositivo,
con una finestra Keystore di 30 secondi dopo l'autenticazione. Su Android 10 il
prompt usa direttamente la credenziale del dispositivo; da Android 11 accetta
biometria forte o PIN/password. I trasferimenti durante la sessione non richiedono
altre conferme di autenticazione.

La modalità ridotta comprende chiavi software, autenticazione non imposta
dall’hardware o dispositivi senza credenziale.
Prima dell'uso serve la scelta esplicita «Accetto e continuo»; l'avviso non viene
mostrato nella home. La conferma è ripetuta dopo un riavvio e
quando cambia il livello rilevato. Errori di lettura, chiavi mancanti/invalidate,
corruzione o annullamento non provocano downgrade automatici. Una chiave protetta
che perde la credenziale richiede recupero, anziché rigenerazione silenziosa.

`RothbitWdkProvider` gestisce una sola sessione e richieste di sblocco condivise.
L'inizializzazione automatica WDK resta disabilitata. Il coordinatore UI avvia
un solo sblocco autenticato all'apertura e al rientro nell'app quando la sessione
è scaduta, usando le stesse API protette dello sblocco manuale. Se la sessione
è ancora valida non ripete l'autenticazione. Usa il wallet attivo se presente
nell'inventario, oppure l'unico wallet salvato; con più wallet e nessuno attivo
richiede una scelta esplicita. Dopo il successo entra direttamente nella home,
anche per lo sblocco manuale di un wallet salvato. Annullamento o errore fermano
i tentativi automatici per la durata del coordinatore: serve un nuovo gesto
dell'utente, oppure un nuovo avvio dell'app. Un blocco manuale in primo piano
non avvia automaticamente lo sblocco. La sessione dura 30 secondi in background, misurati
con `SystemClock.elapsedRealtime()`, e viene controllata prima delle operazioni
e prima del resume BareKit. Il timer Android revoca l'accesso nativo; una patch
BareKit termina anche il worklet dopo 30 secondi di sospensione mediante un timer
C++, senza dipendere dai timer JavaScript. Al ritorno da deep sleep la verifica
nativa blocca il resume anche se il thread del timer era sospeso.

`lockWallet()` è asincrona: invalida subito l'autorizzazione e attende la
terminazione. Esegue dispose WDK quando il worklet è attivo (attesa limitata a
150 ms) e termina sempre il runtime; se sospeso lo termina direttamente.
Le risposte della vecchia generazione e i proxy conservati dal chiamante sono
rifiutati. Il buffer seed posseduto dal runtime e i buffer temporanei della
migrazione vengono azzerati nei percorsi gestiti. I dati pubblici e i campi della
UI rimangono disponibili. Le parole di recupero vengono rimosse dalla UI a ogni
uscita dal primo piano, anche durante il prompt; il prompt non annulla il
salvataggio già autorizzato. FLAG_SECURE protegge screenshot, registrazione e
anteprima recenti nell'intera app Android, incluse le Modal React Native.
Autofill, correzione e suggerimenti sulle parole restano disattivati.

Il namespace nativo `rothbit.custody.v2` conserva ciphertext e chiave avvolta,
con record `staged`/`active` scritti atomicamente. Un marcatore di commit
separato rileva record mancanti o stati alterati dopo l’attivazione; la chiave
avvolta autentica anche identificatore e i due ciphertext tramite AAD. Al primo sblocco lo storage
legacy viene ricifrato nel worklet con una nuova chiave: vengono riletti i dati
e verificati seed ed entropia byte per byte prima del commit. Identificatore,
seed, configurazione della derivazione e indirizzi sono conservati. La copia
legacy viene rimossa solo dopo il commit; la cancellazione interrotta è
riprendibile. Un record active non legge mai il legacy come fallback. Un nuovo
wallet staged può essere recuperato dopo un crash prima dell'attivazione.
Il rollback automatico WDK non può eliminare l'unica copia staged o active.

Le patch sono versionate in `patches/custody-v2.json` e applicate da
`scripts/apply-custody-patches.mjs` durante postinstall e bundle. Versioni o hash
inattesi fermano l'installazione; applicarle una seconda volta è idempotente.
Sorgenti, distribuzione e tipi sono inclusi, senza aggiornare Core beta.14.
`plugins/withWalletCustody.cjs` mantiene backup disabilitato ed esclusioni
esplicite sia per cloud backup sia per device transfer anche dopo prebuild.
Nessun backup remoto viene aggiunto.

Le stringhe JavaScript, incluse mnemonica e chiave WDK durante una sessione,
non permettono cancellazione garantita dalla RAM. Eliminare i riferimenti e
terminare il worklet riduce l'esposizione ma non certifica la cancellazione
di ogni copia nell'heap, negli IPC o nei crash dump. La modalità ridotta e i
30 secondi di tolleranza conservano rischi accettati. Durante una sessione
WDK deve poter derivare e usare le chiavi private degli account sul dispositivo.

## Transazioni Ethereum

Il preventivo WDK e il limite massimo USDT sono visibili prima della firma.
L’app non aggiunge margini e verifica importo, saldo dell’asset e saldo USDT.
La riserva persistente del nonce accomuna invii, chiamate e vendite dello smart
account; i timeout restano incerti anche dopo riavvio. Le quote locali vengono
vincolate a destinatario, importo e sessione, con scadenza di un minuto.
I due hash sono conservati separatamente. Solo una UserOperation con successo
esplicito e finalità confermata completa l’invio. actualGasCost è ETH: non viene
usato per dichiarare il costo USDT. Una riserva senza hash dopo un timeout
richiede verifica esterna dell’esito, senza un reset automatico che duplicasse l’invio.
Le cache Ethereum non riutilizzano dati o journal TRON.

## Verifiche

I test automatici coprono sblocco riuscito/annullato, concorrenza, risultati
tardivi, rientro prima/dopo 30 secondi e controllo senza timer JavaScript.
Il coordinatore UI è verificato per ingresso automatico, attesa del primo piano
e caricamento, rientro con sessione valida/scaduta, annullamento senza ripetizioni,
riprova manuale, scelta tra più wallet e completamento tardivo in background.
Coprono interruzioni in ogni fase della migrazione, ripresa, corruzione senza
fallback, recupero del nuovo staged e protezione dal rollback. Le primitive
AES-GCM effettive del runtime vengono eseguite con il backend crypto Node nei
test: seed ed entropia restano invariati e payload modificati vengono rifiutati.
I test MoonPay includono il journal che impedisce di ripetere un deposito
pending anche quando l'esito non è disponibile dopo il rientro. Il journal
contiene solo identificativi ed esiti pubblici, nessun segreto del wallet.

Risultati locali del 5 ottobre 2026: typecheck applicativo e Core superati;
199 test applicativi superati; bundle WDK rigenerato; build Android debug
arm64-v8a/x86_64 riuscita. Le patch sono state applicate due volte agli archivi
npm ufficiali originali; divergenze di file e versioni sono rifiutate dai test. Non sono state
eseguite prove su telefoni fisici: StrongBox/TEE effettivi, PIN soltanto,
modalità ridotta, rimozione della credenziale, riavvio, screenshot e transazioni
Bitcoin/TRON/MoonPay richiedono ancora verifica sul dispositivo.
La build di produzione e una revisione indipendente restano necessarie prima
di utilizzare fondi reali importanti. Nessuna certificazione o audit è implicito.

La modifica all'ingresso automatico è stata verificata con `npm run check`:
typecheck applicativo e 207 test superati. I test dei server locali richiedono
l'ascolto su localhost fuori dalla sandbox. La build Android debug è stata
ricompilata e aggiornata sull'emulatore: l'avvio carica la home senza il crash
`CalledFromWrongThreadException`. Gli eventi Expo riprodotti durante l'avvio
applicano `FLAG_SECURE` sul thread principale. Lo sblocco automatico aspetta
`Modal.onShow` prima di avviare i dialoghi, così la Modal non copre l'avviso
di protezione ridotta. I test coprono anche onShow duplicati e uscita dal primo
piano prima della visualizzazione. Il flusso PIN/biometria su un dispositivo
fisico resta da verificare.

## Fonti dell’implementazione attuale e legacy

- [Specifiche del servizio Gasfree](https://docs.gasfree.io/)
- [Configurazione Gasfree TRON](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/configuration/)
- [API Gasfree TRON](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/api-reference/)
- [Limiti Gasfree TRON](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/guides/send-transactions/)
- [Configurazione Bitcoin](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-btc/configuration/)
- [API Bitcoin](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-btc/api-reference/)

- [Storage WDK: configurazione](https://docs.wdk.tether.io/tools/react-native-secure-storage/configuration/)
- [Android Keystore](https://developer.android.com/privacy-and-security/keystore)
- [Autenticazione Android](https://developer.android.com/identity/sign-in/biometric-auth)

## Archivio delle procedure TRON precedenti

Le procedure seguenti non sono usate dal runtime attivo. I risultati storici
restano riferiti alla rete e al codice originariamente verificati.

## Configurazione dei servizi legacy TRON/GasFree

La configurazione di sviluppo usa Bitcoin testnet e TRON Nile; mainnet deve
essere selezionata esplicitamente. Endpoint, client Bitcoin e indirizzo del
service provider Gasfree sono configurabili. L'indirizzo del servizio viene
recuperato dalla sua configurazione reale con una richiesta pubblica di
lettura. Un solo provider valido viene selezionato automaticamente; quando
sono presenti più indirizzi, è necessaria una scelta esplicita. Non viene
usato l'indirizzo del contratto di verifica come fallback.

Le credenziali HMAC Gasfree sono rifiutate dalla configurazione mobile.
`backend/gasfreeProxy.mjs` le riceve dal processo server e autentica le
richieste tramite HMAC SHA256 Base64 di metodo + prefisso della rete + percorso
API + timestamp in secondi. Le destinazioni upstream sono fisse per rete;
redirect, query arbitrarie e percorsi non previsti vengono rifiutati.
Il body del trasferimento accetta soltanto i campi previsti, inclusa la firma,
con un limite di 16 KiB. Seed e chiavi private non sono campi accettati.
La validità crittografica della firma viene controllata dal servizio Gasfree;
il proxy non firma né autorizza autonomamente il trasferimento.

Il proxy richiede un token Bearer, confrontato a tempo costante, limita le
richieste e i tempi di attesa e non stampa credenziali o body. Il file locale
`.env.gasfree` viene creato con permessi 0600 ed escluso da Git. Il token mobile
non viene inoltrato a Gasfree. Il runtime richiede HTTPS per i proxy remoti;
HTTP è ammesso solo per gli indirizzi locali di sviluppo.
Il server ascolta su localhost per default. Il token condiviso generato dal
setup serve per le prove locali: un deployment pubblico richiede sessioni
utente, revoca e limiti per utente forniti dal sistema di autenticazione.
Non distribuire il token condiviso in una build pubblica.

Durante il recupero della configurazione l'inizializzazione automatica degli
account resta disabilitata. Accesso negato, timeout, elenco vuoto o non valido
producono un errore esplicito, senza inizializzare un provider inventato.
Un cambio di rete annulla la richiesta precedente, evitando di usare una
risposta della vecchia rete.
Le schermate usano le API applicative con i controlli di sessione del provider.


## Transazioni dell’implementazione attuale

Bitcoin gestisce BTC on-chain e restituisce commissioni in satoshi. WDK
costruisce, firma e trasmette la transazione; il limite di commissione è
configurabile sul modulo.

Gasfree TRON espone l'indirizzo del conto Gasfree per la ricezione di TRC20,
distinto dall'indirizzo del firmatario. Le commissioni sono pagate nel token
trasferito e possono includere l'attivazione del conto: Gasfree non significa
commissioni nulle. Il limite viene passato al singolo trasferimento.

Il risultato iniziale Gasfree contiene un transfer ID. La consultazione WDK
risolve quel riferimento verso la transazione TRON; la ricevuta nativa viene
esposta come dato opaco. L'invio non equivale a una conferma: consultare
`getTransaction` o `waitForTransaction` e controllare anche `success`.

I flussi Property presenti recuperano quote dal conto GasFree al conto TRON
standard e poi firmano il trasferimento con commissioni in TRX, come descritto
nel [README legacy](README.md#valore-immobiliare-nel-wallet-legacy-nile).
Questo percorso e i contratti Nile appartengono all’implementazione attuale;
non soddisfano il requisito Ethereum con commissioni in USDT. MoonPay è
documentato nella [guida dedicata](backend/MOONPAY.md).
