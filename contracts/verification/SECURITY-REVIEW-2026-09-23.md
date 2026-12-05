> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

# Revisione di sicurezza — 23 settembre 2026

> Documento storico della versione identificata dagli hash in fondo. La successiva correzione di R2 è descritta in [ROUNDING-FIX-2026-09-23.md](ROUNDING-FIX-2026-09-23.md). I due witness originari di R2 sono stati convertiti in regressioni del comportamento corretto; i log storici restano conservati. R3 è stato corretto il 24 settembre 2026, come indicato nella relativa sezione. R1 e R4 restano aperti.

**Giudizio: non approvato per produzione con fondi reali nello stato esaminato.**

Revisione locale di `src/liquidityPool.sol`, `src/Tokens/Property.sol`, `src/Tokens/TAG.sol`, interfacce, configurazione, test e documentazione di verifica. Non è un audit dell'intero wallet Android/RGB, dell'SDK WDK, della custodia delle chiavi o di una distribuzione su rete. Non è stata dimostrata una vulnerabilità critica di furto accessibile a utenti senza privilegi. Sono stati riprodotti difetti contabili e di configurazione, oltre a un rischio amministrativo con impatto potenzialmente critico. Nessun sorgente di produzione è stato modificato.

## R1 — Rischio amministrativo con impatto critico: collaterale arbitrario

Riferimenti: `src/liquidityPool.sol:59`, `:420`, `:490`, `:330`; `src/Tokens/Property.sol:23`.

L'owner può autorizzare nuove proprietà immediatamente. Il valore iniziale di una Property è scelto nel costruttore, senza un limite economico o attestazione verificata dal pool. Il limite annuale di rivalutazione non limita il valore iniziale di una nuova proprietà. L'owner può quindi distribuire una Property a proprio beneficio, assegnarle un valore arbitrariamente elevato, autorizzarla, depositarla, ricevere TAG e venderli contro la riserva del pool. Non servono token con codice malevolo: basta il contratto Property di produzione.

Il test `test_ownerCanAuthorizeSelfIssuedCollateralAndExtractQuoteReserve` finanzia la liquidità con un utente distinto dall'owner. Converte una proprietà autoemessa e scambia soltanto i TAG ottenuti da quel deposito, estraendo oltre il 99,7% della riserva Quote. Quote è il sostituto ERC20 locale usato nel test, non USDT distribuito su rete.

**Precondizione:** owner malevolo o compromesso. È un potere fiduciario già implicito nel README, non un bypass di `onlyOwner`. La corrispondenza tra token e immobili reali non è attestabile da questi contratti. La sua accettabilità dipende dalla governance e dal modello di custodia effettivamente distribuiti, qui non verificati.

Prima della produzione: definire e verificare ammissione del collaterale e valutazioni, limiti di esposizione, gestione delle chiavi e governance. Multisig e timelock possono ridurre il rischio operativo, ma non certificano il valore economico degli immobili e non eliminano una governance malevola. Riferimento generale: [OpenZeppelin Access Control](https://docs.openzeppelin.com/contracts/5.x/access-control).

## R2 — Media: arrotondamenti incoerenti possono bloccare le conversioni

Riferimenti: `src/liquidityPool.sol:439`, `:490`, `:77`, `:80`, `:116`, `:542`, `:592`.

I depositi aggiungono a TAG il valore arrotondato di ciascuna operazione. Le rivalutazioni e le notifiche di mint calcolano invece differenze sul collaterale aggregato. In generale `floor(a) + floor(b)` non coincide con `floor(a + b)`. Anche il riscatto sottrae il controvalore TAG prima dell'ultimo arrotondamento dei token Property restituiti. Non esiste una contabilità per proprietà che riconcili questi residui.

Riproduzione minima, con contratti di produzione e proprietà correttamente collegata:

1. Supply Property `S = 21_000_000 * 10**6`, valore iniziale `1,5 * S`.
2. Due depositi separati di **una unità minima** Property ciascuno: supply TAG = 2, valore TAG = 2; il valore aggregato del collaterale è invece 3.
3. Dopo 365 giorni, rivalutazione consentita a `0,75 * S`: il valore aggregato passa da 3 a 1.
4. Il pool sottrae 2 e porta il valore TAG a zero, lasciando supply TAG = 2 e due unità Property depositate.
5. Sia un nuovo deposito consistente sia un riscatto falliscono con `Token values must be > 0`.

Un secondo test, con dieci microdepositi e rapporto iniziale 1,9, dimostra che una successiva riduzione annuale consentita fallisce con underflow `Panic(0x11)`.

**Limite della gravità dimostrata:** i witness usano importi minimi e rivalutazioni amministrative legittime; non dimostrano il drenaggio di un pool di dimensioni reali. Il blocco non va descritto come necessariamente permanente: una successiva rivalutazione positiva potrebbe recuperarlo. Tuttavia entrambe le conversioni possono diventare indisponibili e il normale deposito non ripristina il sistema.

Correzione richiesta: contabilità coerente del valore attribuito a ciascun collaterale, con una politica esplicita sui residui di arrotondamento. Aggiungere invarianti indipendenti su collaterale effettivamente registrato, valore TAG e disponibilità dopo depositi frazionati, riscatti, mint e rivalutazioni. L'invariante attuale riproduce principalmente la somma delle variazioni contabilizzate e non esclude questi witness.

## R3 — Media, dipendente dalla configurazione: collegamento Property/pool non imposto

**Aggiornamento del 24 settembre 2026:** corretto nel sorgente corrente. `propertyToTAG` richiede che `IPROP(_property).pool()` coincida con il pool ricevente prima di accettare il deposito. Il witness è sostituito da una regressione che verifica il rifiuto senza effetti, il successivo collegamento e la sincronizzazione del mint annuale; un secondo test verifica il rifiuto delle proprietà collegate a un altro pool. La descrizione seguente si riferisce alla versione storica. La correzione richiede un nuovo deployment e non riconcilia stati già incoerenti.

Riferimenti: `src/liquidityPool.sol:59`, `:423`; `src/Tokens/Property.sol:173`, `:183`.

Whitelist e collegamento al pool sono operazioni distinte. `propertyToTAG` verifica la whitelist ma non che `Property.pool()` corrisponda al pool ricevente. Una proprietà autorizzata ma non collegata può essere depositata normalmente; dopo un anno il suo owner può eseguire mint senza callback. Il valore TAG resta invariato anche se il collaterale è stato diluito. Un collegamento a un altro pool è un'ulteriore configurazione non esclusa dal controllo attuale.

Il test `test_unlinkedWhitelistedPropertyMintsWithoutSynchronizingTAG` deposita l'intera supply, esegue il mint annuale e verifica che `TAG.getValue()` superi il valore corrente della quota immobilizzata.

Il README prescrive l'ordine corretto di configurazione; il contratto però accetta anche lo stato scorretto. Occorre impedire le conversioni prima che il collegamento al pool corretto sia stato verificato, mantenendo possibile la fase di registrazione necessaria a `Property.setPool`.

## R4 — Media: manca il minimo ricevuto nella conversione Property → TAG

Riferimento: `src/liquidityPool.sol:420`.

La funzione accetta soltanto proprietà e quantità da depositare. Non è possibile indicare un minimo netto di TAG ricevuti. Una variazione delle valutazioni tra quotazione e inclusione della transazione cambia il risultato senza consentire al chiamante di rifiutarlo automaticamente.

Il test `test_pendingPropertyDepositAcceptsHalfTheQuotedTAG` raddoppia legittimamente la valutazione della proprietà che finanzia i TAG già emessi, lasciando invariata la proprietà depositata dall'utente. Il deposito successivo riesce ricevendo 499 TAG anziché i 998 quotati in precedenza.

Questo dimostra l'assenza della protezione sull'output, **non una perdita automatica del 50% del controvalore**, dato che anche il prezzo contabile TAG cambia. Aggiungere `minTAGOut` sul netto dopo commissioni; considerare una scadenza per tutte le operazioni sensibili al prezzo.

## Verifiche eseguite e limiti

| Verifica | Risultato |
| --- | --- |
| Suite preesistente, `forge test --summary` | 194 superati, 0 falliti |
| Suite preesistente, profilo `security` | 194 superati, 0 falliti; 10.000 casi fuzz, invariante 1.000 sequenze / 100.000 chiamate / 0 revert |
| Profilo Foundry `formal` | 40 superati, 0 falliti; non è una nuova campagna Kontrol |
| Nuovi witness, `forge test --match-contract SecurityReviewTest -vv` | 5 superati: confermano i comportamenti segnalati |

I test aggiunti sono in `test/securityReview.t.sol`. I log di questa revisione sono in `verification/results/security-review-2026-09-23/`. I due profili della suite preesistente sono stati avviati prima dell'aggiunta dei witness; i cinque nuovi test sono stati eseguiti separatamente.

Sono presenti difese utili: `nonReentrant`, autorizzazioni mint/burn, `SafeERC20`, controlli di saldo/supply, minimi per swap/riscatti/liquidità e test avversariali. Non è stato confermato un bypass di tali difese da parte di un utente non autorizzato. Questo non dimostra l'assenza di altri difetti.

Le 34 prove Kontrol storiche non sono certificazioni del codice corrente: il README lo dichiara esplicitamente. Non sono state rieseguite in questa revisione. La suite locale usa Property come Quote, quindi non verifica USDT reale, blacklist/pause, rete/EVM di destinazione o bytecode distribuito. Non è stata eseguita una nuova misurazione della coverage. Prima dell'uso con fondi reali servono correzioni dei difetti, verifiche sul deployment concreto e revisione indipendente della versione finale, compreso il modello economico e amministrativo.

SHA-256 dei sorgenti esaminati:

```text
b4cce87869cdbd87e4ce027d8f071a132ba04a8132c91f58f3707ba67f7e4d91  src/liquidityPool.sol
d236944d73439d30bcbff06e4dcc57801ac540434d5315617cbaceab8178d30b  src/Tokens/Property.sol
54e7f79c4183bdf71601afc218a757ebce6191ba23a76cd50f21f7b52662da87  src/Tokens/TAG.sol
```
