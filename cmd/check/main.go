// Command check runs an isolated integration server.
package main

import (
	"fmt"
	"github.com/TonkaGo/TonkaGoCore"
	headless "github.com/TonkaGo/TonkaGoHeadless"
	"os"
)

func main() {
	if err := tonkago.Run(os.Args[1:], os.Stdout, tonkago.WithBundle(headless.Bundle())); err != nil {
		fmt.Fprintf(os.Stderr, "command failed (%T)\n", err)
		os.Exit(1)
	}
}
