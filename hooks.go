package headless

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"time"

	tonkago "github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle/outbound"
)

// Webhook is project configuration. Supply Secret via the deployment secret store.
type Webhook struct {
	URL, Secret string
	Documents   []int64
}

func (d *delivery) EventSubscriptions() []tonkago.EventSubscription {
	h := d.cfg.Webhook
	if h.URL == "" {
		return nil
	}
	client := outbound.PublicClient(5 * time.Second)
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return []tonkago.EventSubscription{{Name: "headless.publications", Pattern: "document.publish,document.unpublish,document.delete", Handle: func(ctx context.Context, e tonkago.Event) error {
		return h.deliver(ctx, client, e)
	}}}
}
func (h Webhook) deliver(ctx context.Context, client *http.Client, e tonkago.Event) error {
	if !slices.Contains(h.Documents, e.ElementID) {
		return nil
	}
	target, err := url.Parse(h.URL)
	if err != nil || len(h.Secret) < 32 || target.Scheme != "https" || target.User != nil || target.RawQuery != "" || target.Fragment != "" || outbound.BlockedHost(target.Hostname()) {
		return errors.New("invalid publication webhook configuration")
	}
	raw, err := json.Marshal(data{"event": e.Name, "id": e.ID, "document": e.ElementID})
	if err != nil {
		return fmt.Errorf("publication event: %w", err)
	}
	stamp := strconv.FormatInt(time.Now().Unix(), 10)
	mac := hmac.New(sha256.New, []byte(h.Secret))
	mac.Write([]byte(stamp + "."))
	mac.Write(raw)
	req, err := http.NewRequestWithContext(ctx, "POST", h.URL, bytes.NewReader(raw))
	if err != nil {
		return errors.New("invalid publication webhook")
	}
	req.Header.Set("X-TonkaGo-Timestamp", stamp)
	req.Header.Set("X-TonkaGo-Signature", hex.EncodeToString(mac.Sum(nil)))
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return errors.New("publication delivery failed")
	}
	_ = res.Body.Close()
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("publication delivery status %d", res.StatusCode)
	}
	return nil
}
