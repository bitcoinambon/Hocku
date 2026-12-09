package hocku_probe_forward

import "gno.land/r/demo/hocku_probe"

func Observe(cur realm) string {
	return hocku_probe.Observe(cross(cur))
}

func Touch(cur realm) {
	hocku_probe.Touch(cross(cur))
}
