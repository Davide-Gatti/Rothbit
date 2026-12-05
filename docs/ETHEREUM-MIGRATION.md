# Migrazione Ethereum: stato e verifiche

Il runtime attivo registra Bitcoin e Ethereum L1 mediante il modulo ufficiale
WDK ERC-4337 `1.0.0-beta.20`, con Safe modules 0.3.0 e EntryPoint v0.7.
Core beta.14 e Bitcoin beta.17 sono conservati. Il lockfile richiede npm 11.6.0;
le override unificano Wallet base beta.17 (anche per MoonPay) e i moduli Expo
57 già utilizzati dall’app. Le patch di custodia restano applicate.

Sepolia è il default di sviluppo; produzione richiede chain ID 1 e USDT
mainnet ufficiale. RPC, chiave Pimlico, paymaster e token Sepolia devono essere
configurati e verificati localmente. Il proxy autenticato verifica rete,
contratti, decimali, catalogo e quote del paymaster. Non esiste fallback ETH o
sponsorizzazione. Preventivo e massimo USDT precedono la firma; il limite
approvato viene passato alle operazioni WDK.

Il journal condiviso dello smart account impedisce broadcast concorrenti e
ripetizioni dopo timeout o riavvio. Una receipt esplicita di successo o
fallimento libera il blocco. Un rifiuto WDK del massimo commissioni avviene
prima del broadcast e consente un nuovo preventivo. Un timeout senza hash
rimane bloccato: l’app non offre reset o reinvio automatici senza riconciliare
l’esito. Gli hash UserOperation e transazione sono distinti; `actualGasCost`
in ETH non viene presentato come costo USDT effettivo.

Le Property vengono scoperte dai log ricevuti, paginati, e verificate tramite
RPC a un singolo blocco incluso (`latest`), senza attendere la finalizzazione. Categoria, whitelist, collegamento,
supply e valutazione usano confronti esatti e aritmetica intera.
La paginazione dei log riduce l'intervallo quando il provider segnala un
limite di blocchi, ripetendo la stessa pagina senza saltare blocchi. Il limite
Alchemy Free di 10 blocchi è stato verificato sul RPC Sepolia reale; errori
di autenticazione o altre letture fallite non diventano saldi zero.
Ogni pagina completata salva indirizzi scoperti, ultimo blocco scansionato e
limite del provider in una cache locale separata per wallet, indirizzo, rete,
RPC e pool. Timeout, interruzioni e riavvii riprendono dalla pagina successiva;
il cursore dei saldi verificati avanza soltanto dopo la verifica completa.
La prima scansione può richiedere diversi minuti sui provider con intervalli
di 10 blocchi; gli aggiornamenti successivi leggono soltanto i nuovi log e
verificano nuovamente i saldi al blocco incluso corrente. I 64 blocchi più
recenti vengono riletti per intercettare riorganizzazioni della catena.
Mancando pool configurate compare «Configurazione immobili Ethereum mancante».
Su Sepolia TAG e pool `ITA03A` sono deployati e configurati
dal 10 ottobre 2026; gli artefatti della Property di prova collegata alla pool
sono nella sottocartella `properties` e riportano il deployment del 12 ottobre.
Receipt, bytecode e collegamenti sono
verificati via RPC; gli artefatti sono in
`contracts/deployments/ethereum/sepolia/ITA03A`. Le letture attendono la
prima inclusione del deployment in un blocco. Mainnet non ha deployment configurati.
La home conserva in cache l'ultima valutazione immobiliare disponibile e la
mostra anche alla riapertura, includendola nel totale mentre le letture vengono
aggiornate. Il totale mostra «saldo non aggiornato, attendi qualche minuto» finché tutti i contributi
non tornano aggiornati. La cache è separata per wallet, rete, account e pool;
un cambio di indirizzo Ethereum invalida anche la valutazione immobiliare.
Prima della prima valutazione resta visibile il subtotale crypto con lo stesso
avviso, senza attribuire valore zero agli immobili o salvarlo come totale
patrimoniale completo. I saldi Nile non vengono
reinterpretati; cache e journal Ethereum hanno namespace nuovi.

La schermata **Scambia** integra la conversione di un immobile posseduto nel
fondo della stessa categoria. Attualmente è disponibile soltanto per `ITA03A`
su Sepolia. La scelta del fondo conserva il codice esatto `ITA03A`: il prefisso
`#` è soltanto grafico. L'importo inserito in EUR viene convertito in unità
Property usando valutazioni e cambio aggiornati con aritmetica intera.

`ethers.Interface` codifica la chiamata al proxy della pool; firma e invio sono
eseguiti dallo smart account WDK ERC-4337. Se necessario, il batch contiene
prima `approve(pool, quantità)` e poi `propertyToTAG(property, quantità)`.
Il pulsante **Mostra preventivo** carica la quantità netta stimata in `ITA03A`,
il deposito in EUR e la commissione di rete in USDT. Modificare gli input
invalida il preventivo e richiede un nuovo clic, senza caricarlo automaticamente.
La quantità nella parte **A** si aggiorna invece automaticamente con una lettura
della valutazione e del cambio, senza richiedere il preventivo delle commissioni WDK.
Il limite USDT resta applicato all'invio; su Sepolia il token è di test.
Il preventivo scade dopo 60 secondi. Nessuna operazione
viene inviata senza la conferma dell'utente. Il contratto deployato non offre
un minimo di TAG ricevuti: la stima non è un output garantito.

Il diario della conversione conserva lo stato prima dell'invio, blocca i
duplicati in caso di timeout e riprende il controllo dell'esito alla riapertura.
La conferma richiede il successo della UserOperation; l'evento
`PropertyConvertedToTAG` fornisce la quantità netta ricevuta. Property e TAG
del wallet vengono valorizzati allo stesso blocco incluso e sommati senza
contare di nuovo il collaterale depositato nella pool. La cache del riepilogo
usa ora il namespace `rothbit-wallet-summary-ethereum-v3`; scoperta Property e
diari esistenti restano conservati. Le altre coppie non inviano transazioni e
non mostrano un successo simulato.

Riferimento ufficiale WDK per batch, preventivo e limite `transactionMaxFee`:
https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/guides/send-transactions/

MoonPay conserva il modulo ufficiale e Bitcoin. USDT viene abilitato solo se
catalogo, ambiente, rete, contratto e sei decimali corrispondono. La sandbox
non abilita Sepolia implicitamente. Un deposito USDT conserva subito l’hash
UserOperation e comunica al checkout l’hash Ethereum solo dopo conferma.

## Verifica locale

- Typecheck TypeScript passato; 281 test applicativi passati, comprese custodia e Bitcoin.
- Test simulati per autenticazione/configurazione proxy, quote, saldo USDT,
  limiti, receipt, timeout, concorrenza, persistenza, Property e catalogo MoonPay.
- Bundle BareKit Android arm64 e x86_64 e collegamento degli addon nativi.
- Build Android debug con SDK locale e Gradle offline.
- Build e suite Foundry EVM: 233 test passati in 17 suite; controlli storage categorie e validazione upgrade passati.
  Anche il test degli strumenti contrattuali è passato.
  Le fixture incompatibili devono essere respinte dalla validazione.

Successivamente sono stati verificati RPC/Pimlico reali su Sepolia e il
deployment amministrativo di TAG/pool `ITA03A`, senza Property. Le quattro
transazioni riuscite e il primo tentativo fallito sono archiviati separatamente.
La suite Foundry comprende ora 237 test passati; il typecheck e i test dei
deployment nell'app sono passati. Nessun deployment mainnet, acquisto fiat
reale o trasferimento utente ERC-4337 è stato effettuato; la verifica sorgenti
sull'explorer resta da eseguire. Gli strumenti, manifesti,
rapporti e indirizzi TRON/Nile originali restano nell’archivio legacy e non
certificano Ethereum.

## Fonti ufficiali verificate

- [Configurazione WDK ERC-4337](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/configuration/)
- [API WDK ERC-4337](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/api-reference/)
- [Uso WDK MoonPay](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/usage/)
- [Catalogo token Pimlico](https://docs.pimlico.io/references/paymaster/erc20-paymaster/endpoints/pimlico_getSupportedTokens)

La prima conferma canonica di una conversione o di un invio richiede subito
un aggiornamento del portafoglio, senza attendere un altro blocco o il normale
intervallo di aggiornamento. Questo si aggiunge al refresh già presente per
depositi e ritiri di liquidità. Le letture RPC continuano a verificare rete,
collegamenti, saldi e valutazioni; il completamento di una firma da solo non
rende aggiornati i dati.
