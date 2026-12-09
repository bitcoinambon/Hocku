package hocku

import "testing"

func TestInvoiceExpiryBoundary(t *testing.T) {
	entry := InvoiceView{Status: invoiceOpen, ExpiryHeight: 15}
	if effectiveStatus(entry, 14) != invoiceOpen || effectiveStatus(entry, 15) != invoiceExpired {
		t.Fatal("expiry must first apply at the committed expiry height")
	}
	if effectiveStatus(InvoiceView{Status: invoiceOpen}, 100) != invoiceOpen {
		t.Fatal("zero expiry must stay open")
	}
	expectPanic(t, "invoice_expired", func() { requireOpen(entry, 15) })
	for _, status := range []string{invoicePaid, invoiceCanceled} {
		entry.Status = status
		if effectiveStatus(entry, 16) != status {
			t.Fatal("expiry must not replace a terminal state")
		}
		expectPanic(t, "invoice_closed", func() { requireOpen(entry, 16) })
	}
}

func TestInvoiceIdentifiers(t *testing.T) {
	id := invoiceID(address("alice"), 0)
	if len(id) != 64 || id == invoiceID(address("bob"), 0) || id == invoiceID(address("alice"), 1) {
		t.Fatal("invoice IDs must be unique across owners and creation indexes")
	}
	if !validRequestID("hocku:12345678-1234-1234-1234-123456789012") {
		t.Fatal("valid transport request ID rejected")
	}
	for _, invalid := range []string{"", "hocku:--", "hocku:z2345678-1234-1234-1234-123456789012", "hocku:12345678_1234-1234-1234-123456789012"} {
		if validRequestID(invalid) {
			t.Fatalf("invalid transport request ID accepted: %s", invalid)
		}
	}
}
