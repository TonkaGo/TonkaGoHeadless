// Command check runs an isolated integration server.
package main

import (
	"context"
	"fmt"
	"github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle"
	headless "github.com/TonkaGo/TonkaGoHeadless"
	"os"
)

func main() {
	if err := tonkago.Run(os.Args[1:], os.Stdout, tonkago.WithBundle(headless.New(headless.Config{PrivateFile: func(_ context.Context, a bundle.Access, id int64) []byte {
		if a.UserID() == 2 && id == 7 {
			return []byte("fixture")
		}
		return nil
	}}))); err != nil {
		fmt.Fprintf(os.Stderr, "command failed (%T)\n", err)
		os.Exit(1)
	}
}
