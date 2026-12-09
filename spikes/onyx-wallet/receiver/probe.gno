package hocku_probe

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"strconv"
)

const deposit = 1000

var owner address
var count int

// Observe compares the immediate caller to the transaction signer.
func Observe(cur realm) string {
	caller := cur.Previous()
	return "caller=" + caller.Address().String() + " path=" + strconv.Quote(caller.PkgPath()) +
		" origin=" + unsafe.OriginCaller().String() + " direct=" + strconv.FormatBool(caller.IsUserCall()) +
		" receiver=" + cur.Address().String()
}

func Fund(cur realm) string {
	runtime.AssertOriginCall()
	caller := cur.Previous()
	if !caller.IsUserCall() || owner != "" {
		panic("fund requires a direct call to an unclaimed probe")
	}
	coins := unsafe.OriginSend()
	if len(coins) != 1 || coins[0].Denom != "ugnot" || coins[0].Amount != deposit {
		panic("expected exactly 1000ugnot")
	}
	owner = caller.Address()
	return Render("")
}

func Touch(cur realm) {
	caller := cur.Previous()
	if !caller.IsUserCall() || owner == "" || caller.Address() != owner {
		panic("direct owner call required")
	}
	if len(unsafe.OriginSend()) != 0 {
		panic("unexpected funds")
	}
	count++
}

func Refund(cur realm) {
	runtime.AssertOriginCall()
	caller := cur.Previous()
	if !caller.IsUserCall() || owner == "" || caller.Address() != owner {
		panic("direct owner call required")
	}
	if len(unsafe.OriginSend()) != 0 {
		panic("unexpected funds")
	}
	b := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	b.SendCoins(cur.Address(), owner, chain.Coins{{Denom: "ugnot", Amount: deposit}})
	owner = ""
}

func Render(_ string) string {
	return "owner=" + owner.String() + " touches=" + strconv.Itoa(count)
}
