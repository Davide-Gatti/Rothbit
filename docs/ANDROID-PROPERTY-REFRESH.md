# Saldo immobiliare fermo su «Non aggiornato» — 0.1.6

Il recupero rapido tramite indice Alchemy era limitato alla prima scoperta,
quando la cache non aveva ancora un blocco verificato. Dopo ore o giorni senza
aprire l'app, una cache già verificata ripartiva invece dai log ordinari. Il
provider configurato limita ogni pagina a dieci blocchi. Un arretrato di
50.000 blocchi richiedeva quindi circa 5.000 richieste sequenziali, con una
pausa di 200 ms fra pagine e un limite di 60 secondi per tentativo. I checkpoint
salvavano l'avanzamento, ma il saldo restava non aggiornato fino alla fine.
I 64 blocchi ricontrollati a ogni tentativo rallentavano ulteriormente la ripresa.

La 0.1.6 usa l'indice anche per una cache verificata quando l'intervallo da
recuperare supera 256 blocchi. La richiesta parte dall'intervallo ancora da
verificare, conserva i contratti già conosciuti, pagina tutti i risultati e
ricontrolla i 64 blocchi recenti con i log. Saldi, supply, valori, categorie
esatte e collegamenti Property/TAG/pool continuano a essere verificati on-chain
allo stesso blocco. L'indice non certifica il valore del portafoglio. In caso
di indice assente o malformato si mantiene la scansione ordinaria: non viene
saltato lo storico e non viene dichiarato un falso saldo vuoto o aggiornato.

## Verifica del 21 ottobre 2026

Con l'indirizzo pubblico fornito dall'utente, in sola lettura e simulando una
cache arretrata di 50.000 blocchi, la nuova lettura di Property/TAG e liquidità
è terminata in circa **2,45 secondi**; il ciclo successivo in **1,72 secondi**.
Il recupero ha usato una richiesta indicizzata e sette pagine di log recenti.
La cache simulata non è una copia della cache del Galaxy A50. Questi tempi
sono misure dalla postazione di sviluppo, non una promessa sulla rete mobile.

La prova dell'algoritmo precedente sullo stesso indirizzo, fermata dopo venti
pagine, lasciava ancora 49.864 blocchi da leggere e nessun avanzamento del
cursore dei saldi verificati. Il nuovo percorso completo, dalla scoperta di
tutti i contratti fino all'allineamento delle Property con la liquidità, ha
restituito `status: ready` in 3,36 secondi; ripetuto con cache arretrata e
contratti conosciuti, in 2,50 secondi.

I nuovi test riproducono il difetto con un cursore vecchio e un grande
arretrato. Verificano anche nuovi immobili, conservazione dei contratti noti,
rilettura dei saldi in uscita e mancato avanzamento del cursore verificato
quando l'indice è indisponibile o contiene dati fuori intervallo.

## Avvio del lettore della liquidità

È stato corretto anche un blocco distinto del ciclo di vita: il riepilogo
immobiliare aspetta che `useLiquidityPortfolio` sia pronto. Quel lettore
richiedeva uno stato iniziale esattamente `active`, mentre Property e saldi
crypto accettavano anche uno stato ancora sconosciuto. Ora liquidità e suo
storico partono anche nello stato iniziale sconosciuto e rileggono lo stato
dopo aver registrato il listener, recuperando una transizione avvenuta fra
render e sottoscrizione. Background e inactive espliciti sospendono le letture.

I sette test di `tests/liquidity-portfolio-refresh.test.mjs` coprono i blocchi
riprodotti prima della correzione, polling, ripresa, cambio wallet, rifiuto dei
risultati vecchi e conservazione degli avvisi in caso di errore reale. Sul
telefono dell'utente il passaggio Home/riapertura non ha eliminato l'avviso:
il solo difetto di avvio non spiegava quindi il suo caso.

TypeScript passa. La suite completa passa 508 test su 509: l'unico errore è
il controllo preesistente del numero WhatsApp in `frontend-ui.test.mjs`, che
si aspetta un valore diverso da quello attuale nel frontend, non modificato
da questo intervento. Le verifiche non hanno inviato transazioni.
La suite mirata completa su portafoglio, liquidità, cronologia, riepilogo e
aggiornamenti automatici passa tutti i **111 test**.

APK aggiornabile: `.expo/apk/rothbit-wallet-testnet-0.1.6.apk`, versionCode 7.
Stessa firma delle build precedenti; installare con **Aggiorna**, senza
disinstallare o cancellare i dati dell'app.
SHA-256: `fcb5977b7fdff9bdca8a6552e8b517e29cbb01def4823ff2e934712514f286ff`.

Riferimenti: [API di scoperta indicizzata Alchemy](https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers),
[limiti dei log Alchemy](https://www.alchemy.com/docs/chains/ethereum/ethereum-api-endpoints/eth-get-logs),
[ciclo di vita AppState di React Native](https://reactnative.dev/docs/appstate).
