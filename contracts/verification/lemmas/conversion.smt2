; Mathematical integers. Each floor q = floor(x/y) is specified by its
; defining inequalities, with y > 0. Only successful transitions are modelled.
(set-logic QF_NIA)
(set-option :timeout 5000)
(declare-const s Int) ; Property supply
(declare-const p Int) ; valuation
(declare-const d Int) ; registered units
(declare-const b Int) ; actual balance, possibly including donations
(declare-const c Int) ; previous contribution of this Property
(declare-const other Int) ; sum of all other contributions
(declare-const t Int) ; TAG supply
(declare-const a Int) ; units deposited or withdrawn
(declare-const q Int) ; USD amount rounded down
(declare-const m Int) ; TAG minted or burned
(declare-const n Int) ; new contribution
(define-fun v () Int (+ other c))
(define-fun floorOf ((x Int) (y Int) (z Int)) Bool
    (and (> y 0) (<= (* z y) x) (< x (* (+ z 1) y))))
(assert (and (> s 0) (> p 0) (>= other 0) (<= 0 d) (<= d b) (<= b s)))
(assert (and (>= t 0) (= (= t 0) (= v 0)) (floorOf (* d p) s c)))

; Ordinary deposits. The change in aggregate collateral can exceed the
; standalone quote by one unit. Existing TAG holders cannot be diluted.
(push)
(assert (and (> a 0) (<= (+ b a) s) (> t 0) (> m 0)))
(assert (floorOf (* a p) s q))
(assert (floorOf (* q t) v m))
(assert (floorOf (* (+ d a) p) s n))
(define-fun afterDeposit () Int (+ v (- n c)))
(check-sat)
(push)
(assert (or (distinct afterDeposit (+ other n))
            (> (+ d a) (+ b a))
            (< (- n c) q) (> (- n c) (+ q 1))
            (<= afterDeposit 0)
            (< (* afterDeposit t) (* v (+ t m)))))
(check-sat)
(pop)
(pop)

; First deposit or restart after depletion.
(push)
(assert (and (= t 0) (> a 0) (<= (+ b a) s)))
(assert (and (floorOf (* a p) s q) (= m q) (> m 0)))
(assert (floorOf (* (+ d a) p) s n))
(check-sat)
(push)
(assert (or (< (+ v (- n c)) m) (> (+ v (- n c)) (+ m 1))
            (distinct (+ v (- n c)) (+ other n))))
(check-sat)
(pop)
(pop)

; Partial redemption. The amount released cannot cost more than the quote.
(push)
(assert (and (> m 0) (< m t) (> a 0) (<= a d)))
(assert (floorOf (* m v) t q))
(assert (floorOf (* q s) p a))
(assert (floorOf (* (- d a) p) s n))
(define-fun afterExit () Int (- v (- c n)))
(check-sat)
(push)
(assert (or (distinct afterExit (+ other n))
            (< (- b a) (- d a))
            (< (- c n) 0) (> (- c n) q)
            (<= afterExit 0)
            (< (* afterExit t) (* v (- t m)))))
(check-sat)
(pop)
(pop)

; Final redemption takes all registered units of exactly one property.
; Other properties can still have registered units with zero rounded value.
(push)
(assert (and (> t 0) (= m t) (= v c) (= a d) (> a 0)))
(check-sat)
(push)
(assert (or (distinct other 0) (distinct (- v c) 0)
            (distinct (- t m) 0) (< (- b a) 0)))
(check-sat)
(pop)
(pop)

; Repricing replaces exactly one contribution. Exclude a zero-value live supply.
(push)
(declare-const newPrice Int)
(assert (and (> newPrice 0) (floorOf (* d newPrice) s n)))
(define-fun repriced () Int (ite (>= n c) (+ v (- n c)) (- v (- c n))))
(assert (= (= repriced 0) (= t 0)))
(check-sat)
(push)
(assert (or (distinct repriced (+ other n)) (< repriced 0)
            (and (= d 0) (distinct repriced v))))
(check-sat)
(pop)
(pop)

; Composition of two non-diluting steps at fixed valuations.
; If the TAG supply returns to its starting point, backing cannot decrease.
(push)
(declare-const middleSupply Int)
(declare-const middleValue Int)
(declare-const endSupply Int)
(declare-const endValue Int)
(assert (and (> t 0) (> middleSupply 0) (> endSupply 0) (> middleValue 0) (> endValue 0)))
(assert (>= (* middleValue t) (* v middleSupply)))
(assert (>= (* endValue middleSupply) (* middleValue endSupply)))
(check-sat)
(push)
(assert (or (< (* endValue t) (* v endSupply))
            (and (= endSupply t) (< endValue v))))
(check-sat)
(pop)
(pop)

; A fresh deposit immediately followed by burning exactly the new TAG.
; Use the two bounds proved for deposits above, allowing any existing backing.
; The destination Property may differ from the source.
(push)
(declare-const delta Int)
(declare-const exitQuote Int)
(declare-const outSupply Int)
(declare-const outPrice Int)
(declare-const released Int)
(assert (and (> t 0) (> a 0) (> m 0) (> outSupply 0) (> outPrice 0)))
(assert (floorOf (* a p) s q))
(assert (floorOf (* q t) v m))
(assert (and (>= delta q) (<= delta (+ q 1))))
(assert (floorOf (* m (+ v delta)) (+ t m) exitQuote))
(assert (and (floorOf (* exitQuote outSupply) outPrice released) (> released 0)))
(check-sat)
(push)
(assert (or (> exitQuote q)
            (> (* released outPrice s) (* a p outSupply))
            (and (= outPrice p) (= outSupply s) (> released a))))
(check-sat)
(pop)
(pop)

; Two deposits at a fixed valuation. A non-decreasing TAG price after
; the first deposit cannot make splitting more profitable than one deposit.
(push)
(declare-const a2 Int)
(declare-const q2 Int)
(declare-const m2 Int)
(declare-const combinedQuote Int)
(declare-const combinedMint Int)
(declare-const v2 Int)
(assert (and (> t 0) (> a 0) (> a2 0) (> m 0) (> m2 0) (> v2 0)))
(assert (floorOf (* a p) s q))
(assert (floorOf (* a2 p) s q2))
(assert (floorOf (* (+ a a2) p) s combinedQuote))
(assert (floorOf (* q t) v m))
(assert (>= (* v2 t) (* v (+ t m))))
(assert (floorOf (* q2 (+ t m)) v2 m2))
(assert (floorOf (* combinedQuote t) v combinedMint))
(check-sat)
(push)
(assert (or (> (+ q q2) combinedQuote) (> (* m2 v) (* q2 t))))
(check-sat)
(pop)
(assert (and (<= (+ q q2) combinedQuote) (<= (* m2 v) (* q2 t))))
(check-sat)
(push)
(assert (> (+ m m2) combinedMint))
(check-sat)
(pop)
(pop)

; Aggregate cost of any sequence of partial exits satisfying the proven
; price inequality, measured in registered collateral at fixed valuations.
(push)
(declare-const supplyLeft Int)
(declare-const valueLeft Int)
(declare-const budget Int)
(assert (and (> t 0) (> supplyLeft 0) (< supplyLeft t) (> valueLeft 0)))
(assert (>= (* valueLeft t) (* v supplyLeft)))
(assert (floorOf (* (- t supplyLeft) v) t budget))
(check-sat)
(push)
(assert (> (- v valueLeft) budget))
(check-sat)
(pop)
(pop)

; An unsolicited Property transfer changes only the excess balance.
; Later deposits and exits must leave exactly that excess unregistered.
(push)
(declare-const gift Int)
(declare-const movement Int)
(assert (and (> gift 0) (<= (+ b gift) s)
             (>= (+ d movement) 0) (<= (+ b gift movement) s)))
(check-sat)
(push)
(assert (or (< (+ b gift movement) (+ d movement))
            (distinct (- (+ b gift movement) (+ d movement)) (+ (- b d) gift))))
(check-sat)
(pop)
(pop)
