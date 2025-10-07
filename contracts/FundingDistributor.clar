(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PROPOSAL u101)
(define-constant ERR-INVALID-MILESTONE u102)
(define-constant ERR-INVALID-AMOUNT u103)
(define-constant ERR-INVALID-TRANCHE u104)
(define-constant ERR-MILESTONE-NOT-VERIFIED u105)
(define-constant ERR-FUNDS-INSUFFICIENT u106)
(define-constant ERR-PROPOSAL-NOT-FOUND u107)
(define-constant ERR-ALREADY-FUNDED u108)
(define-constant ERR-INVALID-ORACLE u109)
(define-constant ERR-INVALID-RECIPIENT u110)
(define-constant ERR-INVALID-TIMESTAMP u111)
(define-constant ERR-PROPOSAL-EXPIRED u112)
(define-constant ERR-MAX-TRANCHES-EXCEEDED u113)
(define-constant ERR-INVALID-PERCENTAGE u114)
(define-constant ERR-TRANCHE-ALREADY-RELEASED u115)
(define-constant ERR-ORACLE-NOT-VERIFIED u116)
(define-constant ERR-INVALID-DESCRIPTION u117)
(define-constant ERR-INVALID-STATUS u118)
(define-constant ERR-MAX-PROPOSALS-EXCEEDED u119)
(define-constant ERR-INVALID-FEE u120)

(define-data-var next-funding-id uint u0)
(define-data-var max-proposals uint u500)
(define-data-var distribution-fee uint u500)
(define-data-var oracle-contract (optional principal) none)
(define-data-var treasury-contract (optional principal) none)

(define-map funded-proposals
  uint
  {
    proposal-id: uint,
    total-amount: uint,
    tranches: uint,
    released-tranches: uint,
    recipient: principal,
    timestamp: uint,
    status: bool,
    description: (string-utf8 200)
  }
)

(define-map milestones
  { funding-id: uint, tranche: uint }
  {
    amount: uint,
    percentage: uint,
    verified: bool,
    oracle-proof: (optional (string-utf8 100)),
    release-timestamp: uint
  }
)

(define-map proposal-tranches
  uint
  uint
)

(define-read-only (get-funded-proposal (id uint))
  (map-get? funded-proposals id)
)

(define-read-only (get-milestone (funding-id uint) (tranche uint))
  (map-get? milestones { funding-id: funding-id, tranche: tranche })
)

(define-read-only (get-proposal-tranches-count (proposal-id uint))
  (default-to u0 (map-get? proposal-tranches proposal-id))
)

(define-private (validate-proposal-id (id uint))
  (if (> id u0)
      (ok true)
      (err ERR-INVALID-PROPOSAL))
)

(define-private (validate-amount (amount uint))
  (if (> amount u0)
      (ok true)
      (err ERR-INVALID-AMOUNT))
)

(define-private (validate-tranche (tranche uint))
  (if (> tranche u0)
      (ok true)
      (err ERR-INVALID-TRANCHE))
)

(define-private (validate-recipient (recipient principal))
  (if (not (is-eq recipient 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-RECIPIENT))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-percentage (perc uint))
  (if (and (> perc u0) (<= perc u100))
      (ok true)
      (err ERR-INVALID-PERCENTAGE))
)

(define-private (validate-description (desc (string-utf8 200)))
  (if (and (> (len desc) u0) (<= (len desc) u200))
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-oracle-proof (proof (string-utf8 100)))
  (if (<= (len proof) u100)
      (ok true)
      (err ERR-INVALID-ORACLE))
)

(define-public (set-oracle-contract (contract-principal principal))
  (begin
    (try! (validate-recipient contract-principal))
    (asserts! (is-none (var-get oracle-contract)) (err ERR-ORACLE-NOT-VERIFIED))
    (var-set oracle-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-treasury-contract (contract-principal principal))
  (begin
    (try! (validate-recipient contract-principal))
    (asserts! (is-none (var-get treasury-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set treasury-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-distribution-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-FEE))
    (asserts! (is-some (var-get oracle-contract)) (err ERR-ORACLE-NOT-VERIFIED))
    (var-set distribution-fee new-fee)
    (ok true)
  )
)

(define-public (fund-proposal
  (proposal-id uint)
  (total-amount uint)
  (tranches uint)
  (recipient principal)
  (description (string-utf8 200))
)
  (let (
        (next-id (var-get next-funding-id))
        (current-max (var-get max-proposals))
        (oracle (var-get oracle-contract))
        (treasury (var-get treasury-contract))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-PROPOSALS-EXCEEDED))
    (try! (validate-proposal-id proposal-id))
    (try! (validate-amount total-amount))
    (try! (validate-tranche tranches))
    (try! (validate-recipient recipient))
    (try! (validate-description description))
    (asserts! (is-none (map-get? funded-proposals next-id)) (err ERR-ALREADY-FUNDED))
    (let ((treasury-principal (unwrap! treasury (err ERR-NOT-AUTHORIZED))))
      (try! (as-contract (contract-call? treasury-principal transfer-funds total-amount tx-sender)))
    )
    (map-set funded-proposals next-id
      {
        proposal-id: proposal-id,
        total-amount: total-amount,
        tranches: tranches,
        released-tranches: u0,
        recipient: recipient,
        timestamp: block-height,
        status: true,
        description: description
      }
    )
    (map-set proposal-tranches proposal-id tranches)
    (var-set next-funding-id (+ next-id u1))
    (print { event: "proposal-funded", id: next-id })
    (ok next-id)
  )
)

(define-public (set-milestone
  (funding-id uint)
  (tranche uint)
  (amount uint)
  (percentage uint)
)
  (let ((proposal (map-get? funded-proposals funding-id)))
    (match proposal
      p
        (begin
          (asserts! (is-eq (get recipient p) tx-sender) (err ERR-NOT-AUTHORIZED))
          (try! (validate-amount amount))
          (try! (validate-percentage percentage))
          (try! (validate-tranche tranche))
          (asserts! (<= tranche (get tranches p)) (err ERR-INVALID-TRANCHE))
          (map-set milestones { funding-id: funding-id, tranche: tranche }
            {
              amount: amount,
              percentage: percentage,
              verified: false,
              oracle-proof: none,
              release-timestamp: u0
            }
          )
          (print { event: "milestone-set", funding-id: funding-id, tranche: tranche })
          (ok true)
        )
      (err ERR-PROPOSAL-NOT-FOUND)
    )
  )
)

(define-public (verify-milestone
  (funding-id uint)
  (tranche uint)
  (proof (string-utf8 100))
)
  (let ((milestone (map-get? milestones { funding-id: funding-id, tranche: tranche })))
    (match milestone
      m
        (begin
          (asserts! (is-some (var-get oracle-contract)) (err ERR-ORACLE-NOT-VERIFIED))
          (try! (validate-oracle-proof proof))
          (asserts! (not (get verified m)) (err ERR-MILESTONE-NOT-VERIFIED))
          (map-set milestones { funding-id: funding-id, tranche: tranche }
            (merge m { verified: true, oracle-proof: (some proof), release-timestamp: block-height })
          )
          (print { event: "milestone-verified", funding-id: funding-id, tranche: tranche })
          (ok true)
        )
      (err ERR-INVALID-MILESTONE)
    )
  )
)

(define-public (release-tranche
  (funding-id uint)
  (tranche uint)
)
  (let (
        (proposal (map-get? funded-proposals funding-id))
        (milestone (map-get? milestones { funding-id: funding-id, tranche: tranche }))
      )
    (match proposal
      p
        (match milestone
          m
            (begin
              (asserts! (is-eq tx-sender (get recipient p)) (err ERR-NOT-AUTHORIZED))
              (asserts! (get verified m) (err ERR-MILESTONE-NOT-VERIFIED))
              (asserts! (> (get release-timestamp m) u0) (err ERR-TRANCHE-ALREADY-RELEASED))
              (let ((amount (get amount m)))
                (try! (stx-transfer? amount tx-sender (get recipient p)))
              )
              (map-set funded-proposals funding-id
                (merge p { released-tranches: (+ (get released-tranches p) u1) })
              )
              (print { event: "tranche-released", funding-id: funding-id, tranche: tranche })
              (ok true)
            )
          (err ERR-INVALID-MILESTONE)
        )
      (err ERR-PROPOSAL-NOT-FOUND)
    )
  )
)

(define-public (get-funding-count)
  (ok (var-get next-funding-id))
)