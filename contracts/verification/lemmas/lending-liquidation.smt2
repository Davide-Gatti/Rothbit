; Limite delle quote trasferibili in liquidationQuote, senza overflow.
; I rapporti prezzo/scala rimangono identici fra preventivo e sequestro.
; Per USDT entrambi valgono 1. Nessuna ipotesi di parità fra i due asset.
(set-logic QF_NRA)
(declare-const available Real)
(declare-const shares Real)
(declare-const assets Real)
(declare-const collateralPrice Real)
(declare-const collateralScale Real)
(declare-const debtPrice Real)
(declare-const debtScale Real)
(declare-const bonus Real)
(declare-const paid Real)
(assert (and (> available 0) (>= shares available) (> assets 0)
             (> collateralPrice 0) (> collateralScale 0)
             (> debtPrice 0) (> debtScale 0) (> bonus 0) (> paid 0)))

; Rilassamento sui reali. Ogni quoziente intero valido soddisfa questi
; vincoli di arrotondamento, con denominatori strettamente positivi.
(define-fun down ((q Real) (n Real) (d Real)) Bool
    (and (<= (* q d) n) (< n (* (+ q 1) d))))
(define-fun up ((q Real) (n Real) (d Real)) Bool
    (and (< (* (- q 1) d) n) (<= n (* q d))))
(declare-const deposit Real)
(declare-const value Real)
(declare-const net Real)
(declare-const cap Real)
(assert (down deposit (* available assets) shares))
(assert (down value (* deposit collateralPrice) collateralScale))
(assert (down net (* value 10000) (+ 10000 bonus)))
(assert (down cap (* net debtScale) debtPrice))

; A parità di limite il contratto trasferisce direttamente tutte le quote.
; Per i pagamenti inferiori calcola il sequestro con arrotondamento per eccesso.
(assert (< paid cap))
(declare-const usd Real)
(declare-const gross Real)
(declare-const amount Real)
(declare-const seized Real)
(assert (up usd (* paid debtPrice) debtScale))
(assert (up gross (* usd (+ 10000 bonus)) 10000))
(assert (up amount (* gross collateralScale) collateralPrice))
(assert (up seized (* amount shares) assets))
; Per due interi x e y vale x <= y oppure x - 1 >= y.
; Conserviamo questa separazione anche nel dominio reale più ampio.
(assert (or (<= usd net) (>= (- usd 1) net)))
(assert (or (<= gross value) (>= (- gross 1) value)))
(assert (or (<= amount deposit) (>= (- amount 1) deposit)))
(assert (or (<= seized available) (>= (- seized 1) available)))
; Esempio intero a prezzo unitario, bonus 5%, 10 quote e pagamento di 1.
(push)
(assert (and (= shares 10) (= available 10) (= assets 10) (= bonus 500)
             (= collateralPrice 1) (= collateralScale 1) (= debtPrice 1) (= debtScale 1)
             (= deposit 10) (= value 10) (= net 9) (= cap 9) (= paid 1)
             (= usd 1) (= gross 2) (= amount 2) (= seized 2)))
(check-sat-using qfnra-nlsat)
(pop)

; Ricerca di un controesempio senza i vincoli dell'esempio.
(push)
(assert (> seized available))
(check-sat-using qfnra-nlsat)
(pop)
