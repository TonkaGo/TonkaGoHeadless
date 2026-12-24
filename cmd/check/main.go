// Command check runs an isolated integration server.
package main

import (
	"context"
	"fmt"
	"github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle"
	headless "github.com/TonkaGo/TonkaGoHeadless"
	"os"
	"strings"
)

func main() {
	var limits headless.Limits
	if os.Getenv("HEADLESS_SPEED") == "yes" && strings.HasPrefix(os.Getenv("TONKAGO_BIND_ADDR"), "127.0.0.1:") {
		limits.PerMinute = 16000
	}
	if err := tonkago.Run(os.Args[1:], os.Stdout, tonkago.WithBundle(headless.New(headless.Config{Limits: limits, PrivateFile: func(_ context.Context, a bundle.Access, id int64) []byte {
		if a.UserID() == 2 && id == 7 {
			return []byte("fixture")
		}
		return nil
	}}))); err != nil {
		fmt.Fprintf(os.Stderr, "command failed (%T)\n", err)
		os.Exit(1)
	}
}
