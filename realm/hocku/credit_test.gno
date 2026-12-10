package hocku

import "testing"

const creditGnot = 1_000_000

func resetCreditTestState() {
	creditPool = creditPoolState{}
	creditShares = make(map[address]int64)
}

func TestCreditMulDiv(t *testing.T) {
	if got := mulDivFloor(10, 3, 4); got != 7 {
		t.Fatalf("mulDivFloor = %d, want 7", got)
	}
	if got := mulDivCeil(10, 3, 4); got != 8 {
		t.Fatalf("mulDivCeil = %d, want 8", got)
	}
	if got := mulDivFloor(maxAmount, 1, 3); got != maxAmount/3 {
		t.Fatalf("large mulDivFloor = %d", got)
	}
	expectPanic(t, "amount_overflow", func() { mulDivFloor(maxAmount, maxAmount, 1) })
	expectPanic(t, "invalid_amount", func() { mulDivFloor(1, 1, 0) })
	expectPanic(t, "invalid_amount", func() { mulDivCeil(-1, 1, 1) })
}

func TestCreditShareMath(t *testing.T) {
	resetCreditTestState()
	if shares := creditSharesForDeposit(20*creditGnot, 0, 0); shares != 20*creditGnot {
		t.Fatalf("first deposit minted %d", shares)
	}

	// 20 shares worth 22 GNOT: a 22 GNOT deposit mints 20 shares at the
	// current NAV, and half the shares redeem 11 GNOT.
	if shares := creditSharesForDeposit(22*creditGnot, 20*creditGnot, 22*creditGnot); shares != 20*creditGnot {
		t.Fatalf("second deposit minted %d", shares)
	}
	if payout := creditPayoutForShares(20*creditGnot, 20*creditGnot, 22*creditGnot); payout != 22*creditGnot {
		t.Fatalf("full payout = %d", payout)
	}
	if payout := creditPayoutForShares(10*creditGnot, 20*creditGnot, 22*creditGnot); payout != 11*creditGnot {
		t.Fatalf("half payout = %d", payout)
	}
	if payout := creditPayoutForShares(10*creditGnot, 20*creditGnot, 0); payout != 0 {
		t.Fatalf("impaired payout = %d", payout)
	}
	expectPanic(t, "credit_deposit_too_small", func() {
		creditSharesForDeposit(1, 1, maxAmount)
	})
	expectPanic(t, "credit_pool_impaired", func() {
		creditSharesForDeposit(1, 1, 0)
	})
}

func TestCreditPoolClaims(t *testing.T) {
	resetCreditTestState()
	creditPool = creditPoolState{
		totalShares: 10 * creditGnot,
		cash:        19 * creditGnot,
		junior:      9 * creditGnot,
		receivables: 9 * creditGnot,
	}
	if got := creditSeniorCash(); got != 10*creditGnot {
		t.Fatalf("senior cash = %d", got)
	}
	if got := creditSeniorAssets(); got != 19*creditGnot {
		t.Fatalf("senior assets = %d", got)
	}
	if got := creditCoverageBps(); got != fullRate {
		t.Fatalf("full junior coverage = %d", got)
	}
	creditPool.receivables = 18 * creditGnot
	if got := creditCoverageBps(); got != 5_000 {
		t.Fatalf("half junior coverage = %d", got)
	}
	creditPool.junior = 0
	creditPool.receivables = 0
	if got := creditCoverageBps(); got != fullRate {
		t.Fatalf("empty receivables coverage = %d", got)
	}
}

func TestCreditReference(t *testing.T) {
	if creditReference(address("alice")) == creditReference(address("bob")) {
		t.Fatal("credit references must be owner-specific")
	}
	if creditReference(address("alice")) != creditReference(address("alice")) {
		t.Fatal("credit reference must be deterministic")
	}
	expectPanic(t, "invalid_amount", func() { creditSharesForDeposit(0, 0, 0) })
}
