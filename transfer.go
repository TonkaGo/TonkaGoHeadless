package headless

import (
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
	"time"
)

// transferTime is how long a request may take to send its body or to fetch a
// file. The Core server has no such limit, because Studio uploads run longer.
const transferTime = 30 * time.Second

// readBody reads a complete body. A caller that sends too slowly must not
// hold a slot. The status is 200, or the reason for the refusal.
func readBody(w http.ResponseWriter, r *http.Request, limit int64, within time.Duration) ([]byte, int) {
	control := http.NewResponseController(w)
	// Without support for deadlines, as in unit tests, the size limit remains.
	_ = control.SetReadDeadline(time.Now().Add(within))
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	var large *http.MaxBytesError
	switch {
	case errors.As(err, &large):
		return nil, http.StatusRequestEntityTooLarge
	case errors.Is(err, os.ErrDeadlineExceeded):
		return nil, http.StatusRequestTimeout
	case err != nil:
		return nil, http.StatusBadRequest
	}
	// Otherwise the deadline would end the work that follows.
	_ = control.SetReadDeadline(time.Time{})
	return raw, http.StatusOK
}

// writeFile sends a file and gives up on a caller that does not fetch it.
func writeFile(w http.ResponseWriter, raw []byte, within time.Duration) {
	control := http.NewResponseController(w)
	w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
	_ = control.SetWriteDeadline(time.Now().Add(within))
	if _, err := w.Write(raw); err != nil {
		return
	}
	if control.Flush() == nil {
		// The connection may serve further requests.
		_ = control.SetWriteDeadline(time.Time{})
	}
}
