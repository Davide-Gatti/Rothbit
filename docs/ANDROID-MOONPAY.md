# MoonPay nell'APK autonomo

L'APK 0.1.2 include il proxy Ethereum online, ma non le impostazioni MoonPay.
Lo sviluppo locale riceve quelle impostazioni da `.env.moonpay` e utilizza
un servizio sul computer. Il telefono richiede un servizio HTTPS separato.

## Servizio privato sandbox

Il servizio `rothbit-moonpay-sandbox` usa il piano free di Render, nello spazio
`My Workspace` già confermato, con sorgenti isolate sul ramo
`deploy/moonpay-private-test`. Commit:
`41bb6faf60b8ed0a47b706cf1714df8a9ed46aee`.
Il pacchetto contiene soltanto server, policy, test e manifest con lockfile;
usa il modulo ufficiale `@tetherto/wdk-protocol-fiat-moonpay` 1.0.0-beta.3.
Le credenziali sono impostate separatamente nelle variabili Render.

`MOONPAY_DEPLOYMENT_MODE=private-test` richiede Render, ambiente sandbox,
wallet testnet e la porta assegnata dall'hosting. Lo sviluppo locale conserva
il listener loopback. `/ready` controlla il processo senza esporre dati;
`/health` e `/sign` richiedono il token. Il token condiviso è destinato alla
prova privata, non sostituisce sessioni utente per la produzione.

Il listener ospitato legge l'IP cliente dall'ingresso Cloudflare di Render,
con protocollo inoltrato HTTPS e header `CF-Connecting-IP` valido. Non usa
l'IP del server come ripiego. Il listener locale continua a ignorare gli
header inoltrati e conserva il rilevamento sandbox per ADB.
L'IP viene canonicalizzato e vincolato tramite HMAC prima della firma URL.
L'ingresso Render è un confine di fiducia esplicito: questa modalità non va
riutilizzata su un listener esposto direttamente o con proxy differenti.

Fonti: [ingresso Render](https://render.com/articles/how-render-handles-ddos-attacks),
[header Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/),
[IP matching MoonPay](https://dev.moonpay.com/widget/on-ramp/customization/ip-matching),
[modulo WDK MoonPay](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/usage/).

## Configurazione APK

`.env.android` aggiunge le quattro variabili pubbliche MoonPay indicate nel
file di esempio. Il Secret non viene copiato nell'app. `npm run apk:android`
richiede entrambi i servizi verificati e incorpora soltanto le sette variabili
previste, invalidando la cache anche quando cambia solo la configurazione.

Il catalogo effettivo continua a decidere quali asset sono disponibili.
USDT Ethereum non diventa disponibile in sandbox per effetto del deployment.
Il percorso di prova EVM esistente usa MoonPayToken secondo la relativa
documentazione del progetto, senza presentarlo come USDT reale o oro reale.

## Verifiche del 17 ottobre 2026

TypeScript e 493 test sono passati. Il pacchetto Render ha completato i test
prima dell'avvio. Il servizio HTTPS ha superato la verifica autenticata di
ambiente, rete e chiave; una richiesta senza token riceve 401.

Una verifica reale con il modulo WDK ha letto il catalogo, ottenuto un
preventivo BTC da 20 EUR sandbox e generato un checkout firmato verso un
indirizzo testnet derivato da una mnemonic pubblica di fixture. La firma HMAC
è stata verificata localmente. La richiesta con IP falsificati negli header
è stata rifiutata dall'ingresso con HTTP 403. Nessun pagamento è stato
inviato e nessun wallet dell'utente è stato usato.

Il catalogo interrogato esclude USDT in sandbox; il percorso EVM di prova
MoonPayToken risulta disponibile. Queste verifiche non certificano un
acquisto, un deposito o un accredito completato.

## APK 0.1.3 e prova Android 11

`npm run apk:android` ha prodotto
`.expo/apk/rothbit-wallet-testnet-0.1.3.apk`, codice versione 4.
SHA-256: `f0dd57a4ffc8a3e5afc58388e03260a7fd2c53cff49deef851ef286642bd35da`.
Il certificato coincide con le versioni precedenti, quindi si installa come
aggiornamento senza cancellare il wallet. Le sette impostazioni pubbliche
sono presenti nel bundle; chiave Pimlico e Secret MoonPay sono assenti sia
in UTF-8 sia in UTF-16LE.

L'APK è stato aggiornato sull'emulatore Android 11. Un wallet temporaneo,
senza fondi e distinto da quello dell'utente, ha completato il percorso
`Compra → Compra in euro → Bitcoin → 20 EUR → Mostra preventivo`.
Il preventivo è arrivato attraverso i servizi online senza inoltri ADB.
`Continua su MoonPay` ha aperto la WebView: il caricamento ha raggiunto
la pagina MoonPay con i pulsanti `Sign in with Apple` e `Sign in with Email`.
Non sono stati inseriti dati personali né inviati pagamenti. Il wallet
temporaneo è stato eliminato dai dati dell'emulatore dopo la verifica.
