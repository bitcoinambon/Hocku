package hocku

import "testing"

func TestCreditRepaymentAndDefault(t *testing.T) {
	resetCreditTestState()
	creditPool = creditPoolState{totalShares: 20 * creditGnot, cash: 20 * creditGnot}

	creditApplyFinance(18 * creditGnot)
	if creditPool.cash != 2*creditGnot || creditPool.receivables != 18*creditGnot ||
		creditPool.financedTotal != 18*creditGnot || creditSeniorAssets() != 20*creditGnot {
		t.Fatalf("finance state = %+v", creditPool)
	}
	if profit := creditApplyRepayment(20*creditGnot, 18*creditGnot); profit != 2*creditGnot {
		t.Fatalf("repayment profit = %d", profit)
	}
	if creditPool.cash != 22*creditGnot || creditPool.receivables != 0 ||
		creditPool.realizedYield != 2*creditGnot || creditSeniorAssets() != 22*creditGnot {
		t.Fatalf("repayment state = %+v", creditPool)
	}

	resetCreditTestState()
	creditPool = creditPoolState{totalShares: 10 * creditGnot, cash: 10 * creditGnot}
	creditApplyFinance(9 * creditGnot)
	creditPool.cash = addAmount(creditPool.cash, 9*creditGnot)
	creditPool.junior = addAmount(creditPool.junior, 9*creditGnot)
	if creditSeniorAssets() != 10*creditGnot {
		t.Fatalf("junior-backed assets = %d", creditSeniorAssets())
	}
	if absorbed := creditApplyDefault(9 * creditGnot); absorbed != 9*creditGnot {
		t.Fatalf("junior absorbed = %d", absorbed)
	}
	if creditPool.junior != 0 || creditPool.receivables != 0 ||
		creditPool.cash != 10*creditGnot || creditSeniorAssets() != 10*creditGnot {
		t.Fatalf("covered default state = %+v", creditPool)
	}

	resetCreditTestState()
	creditPool = creditPoolState{totalShares: 10 * creditGnot, cash: 10 * creditGnot}
	creditApplyFinance(9 * creditGnot)
	creditPool.cash = addAmount(creditPool.cash, 4*creditGnot)
	creditPool.junior = addAmount(creditPool.junior, 4*creditGnot)
	if absorbed := creditApplyDefault(9 * creditGnot); absorbed != 4*creditGnot {
		t.Fatalf("partial junior absorbed = %d", absorbed)
	}
	if creditPool.cash != 5*creditGnot || creditPool.junior != 0 ||
		creditSeniorAssets() != 5*creditGnot || creditPool.realizedLoss != 9*creditGnot {
		t.Fatalf("uncovered default state = %+v", creditPool)
	}
}

func TestCreditApplyInvalidInputs(t *testing.T) {
	expectPanic(t, "invalid_amount", func() { creditApplyRepayment(0, 1) })
	expectPanic(t, "credit_repayment_below_advance", func() { creditApplyRepayment(1, 2) })
	expectPanic(t, "invalid_credit_receivables", func() { creditApplyDefault(1) })
}
