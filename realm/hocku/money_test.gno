package hocku

import (
	"chain"
	"testing"
)

func TestSplitConservesUgnot(t *testing.T) {
	tests := []struct {
		amount, rate, wantReserve int64
	}{
		{1, 0, 0},
		{1, 2_000, 0},
		{1, 10_000, 1},
		{7, 2_000, 1},
		{100_000_000, 2_000, 20_000_000},
		{maxAmount, 0, 0},
		{maxAmount, 2_000, maxAmount / 5},
		{maxAmount, 10_000, maxAmount},
	}
	for _, test := range tests {
		reserve, spendable := splitAmount(test.amount, test.rate)
		if reserve != test.wantReserve || spendable != test.amount-test.wantReserve {
			t.Errorf("splitAmount(%d, %d) = %d, %d", test.amount, test.rate, reserve, spendable)
		}
	}
}

func TestInvalidAmounts(t *testing.T) {
	expectPanic(t, "invalid_amount", func() { splitAmount(0, 0) })
	expectPanic(t, "invalid_amount", func() { splitAmount(-1, 0) })
	expectPanic(t, "invalid_reserve_rate", func() { splitAmount(1, -1) })
	expectPanic(t, "invalid_reserve_rate", func() { splitAmount(1, 10_001) })
	expectPanic(t, "amount_overflow", func() { addAmount(maxAmount, 1) })
	expectPanic(t, "invalid_amount", func() { addAmount(10, -1) })
	expectPanic(t, "insufficient_idle_balance", func() { subtractAmount(1, 2, "insufficient_idle_balance") })
	if addAmount(maxAmount-1, 1) != maxAmount {
		t.Fatal("largest supported amount should succeed")
	}
}

func TestNativeEnvelope(t *testing.T) {
	native := chain.Coin{Denom: "ugnot", Amount: 7}
	requireExactNative(chain.Coins{native}, 7)
	expectPanic(t, "invalid_coin_count", func() { requireExactNative(nil, 7) })
	expectPanic(t, "invalid_coin_count", func() { requireExactNative(chain.Coins{native, native}, 7) })
	expectPanic(t, "wrong_denomination", func() { requireExactNative(chain.Coins{{Denom: "uother", Amount: 7}}, 7) })
	expectPanic(t, "amount_mismatch", func() { requireExactNative(chain.Coins{native}, 8) })
	expectPanic(t, "amount_mismatch", func() { requireExactNative(chain.Coins{native}, 6) })
	expectPanic(t, "amount_mismatch", func() { requireExactNative(chain.Coins{{Denom: "ugnot", Amount: -1}}, 7) })
	expectPanic(t, "invalid_amount", func() { requireExactNative(chain.Coins{native}, 0) })
}

func expectPanic(t *testing.T, want string, operation func()) {
	t.Helper()
	defer func() {
		if got := recover(); got != want {
			t.Errorf("expected panic %q, got %v", want, got)
		}
	}()
	operation()
}
